/* Make vendor email unique+sparse so login-less vendors are allowed */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const odm = require("../db/odm");

(async () => {
    await odm.connect();
    const col = odm.connection.collection("vendors");
    const indexes = await col.indexes();
    console.log(
        "before",
        indexes.filter((i) => i.key && i.key.email)
    );

    for (const idx of indexes) {
        if (idx.key && idx.key.email === 1 && idx.name && idx.name !== "_id_") {
            try {
                await col.dropIndex(idx.name);
                console.log("dropped", idx.name);
            } catch (e) {
                console.warn("drop failed", idx.name, e.message);
            }
        }
    }

    // Clear empty-string emails so sparse unique works
    const cleared = await col.updateMany(
        { $or: [{ email: "" }, { email: null }] },
        { $unset: { email: "" } }
    );
    console.log("cleared empty emails", cleared.modifiedCount);

    await col.createIndex({ email: 1 }, { unique: true, sparse: true, name: "email_1_sparse" });
    console.log(
        "after",
        (await col.indexes()).filter((i) => i.key && i.key.email)
    );
    await odm.disconnect();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
