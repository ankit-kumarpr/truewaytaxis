require("dotenv").config();
const odm = require("../db/odm");
const Lead = require("../models/Lead");

(async () => {
    const uri = process.env.DATABASE_URL;
    if (!uri) throw new Error("Missing DATABASE_URL");
    await odm.connect();
    const r = await Lead.updateMany({ status: "CONVERTED" }, { $set: { status: "NEW" } });
    console.log("Updated leads:", r.modifiedCount ?? r.nModified ?? r);
    await odm.disconnect();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
