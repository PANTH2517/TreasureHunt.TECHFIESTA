const os = require('os');
const path = require('path');
const fs = require('fs');
const { MongoMemoryServer } = require('mongodb-memory-server');

async function main() {
  const dbPath = path.join(os.homedir(), '.treasure-hunt-devdb');
  fs.mkdirSync(dbPath, { recursive: true });
  const mongo = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger' } });
  await require('./index').start(mongo.getUri('treasurehunt'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
