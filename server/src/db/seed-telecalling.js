// Demo data for RNI's telecalling module: three telecallers (staff logins), a
// queue of leads in every status, calls, follow-ups and assignment history.
//
//   MONGODB_URI=mongodb://127.0.0.1:27018 node src/db/seed-telecalling.js
//   node src/db/seed-telecalling.js --allow-remote     (the database in .env)
//   node src/db/seed-telecalling.js --allow-remote --remove
//
// Unlike db/seed.js this wipes nothing but its own demo rows, so it can run
// again and on top of the main seed. It publishes a demo password, so a
// database that is not on this machine is only touched with --allow-remote,
// and then it never creates an admin and never removes a row it did not make.
// Demo customers have numbers that cannot be a real mobile, so no real person
// is ever called.
require('dotenv').config();
const mongoose = require('mongoose');
const { connect } = require('../config/db');

const PASSWORD = 'Test@123';
const TELECALLERS = [
  { name: 'Priya Sharma', email: 'telecaller1@demo.com', phone: '5000200001', activity: 'available' },
  { name: 'Karthik Raja', email: 'telecaller2@demo.com', phone: '5000200002', activity: 'on-break' },
  { name: 'Meena Iyer', email: 'telecaller3@demo.com', phone: '5000200003', activity: 'offline' },
];
const CUSTOMERS = [
  'Anand Kumar', 'Bhavna Rao', 'Chitra Devi', 'Deepak Menon', 'Eswari Pillai', 'Farhan Ali', 'Gayathri Nair', 'Harish Babu',
  'Indira Gopal', 'Jagan Mohan', 'Kavitha Suresh', 'Lokesh Reddy', 'Mythili Raman', 'Naveen Chandran', 'Oviya Selvam',
  'Prakash Joshi', 'Qamar Sheikh', 'Rekha Balaji', 'Sathish Kumar', 'Tamilselvi M', 'Uday Shankar', 'Vimala Ravi',
  'Waseem Khan', 'Yamini Krishnan', 'Zubair Ahmed', 'Arjun Venkat', 'Bharathi Ganesh', 'Charan Teja', 'Divya Prabha', 'Elango S',
];
const STATUSES = ['assigned', 'contacted', 'interested', 'follow-up', 'site-visit-requested', 'site-visit-scheduled',
  'converted', 'lost', 'not-interested', 'contacted'];
const CHANNELS = ['website', 'microsite', 'chatbot', 'admin'];
const MARK = 'rni-demo-seed'; // stored on every demo lead, so only they are ever removed
const REMOTE = process.argv.includes('--allow-remote');
const REMOVE = process.argv.includes('--remove');
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const ago = (days, hours = 0) => new Date(Date.now() - days * DAY - hours * HOUR);

