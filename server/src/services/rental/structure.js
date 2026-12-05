// Floors, rooms and beds. Room and bed counts are claimed on the parent with a
// conditional update before the child is written, so parallel requests cannot
// overfill a room or add a room to a floor that is being removed.
const { Types } = require('mongoose');
const { Floor, Room, Bed, HELD_BED_STATUSES } = require('../../models/rental');
const { unitKey } = require('../../models/PropertyUnit');
const { HttpError } = require('../../utils/helpers');
const { capacityFor } = require('./input');

const MAX_BULK_FLOORS = 20;
const MAX_BULK_BEDS = 1000;

const bedLabel = (i) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));
const pad = (n) => String(n).padStart(2, '0');
const roomNumber = (floorNumber, i) => {
  if (floorNumber === 0) return `G${pad(i)}`;
  return floorNumber < 0 ? `B${-floorNumber}-${pad(i)}` : `${floorNumber}${pad(i)}`;
};
const floorName = (n) => (n === 0 ? 'Ground floor' : n < 0 ? `Basement ${-n}` : `Floor ${n}`);

const key = (value, what) => {
  const k = unitKey(value);
  if (!k) throw new HttpError(422, `Enter a ${what} number with letters or digits`);
  return k;
};
const duplicate = (message) => (e) => { throw e.code === 11000 ? new HttpError(409, message) : e; };
const owned = (property) => ({ organization: property.organization, property: property._id });

async function find(Model, property, id, what) {
  const doc = /^[0-9a-fA-F]{24}$/.test(String(id)) ? await Model.findOne({ _id: id, property: property._id }) : null;
  if (!doc) throw new HttpError(404, `${what} not found`);
  return doc;
}

const createFloor = (property, data) => Floor.create({ ...data, ...owned(property), name: data.name || floorName(data.number) })
  .catch(duplicate(`Floor ${data.number} already exists`));

async function updateFloor(floor, data) {
  floor.set(data);
  return floor.save().catch(duplicate(`Floor ${data.number} already exists`));
}

async function deleteFloor(floor) {
  const gone = await Floor.findOneAndDelete({ _id: floor._id, roomCount: 0 });
  if (!gone) throw new HttpError(409, 'Remove or move the rooms on this floor first');
}

const claimFloor = async (property, floorId) => {
  const floor = await Floor.findOneAndUpdate({ _id: floorId, property: property._id }, { $inc: { roomCount: 1 } });
  if (!floor) throw new HttpError(422, 'That floor is not part of this property');
  return floor;
};
const releaseFloor = (floorId, n = 1) => Floor.updateOne({ _id: floorId }, { $inc: { roomCount: -n } });

async function createRoom(property, data) {
  const { floor_id: floorId, ...fields } = data;
  const doc = { ...fields, ...owned(property), floor: floorId, key: key(data.number, 'room'), capacity: capacityFor(data.sharing, data.capacity) };
  await claimFloor(property, floorId);
  try {
    return await Room.create(doc);
  } catch (e) {
    await releaseFloor(floorId);
    return duplicate(`Room ${data.number} already exists in this property`)(e);
  }
}

async function updateRoom(property, room, data) {
  const { floor_id: floorId, ...set } = data;
  if (set.number !== undefined) set.key = key(set.number, 'room');
  if (set.sharing !== undefined || set.capacity !== undefined) {
    set.capacity = capacityFor(set.sharing || room.sharing, set.capacity ?? room.capacity);
  }
  const moving = floorId && String(floorId) !== String(room.floor);
  if (moving) {
    await claimFloor(property, floorId);
    set.floor = floorId;
  }
  let saved;
  try {
    saved = await Room.findOneAndUpdate(
      { _id: room._id, floor: room.floor, ...(set.capacity ? { bedCount: { $lte: set.capacity } } : {}) },
      { $set: set }, { new: true, runValidators: true },
    ).catch(duplicate(`Room ${set.number} already exists in this property`));
    if (!saved) {
      const now = await Room.findById(room._id).lean();
      if (now && set.capacity && now.bedCount > set.capacity) throw new HttpError(409, `This room has ${now.bedCount} beds. Remove beds before lowering its capacity.`);
      throw new HttpError(409, 'This room changed while you were editing it. Reload and try again.');
    }
  } catch (e) {
    if (moving) await releaseFloor(floorId);
    throw e;
  }
  if (moving) {
    await releaseFloor(room.floor);
    await Bed.updateMany({ room: room._id }, { $set: { floor: floorId } });
  }
  return saved;
}

async function deleteRoom(room) {
  if (await Bed.exists({ room: room._id, status: { $in: HELD_BED_STATUSES } })) {
    throw new HttpError(409, 'This room has occupied or reserved beds');
  }
  // the room goes first, so no new bed can claim a place in it
  const gone = await Room.findOneAndDelete({ _id: room._id });
  if (!gone) return;
  await Bed.deleteMany({ room: room._id });
  await releaseFloor(gone.floor);
}

const claimBeds = async (room, n) => {
  const claimed = await Room.findOneAndUpdate(
    { _id: room._id, $expr: { $lte: [{ $add: ['$bedCount', n] }, '$capacity'] } }, { $inc: { bedCount: n } },
  );
  if (!claimed) {
    const now = await Room.findById(room._id).lean();
    const free = now ? now.capacity - now.bedCount : 0;
    throw new HttpError(409, free > 0 ? `Only ${free} more bed(s) fit in room ${room.number}` : `Room ${room.number} is already at its capacity`);
  }
};

