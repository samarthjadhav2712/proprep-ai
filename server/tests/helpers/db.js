/**
 * Per-test-file database. Call useTestDB() at the top of a test file.
 *
 * Every file gets a fresh, uniquely named database (so parallel files never
 * see each other's data) and drops it at the end.
 */
const crypto = require("crypto");
const mongoose = require("mongoose");

const useTestDB = () => {
    beforeAll(async () => {
        await mongoose.connect(process.env.MONGO_URI, { dbName: `test_${crypto.randomUUID()}` });
        // Build indexes NOW (normally async in the background), so tests that
        // rely on the unique email index don't race the index build.
        await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).init()));
    });

    afterAll(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });
};

/** Delete all documents, keep indexes. */
const clearDB = async () => {
    const { collections } = mongoose.connection;
    await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
};

module.exports = { useTestDB, clearDB };
