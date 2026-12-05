// A second, independent server process for the multi-instance tests. It gets
// its database and secret from the parent test's environment, listens on a
// free port and prints it. Not a test file itself.
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)/.test(process.env.MONGODB_URI || '') || !/^realestate_test_/.test(process.env.MONGODB_DB || '')) {
  throw new Error('instance.js only runs against a local test database');
}
const app = require('../src/app');
const { connect } = require('../src/config/db');

connect().then(() => {
  const server = app.listen(0, '127.0.0.1', () => console.log(`PORT=${server.address().port}`));
});
