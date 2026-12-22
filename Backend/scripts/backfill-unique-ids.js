require("dotenv").config();
const odm = require("../db/odm");
const User = require("../models/User");
const Vendor = require("../models/Vendor");
const { allocateUniqueId } = require("../utils/idSeries");

(async () => {
    await odm.connect();

    const employees = await User.find({
        userType: "ADMIN",
        $or: [{ uniqueId: { $exists: false } }, { uniqueId: null }, { uniqueId: "" }],
    }).select("_id name email isSuperAdmin");

    console.log(`Employees missing uniqueId: ${employees.length}`);
    for (const emp of employees) {
        const uniqueId = await allocateUniqueId("employee");
        await User.updateOne({ _id: emp._id }, { $set: { uniqueId } });
        console.log(`✓ Employee ${emp.name || emp.email} → ${uniqueId}`);
    }

    const vendors = await Vendor.find({
        $or: [{ uniqueId: { $exists: false } }, { uniqueId: null }, { uniqueId: "" }],
    }).select("_id name code");

    console.log(`Vendors missing uniqueId: ${vendors.length}`);
    for (const v of vendors) {
        const uniqueId = await allocateUniqueId("vendor");
        await Vendor.updateOne({ _id: v._id }, { $set: { uniqueId } });
        console.log(`✓ Vendor ${v.name} → ${uniqueId}`);
    }

    console.log("Done");
    await odm.disconnect();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
