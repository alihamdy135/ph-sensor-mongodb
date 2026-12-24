import { MongoClient } from "mongodb";

let connection;

export function storageConfigured() {
  return Boolean(process.env.MONGODB_URI || process.env.MONGODB_ATLAS_URI);
}

export async function readings() {
  if (!connection) {
    const client = new MongoClient(process.env.MONGODB_URI || process.env.MONGODB_ATLAS_URI, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
    });
    connection = client.connect().then(async () => {
      const collection = client.db(process.env.MONGODB_DB || "ph_sensor").collection("readings");
      await collection.createIndexes([
        { key: { measuredAt: -1, receivedAt: -1 }, name: "recent" },
        { key: { deviceId: 1, measuredAt: -1, receivedAt: -1 }, name: "device_recent" },
        { key: { deviceId: 1, measuredAt: -1, _id: -1 }, name: "device_history" },
      ]);
      return collection;
    }).catch(async (error) => {
      await client.close().catch(() => {});
      connection = undefined;
      throw error;
    });
  }
  return connection;
}