/** One bed with its own number, or `count` beds labelled A, B, C… */
async function addBeds(property, room, data) {
  const n = data.count || 1;
  await claimBeds(room, n);
  const ids = Array.from({ length: n }, () => new Types.ObjectId());
  try {
    let wanted = [data];
    if (data.count) {
      const used = new Set((await Bed.find({ room: room._id }).select('key').lean()).map((b) => b.key));
      wanted = [];
      for (let i = 0; wanted.length < n; i += 1) if (!used.has(bedLabel(i))) wanted.push({ number: bedLabel(i) });
    }
    const docs = wanted.map(({ count, ...b }, i) => ({ ...b, ...owned(property), _id: ids[i], floor: room.floor, room: room._id, key: key(b.number, 'bed') }));
    return await Bed.insertMany(docs);
  } catch (e) {
    // all or nothing: remove what this request wrote and give back only its own places
    await Bed.deleteMany({ _id: { $in: ids } });
    await Room.updateOne({ _id: room._id }, { $inc: { bedCount: -n } });
    return duplicate(data.count ? 'Those beds were just added by someone else. Reload and try again.' : `Bed ${data.number} already exists in this room`)(e);
  }
}

async function updateBed(bed, data) {
  if (data.number !== undefined) bed.key = key(data.number, 'bed');
  bed.set(data);
  return bed.save().catch(duplicate(`Bed ${data.number} already exists in this room`));
}

async function deleteBed(bed) {
  const gone = await Bed.findOneAndDelete({ _id: bed._id, status: { $nin: HELD_BED_STATUSES } });
  if (!gone) throw new HttpError(409, 'An occupied or reserved bed cannot be removed');
  await Room.updateOne({ _id: gone.room }, { $inc: { bedCount: -1 } });
}

/** What a bulk request would create. Existing floors are reused and existing
 *  room numbers are left exactly as they are. */
async function planBulk(property, data) {
  const { floor_from: from, floor_to: to, rooms_per_floor: perFloor, create_beds: withBeds = true } = data;
  if (to < from) throw new HttpError(422, 'The last floor must not be below the first');
  if (to - from + 1 > MAX_BULK_FLOORS) throw new HttpError(422, `Add at most ${MAX_BULK_FLOORS} floors at a time`);
  const capacity = capacityFor(data.sharing, data.capacity);
  const [floors, rooms] = await Promise.all([
    Floor.find({ property: property._id }).lean(),
    Room.find({ property: property._id }).select('key').lean(),
  ]);
  const taken = new Set(rooms.map((r) => r.key));
  const plan = [];
  const skipped = [];
  for (let n = from; n <= to; n += 1) {
    const numbers = [];
    for (let i = 1; i <= perFloor; i += 1) {
      const number = roomNumber(n, i);
      if (taken.has(unitKey(number))) skipped.push(number); else numbers.push(number);
    }
    plan.push({ number: n, existing: floors.find((f) => f.number === n), rooms: numbers });
  }
  const roomTotal = plan.reduce((sum, f) => sum + f.rooms.length, 0);
  const summary = { floors: plan.filter((f) => !f.existing).length, rooms: roomTotal, beds: withBeds ? roomTotal * capacity : 0, skipped_rooms: skipped };
  if (summary.beds > MAX_BULK_BEDS) throw new HttpError(422, `That is ${summary.beds} beds. Add at most ${MAX_BULK_BEDS} at a time.`);
  return { plan, summary, capacity, withBeds };
}

async function runBulk(property, data) {
  const { plan, summary, capacity, withBeds } = await planBulk(property, data);
  const { category, sharing, ac, facilities, rent, deposit } = data;
  const made = { floors: [], rooms: [], claims: [] };
  try {
    for (const step of plan) {
      let floor = step.existing;
      if (!floor) {
        floor = await createFloor(property, { number: step.number });
        made.floors.push(floor._id);
      }
      if (!step.rooms.length) continue;
      const claimed = await Floor.updateOne({ _id: floor._id }, { $inc: { roomCount: step.rooms.length } });
      if (!claimed.matchedCount) throw new HttpError(409, 'A floor was removed meanwhile. Try again.');
      made.claims.push([floor._id, step.rooms.length]);
      const docs = step.rooms.map((number) => new Room({
        ...owned(property), floor: floor._id, number, key: unitKey(number), category, sharing, capacity, ac, facilities, rent, deposit,
        bedCount: withBeds ? capacity : 0,
      }));
      made.rooms.push(...docs.map((d) => d._id));
      await Room.insertMany(docs);
      if (withBeds) {
        await Bed.insertMany(docs.flatMap((r) => Array.from({ length: capacity }, (_, i) => ({
          ...owned(property), floor: floor._id, room: r._id, number: bedLabel(i), key: bedLabel(i),
        }))));
      }
    }
  } catch (e) {
    // all or nothing: remove only what this request wrote
    await Bed.deleteMany({ property: property._id, room: { $in: made.rooms } });
    await Room.deleteMany({ property: property._id, _id: { $in: made.rooms } });
    for (const [floorId, n] of made.claims) await releaseFloor(floorId, n);
    await Floor.deleteMany({ _id: { $in: made.floors }, roomCount: 0 });
    return duplicate('Some of those floors or rooms were just added by someone else. Preview again.')(e);
  }
  return summary;
}

module.exports = { find, createFloor, updateFloor, deleteFloor, createRoom, updateRoom, deleteRoom, addBeds, updateBed, deleteBed, planBulk, runBulk, roomNumber, bedLabel };
