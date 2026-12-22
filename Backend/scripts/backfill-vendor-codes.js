require("dotenv").config();
const crypto = require("crypto");
const odm = require("../db/odm");
const Vendor = require("../models/Vendor");

const makeVendorCode = () => `vnd_${crypto.randomBytes(10).toString("hex")}`;

(async () => {
    await odm.connect();
    const missing = await Vendor.find({
        $or: [{ code: { $exists: false } }, { code: null }, { code: "" }],
    }).select("_id name");

    console.log(`Found ${missing.length} vendors without code`);
    for (const row of missing) {
        const code = makeVendorCode();
        await Vendor.collection.updateOne({ _id: row._id }, { $set: { code } });
        console.log(`✓ ${row.name} → ${code}`);
    }

    const rows = await Vendor.find({}).select("name code").lean();
    console.log(JSON.stringify(rows, null, 2));
    await odm.disconnect();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
