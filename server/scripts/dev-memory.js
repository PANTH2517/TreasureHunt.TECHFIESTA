const os = require('os');
const path = require('path');
const fs = require('fs');
const { MongoMemoryServer } = require('mongodb-memory-server');

async function main() {
  const dbPath = process.env.DEV_DB_PATH || path.join(os.homedir(), '.paradox-hunt-devdb');
  fs.mkdirSync(dbPath, { recursive: true });
  const mongod = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = mongod.getUri('paradox');
  console.log(`Local development database at ${dbPath}`);
  const { start } = require('../index');
  await start(process.env.MONGODB_URI);
  const stop = async () => {
    await mongod.stop({ doCleanup: false });
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
