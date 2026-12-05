
require('dotenv').config();
// this script must never create or alter indexes on the database it inspects
require('mongoose').set('autoIndex', false);
const { connect, disconnect } = require('../config/db');
const Project = require('../models/Project');
const ProjectDocument = require('../models/ProjectDocument');
const AuditLog = require('../models/AuditLog');
const User = require('../models/User');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

/** What the in-app "submit for verification" step would still ask for. */
function missingFor(project, docTypes) {
  const missing = [];
  if (!project.reraNo) missing.push('RERA number');
  if (!project.reraPromoterName) missing.push('RERA promoter name');
  if (!project.surveyNumbers?.length) missing.push('survey numbers');
  if (!project.village || !project.taluk || !project.district) missing.push('village/taluk/district');
  if (!project.landOwnershipType) missing.push('land ownership type');
  if (!docTypes.includes('rera_certificate')) missing.push('RERA certificate document');
  if (project.landOwnershipType === 'jda_poa' && !docTypes.includes('jda_poa')) missing.push('JDA/POA document');
  return missing;
}

async function report() {
  const projects = await Project.find({}).populate('builder', 'name email approvalStatus status').sort({ createdAt: 1 }).lean();
  const docs = await ProjectDocument.find({ project: { $in: projects.map((p) => p._id) } }).select('project type').lean();
  const byProject = {};
  for (const d of docs) (byProject[String(d.project)] ||= []).push(d.type);

  const counts = {};
  console.log(`\n${projects.length} project(s)\n`);
  for (const p of projects) {
    counts[p.verificationStatus] = (counts[p.verificationStatus] || 0) + 1;
    const types = byProject[String(p._id)] || [];
    const missing = missingFor(p, types);
    console.log(`${p._id}  [${p.verificationStatus}]  ${p.name}`);
    console.log(`    builder: ${p.builder?.name || '(missing account)'} — account ${p.builder?.approvalStatus || 'approved'}/${p.builder?.status || '?'}`);
    console.log(`    RERA no: ${p.reraNo || '—'} · documents: ${types.length ? types.join(', ') : 'none'} · created ${p.createdAt?.toISOString().slice(0, 10)}`);
    console.log(`    ${missing.length ? `still missing for a normal submission: ${missing.join(', ')}` : 'has everything a normal submission needs'}`);
  }
  console.log('\nBy status:', counts);
  console.log(`Public right now: ${counts.verified || 0} of ${projects.length}\n`);
}

async function verify(ids, byEmail, reason) {
  if (!byEmail || !reason || reason.trim().length < 10) {
    throw new Error('--verify needs --by <admin email> and --reason "<at least a short sentence>"');
  }
  if (ids.some((id) => !/^[0-9a-fA-F]{24}$/.test(id))) throw new Error('Every id given to --verify must be a project id from the report');
  const admin = await User.findOne({ email: byEmail.toLowerCase(), role: 'admin', status: 'active' }).select('_id name').lean();
  if (!admin) throw new Error(`${byEmail} is not an active admin account`);

  for (const id of ids) {
    const project = await Project.findById(id).populate('builder', 'approvalStatus status name');
    if (!project) { console.log(`✖ ${id}: no such project — skipped`); continue; }
    if (project.verificationStatus === 'verified') { console.log(`= ${id}: already verified — ${project.name}`); continue; }
    if (!project.builder || project.builder.status !== 'active' || ['pending', 'rejected'].includes(project.builder.approvalStatus)) {
      console.log(`✖ ${id}: builder account is not an active, approved one — skipped (${project.name})`);
      continue;
    }
    const previous = project.verificationStatus;
    project.verificationStatus = 'verified';
    project.reviewedBy = admin._id;
    project.reviewedAt = new Date();
    project.reviewNote = `Existing project confirmed: ${reason}`.slice(0, 500);
    await project.save();
    await AuditLog.create({
      admin: admin._id, targetUser: project.builder._id, action: 'project_verification',
      previousStatus: previous, newStatus: 'verified', reason: `${project.name} — existing project confirmed: ${reason}`.slice(0, 500),
    });
    console.log(`✔ ${id}: verified — ${project.name}`);
  }
}

async function main() {
  if (process.argv.includes('--all')) throw new Error('There is no --all. Projects are confirmed one by one, by id.');
  await connect();
  const ids = arg('verify');
  if (ids) await verify(ids.split(',').map((s) => s.trim()).filter(Boolean), arg('by'), arg('reason'));
  await report();
}

main()
  .catch((e) => { console.error(`✖ ${e.message}`); process.exitCode = 1; })
  .finally(() => disconnect());
