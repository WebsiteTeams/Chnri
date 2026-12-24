require('dotenv').config();
const app = require('./app');
const { connect } = require('./config/db');

const PORT = process.env.PORT || 5001;

async function start() {
  try {
    await connect();
    console.log('→ MongoDB connected');
  } catch (e) {
    console.error('✖ database unreachable:', e.message);
    process.exit(1);
  }

  // keeps bank auction statuses (upcoming, live, completed) in step with their dates
  if (process.env.NODE_ENV !== 'test') require('./services/bankAuction/lifecycle').startScheduler();
  if (process.env.NODE_ENV !== 'test') require('./services/telecalling/assignment').startScheduler();

  if (process.env.NODE_ENV !== 'test') require('./services/videoStudio/jobs').startScheduler();
  // closes home bookings the provider never answered
  if (process.env.NODE_ENV !== 'test') require('./services/servicesPlatform/booking').startScheduler();

  app.listen(PORT, () => {
    console.log(`\n  API ready  →  http://localhost:${PORT}/api`);
    console.log(`  Health     →  http://localhost:${PORT}/api/health\n`);
    require('./utils/keepAwake')();
  });
}

start();
