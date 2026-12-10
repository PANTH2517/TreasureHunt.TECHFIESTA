const mongoose = require('mongoose');

const FROM = process.env.FROM_URI;
const TO = process.env.TO_URI;

async function main() {
  if (!FROM || !TO) throw new Error('Set FROM_URI (old database) and TO_URI (new database) first.');
  if (FROM === TO) throw new Error('FROM_URI and TO_URI are the same. Nothing was copied.');
  const from = await mongoose.createConnection(FROM).asPromise();
  const to = await mongoose.createConnection(TO).asPromise();
  console.log(`Copying from "${from.db.databaseName}" to "${to.db.databaseName}"`);

  const names = (await from.db.listCollections().toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.'));
  for (const name of names) {
    if ((await to.db.collection(name).countDocuments()) > 0) {
      throw new Error(`The new database already has data in "${name}". Use an empty database. Nothing more was copied.`);
    }
  }

  for (const name of names) {
    const docs = await from.db.collection(name).find().toArray();
    if (docs.length) await to.db.collection(name).insertMany(docs);
    console.log(`  ${name}: ${docs.length} copied`);
  }

  await from.close();
  await to.close();
  console.log('Done. The old database was not changed.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