async function seed() {
  const target = process.env.MONGODB_URI || 'mongodb://localhost';
  const local = /^mongodb:\/\/(localhost|127\.0\.0\.1)[:/]?/.test(target);
  if (!REMOTE && (!local || process.env.NODE_ENV === 'production')) {
    throw new Error('Refusing to seed: this is not a local development database. Use --allow-remote to seed the database in .env.');
  }
  await connect();
  console.log(`→ ${REMOVE ? 'removing from' : 'seeding'} the ${local ? 'local' : 'REMOTE'} database "${mongoose.connection.name}"`);
  const User = require('../models/User');
  const Lead = require('../models/Lead');
  const TelecallingEmployee = require('../models/TelecallingEmployee');
  const TelecallingAssignment = require('../models/TelecallingAssignment');
  const TelecallingSettings = require('../models/TelecallingSettings');
  const { CallLog, FollowUp, Activity, StatusLog } = require('../models/TelecallingWork');

  // clear only what an earlier run made
  const taken = await User.findOne({ email: { $in: TELECALLERS.map((t) => t.email) }, role: { $ne: 'telecaller' } }).select('email').lean();
  if (taken) throw new Error(`${taken.email} belongs to someone who is not a telecaller`);
  const oldUsers = await User.find({ email: { $in: TELECALLERS.map((t) => t.email) }, role: 'telecaller' }).select('_id').lean();
  const oldEmployees = await TelecallingEmployee.find({ user: { $in: oldUsers.map((u) => u._id) } }).select('_id').lean();
  const oldLeads = await Lead.find({ assignReason: MARK }).select('_id').lean();
  const byLead = { lead: { $in: oldLeads.map((l) => l._id) } };
  await Promise.all([
    TelecallingAssignment.deleteMany(byLead), CallLog.deleteMany(byLead), FollowUp.deleteMany(byLead), Activity.deleteMany(byLead),
    StatusLog.deleteMany({ employee: { $in: oldEmployees.map((e) => e._id) } }),
    Lead.deleteMany({ _id: { $in: oldLeads.map((l) => l._id) } }),
    TelecallingEmployee.deleteMany({ _id: { $in: oldEmployees.map((e) => e._id) } }),
    User.deleteMany({ _id: { $in: oldUsers.map((u) => u._id) } }),
  ]);

  if (REMOVE) {
    console.log(`✔ removed ${oldUsers.length} telecaller(s) and ${oldLeads.length} lead(s) with their calls, follow-ups and history`);
    return;
  }

  // on a shared database an admin is never invented: demo leads belong to an existing one
  const admin = (await User.findOne({ email: 'admin@demo.com', role: 'admin' }))
    || (REMOTE ? await User.findOne({ role: 'admin' }) : await User.create({ name: 'Portal Admin', email: 'admin@demo.com', phone: '9840099999', role: 'admin', password: PASSWORD, isVerified: true }));
  if (!admin) throw new Error('There is no admin account to own the demo leads.');

  const team = [];
  for (const t of TELECALLERS) {
    const user = await User.create({ name: t.name, email: t.email, phone: t.phone, role: 'telecaller', password: PASSWORD, mustChangePassword: false });
    const employee = await TelecallingEmployee.create({
      user: user._id, employmentStatus: 'active', activityStatus: t.activity, activityChangedAt: ago(0, 1),
      superfonePhone: t.phone, workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '00:00', workEnd: '23:59', capacity: 50,
      createdAt: ago(60),
    });
    await StatusLog.create({ employee: employee._id, status: 'available', createdAt: ago(1, 6) });
    await StatusLog.create({ employee: employee._id, status: t.activity, createdAt: ago(0, 1) });
    team.push({ user, employee });
  }
  await TelecallingSettings.updateOne({ key: 'default' }, { $setOnInsert: { key: 'default', autoAssign: false } }, { upsert: true });

  let calls = 0;
  let followUps = 0;
  for (let i = 0; i < CUSTOMERS.length; i += 1) {
    const queuedAt = ago(1 + (i % 20), i % 7);
    const owner = i >= 24 ? null : team[i % 3]; // the last six are still in the queue
    const status = owner ? STATUSES[i % STATUSES.length] : 'new';
    const phone = `50001${String(i).padStart(5, '0')}`; // not a valid mobile number
    const assignedAt = new Date(queuedAt.getTime() + 2 * HOUR);
    const lead = await Lead.create({
      receiver: admin._id, name: CUSTOMERS[i], phone, email: i % 3 ? `${CUSTOMERS[i].split(' ')[0].toLowerCase()}@example.com` : undefined,
      message: i % 2 ? 'Interested in a 3 BHK in Chennai. Please call me.' : 'Please share details and prices.',
      source: 'contact', consentAt: queuedAt, createdAt: queuedAt, assignReason: MARK,
      telecalling: {
        status, channel: CHANNELS[i % 4], queuedAt,
        ...(owner ? { assignee: owner.employee._id, assignedAt } : {}),
      },
    });
    if (!owner) continue;
    const employee = owner.employee._id;
    await TelecallingAssignment.create({ lead: lead._id, to: employee, method: i % 5 ? 'manual' : 'round-robin', by: i % 5 ? admin._id : undefined, createdAt: assignedAt });

    let step = 3;
    const moved = (to) => {
      step += 4;
      return Activity.create({ lead: lead._id, by: owner.user._id, type: 'status', text: `assigned → ${to.replace(/-/g, ' ')}`, from: 'assigned', to, createdAt: new Date(assignedAt.getTime() + step * HOUR) });
    };

    if (status !== 'assigned') {
      const reached = ['contacted', 'interested', 'follow-up', 'site-visit-requested', 'site-visit-scheduled', 'converted', 'not-interested'].includes(status);
      const attempts = reached ? 1 + (i % 3) : 1;
      for (let k = 0; k < attempts; k += 1) {
        const at = new Date(assignedAt.getTime() + (2 + k * 5) * HOUR);
        const answered = reached && k === attempts - 1;
        const confirmed = i % 2 === 0;
        await CallLog.create({
          lead: lead._id, employee, customerPhone: phone, calledAt: at, direction: i % 6 === 0 ? 'inbound' : 'outbound',
          disposition: answered ? (status === 'interested' ? 'interested' : status === 'not-interested' ? 'not-interested' : 'answered') : ['no-answer', 'busy', 'switched-off'][(i + k) % 3],
          note: answered ? 'Spoke about budget and location.' : undefined,
          ...(confirmed ? {
            source: 'superfone', providerKey: `seed-${i}-${k}`, startedAt: at, requestUuid: `seed-req-${i}-${k}`,
            providerDisposition: answered ? 'ANSWER' : 'NOANSWER', duration: answered ? 45 + ((i * 37) % 300) : 0,
          } : {}),
        });
        calls += 1;
      }
      if (reached) {
        await Lead.updateOne({ _id: lead._id }, { 'telecalling.lastContactedAt': new Date(assignedAt.getTime() + 5 * HOUR) });
      }
      await Activity.create({ lead: lead._id, by: owner.user._id, type: 'call', text: reached ? 'Call recorded: answered' : 'Call recorded: no answer', createdAt: new Date(assignedAt.getTime() + 3 * HOUR) });
      await moved(status);
      if (status === 'converted') await Activity.updateOne({ lead: lead._id, to: 'converted' }, { text: 'assigned → converted: booked a 3 BHK' });
    }

    if (status === 'follow-up' || status === 'site-visit-scheduled' || status === 'interested') {
      const dueAt = new Date(Date.now() + (i % 2 ? 1 : -1) * ((1 + (i % 4)) * DAY)); // half are overdue
      await FollowUp.create({ lead: lead._id, employee, dueAt, note: 'Call back about the site visit', createdAt: assignedAt });
      await Lead.updateOne({ _id: lead._id }, { 'telecalling.nextFollowUpAt': dueAt });
      followUps += 1;
    } else if (status === 'converted') {
      await FollowUp.create({ lead: lead._id, employee, dueAt: new Date(assignedAt.getTime() + 2 * DAY), state: 'completed', closedAt: new Date(assignedAt.getTime() + 2 * DAY), createdAt: assignedAt });
      followUps += 1;
    } else if (status === 'lost') {
      await FollowUp.create({ lead: lead._id, employee, dueAt: new Date(assignedAt.getTime() + DAY), state: 'cancelled', closedAt: new Date(assignedAt.getTime() + DAY), createdAt: assignedAt });
      followUps += 1;
    }
  }
  console.log(`✔ telecalling demo data: ${team.length} telecallers, ${CUSTOMERS.length} leads (6 unassigned), ${calls} calls, ${followUps} follow-ups`);
  console.log(`  Staff login: /staff/login   password: ${PASSWORD}`);
  for (const t of TELECALLERS) console.log(`   ${t.email}  → ${t.name}`);
  console.log(`  Demo leads belong to ${admin.email}; sign in as an admin to see the performance dashboard.`);
}

seed()
  .catch((e) => { console.error('✖ seed failed:', e.message); process.exitCode = 1; })
  .finally(async () => { await mongoose.disconnect(); });
