const {
    PAYMENT_MODES,
    COLLECTION_TYPES,
} = require("../models/Booking");

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const computePaymentPlan = (totalAmount, body = {}) => {
    const total = round2(totalAmount);
    const mode = String(body.paymentMode || "").toUpperCase();
    if (!PAYMENT_MODES.includes(mode)) {
        const err = new Error(`paymentMode must be one of: ${PAYMENT_MODES.join(", ")}`);
        err.status = 400;
        throw err;
    }

    const plan = {
        paymentMode: mode,
        totalAmount: total,
        collectionType: "FULL",
        advancePercent: 50,
        requiredAdvance: 0,
        companyPercent: 0,
        driverPercent: 0,
        companyShare: 0,
        driverShare: 0,
        companyCollectionType: "FULL",
        driverCollectionType: "FULL",
        companyAdvancePercent: 50,
        driverAdvancePercent: 50,
        companyRequiredAdvance: 0,
        driverRequiredAdvance: 0,
    };

    if (mode === "COMPANY" || mode === "DRIVER") {
        const ct = String(body.collectionType || "FULL").toUpperCase();
        if (!COLLECTION_TYPES.includes(ct)) {
            const err = new Error("collectionType must be FULL or HALF");
            err.status = 400;
            throw err;
        }
        plan.collectionType = ct;
        plan.advancePercent =
            ct === "HALF"
                ? Math.min(100, Math.max(0, Number(body.advancePercent) || 50))
                : 100;
        plan.requiredAdvance = round2((total * plan.advancePercent) / 100);
        if (mode === "COMPANY") {
            plan.companyShare = total;
            plan.companyRequiredAdvance = plan.requiredAdvance;
            plan.companyCollectionType = ct;
            plan.companyAdvancePercent = plan.advancePercent;
        } else {
            plan.driverShare = total;
            plan.driverRequiredAdvance = plan.requiredAdvance;
            plan.driverCollectionType = ct;
            plan.driverAdvancePercent = plan.advancePercent;
        }
    } else {
        const cp = Number(body.companyPercent);
        const dp = Number(body.driverPercent);
        if (!Number.isFinite(cp) || !Number.isFinite(dp) || Math.abs(cp + dp - 100) > 0.01) {
            const err = new Error("Company percentage + Driver percentage must equal 100");
            err.status = 400;
            throw err;
        }
        plan.companyPercent = cp;
        plan.driverPercent = dp;
        plan.companyShare = round2((total * cp) / 100);
        plan.driverShare = round2((total * dp) / 100);

        const cct = String(body.companyCollectionType || "FULL").toUpperCase();
        const dct = String(body.driverCollectionType || "FULL").toUpperCase();
        if (!COLLECTION_TYPES.includes(cct) || !COLLECTION_TYPES.includes(dct)) {
            const err = new Error("company/driver collectionType must be FULL or HALF");
            err.status = 400;
            throw err;
        }
        plan.companyCollectionType = cct;
        plan.driverCollectionType = dct;
        plan.companyAdvancePercent =
            cct === "HALF"
                ? Math.min(100, Math.max(0, Number(body.companyAdvancePercent) || 50))
                : 100;
        plan.driverAdvancePercent =
            dct === "HALF"
                ? Math.min(100, Math.max(0, Number(body.driverAdvancePercent) || 50))
                : 100;
        plan.companyRequiredAdvance = round2(
            (plan.companyShare * plan.companyAdvancePercent) / 100
        );
        // BOTH: company share due now; driver share stays pending for later
        plan.driverRequiredAdvance = 0;
        plan.requiredAdvance = plan.companyRequiredAdvance;
    }

    return plan;
};

module.exports = { round2, computePaymentPlan };
