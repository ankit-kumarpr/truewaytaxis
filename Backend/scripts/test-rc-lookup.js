require("dotenv").config();
const odm = require("../db/odm");
const ApiSettings = require("../models/ApiSettings");
const { lookupVehicleRc } = require("../services/rcLookup.service");

(async () => {
    await odm.connect();

    // Ensure ApiSettings has RegCheck username from env
    let doc = await ApiSettings.findOne({ key: "default" });
    if (!doc) {
        doc = await ApiSettings.create({
            key: "default",
            regCheck: {
                username: process.env.REGCHECK_USERNAME || "",
                baseUrl: process.env.REGCHECK_BASE_URL || "https://www.regcheck.org.uk/api/reg.asmx",
            },
        });
    } else {
        if (!doc.regCheck) doc.regCheck = {};
        if (!doc.regCheck.username && process.env.REGCHECK_USERNAME) {
            doc.regCheck.username = process.env.REGCHECK_USERNAME;
        }
        if (!doc.regCheck.baseUrl) {
            doc.regCheck.baseUrl =
                process.env.REGCHECK_BASE_URL || "https://www.regcheck.org.uk/api/reg.asmx";
        }
        await doc.save();
    }

    const plate = process.argv[2] || "UK07BG9613";
    console.log("Looking up", plate, "as", doc.regCheck?.username || process.env.REGCHECK_USERNAME);
    try {
        const data = await lookupVehicleRc(plate);
        console.log(JSON.stringify(data, null, 2));
    } catch (e) {
        console.error("FAIL", e.status, e.message);
    }

    await odm.disconnect();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
