require("dotenv").config();
const odm = require("../db/odm");

(async () => {
    await odm.connect();
    const N = odm.connection.collection("notifications");
    const adminId = new odm.Types.ObjectId("6b16d58c8a5da64a88d3f19a");
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const rows = await N.aggregate([
        {
            $match: {
                user: { $ne: adminId },
                createdAt: { $gte: since },
            },
        },
        {
            $group: {
                _id: {
                    title: "$title",
                    message: "$message",
                    type: "$type",
                    link: "$link",
                    bucket: {
                        $dateToString: {
                            format: "%Y-%m-%dT%H:%M",
                            date: "$createdAt",
                        },
                    },
                },
                sample: { $first: "$$ROOT" },
            },
        },
        { $sort: { "sample.createdAt": -1 } },
        { $limit: 40 },
    ]).toArray();

    let inserted = 0;
    for (const r of rows) {
        const s = r.sample;
        const exists = await N.findOne({
            user: adminId,
            title: s.title,
            message: s.message,
            type: s.type,
            createdAt: s.createdAt,
        });
        if (exists) continue;
        await N.insertOne({
            user: adminId,
            type: s.type,
            title: s.title,
            message: s.message || "",
            link: s.link || "",
            meta: s.meta || null,
            read: false,
            readAt: null,
            createdBy: s.createdBy || null,
            createdAt: s.createdAt,
            updatedAt: new Date(),
        });
        inserted += 1;
    }

    const unread = await N.countDocuments({ user: adminId, read: false });
    console.log(JSON.stringify({ inserted, unread }));
    await odm.disconnect();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
