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

  app.listen(PORT, () => {
    console.log(`\n  API ready  →  http://localhost:${PORT}/api`);
    console.log(`  Health     →  http://localhost:${PORT}/api/health\n`);
  });
}

start();
