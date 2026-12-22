/**
 * One-shot: geocode pickupLocation and set zone / pickupLat / pickupLng on leads missing zone.
 * Usage: node scripts/backfill-lead-zones.js [--limit=50]
 */
require("dotenv").config();
const odm = require("../db/odm");
const Lead = require("../models/Lead");
const { resolveZoneFromPickup } = require("../utils/geoZone");

const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const limit = limitArg ? Math.max(1, parseInt(limitArg.split("=")[1], 10) || 50) : 200;

async function main() {
    const uri = process.env.DATABASE_URL;
    if (!uri) {
        console.error("DATABASE_URL missing");
        process.exit(1);
    }
    await odm.connect();
    const leads = await Lead.find({
        $or: [{ zone: null }, { zone: { $exists: false } }],
        pickupLocation: { $exists: true, $nin: [null, ""] },
    })
        .select("_id uniqueId pickupLocation zone")
        .limit(limit)
        .lean();

    console.log(`Found ${leads.length} leads without zone (limit ${limit})`);
    let ok = 0;
    let matched = 0;
    for (const lead of leads) {
        try {
            const resolved = await resolveZoneFromPickup(lead.pickupLocation);
            await Lead.updateOne(
                { _id: lead._id },
                {
                    $set: {
                        zone: resolved.zoneId || null,
                        pickupLat: resolved.lat,
                        pickupLng: resolved.lng,
                    },
                }
            );
            ok += 1;
            if (resolved.zoneId) {
                matched += 1;
                console.log(`  ${lead.uniqueId || lead._id} → ${resolved.zoneName || resolved.zoneId}`);
            } else {
                console.log(`  ${lead.uniqueId || lead._id} → (no zone match)`);
            }
            // be kind to geocoders
            await new Promise((r) => setTimeout(r, 250));
        } catch (e) {
            console.error(`  fail ${lead.uniqueId || lead._id}:`, e.message);
        }
    }
    console.log(`Done. Updated ${ok}, zone matched ${matched}`);
    await odm.disconnect();
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
