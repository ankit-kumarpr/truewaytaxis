/** Fixed system default when vendor has no custom sharePercent. */
const DEFAULT_VENDOR_SHARE_PERCENT = 80;

const getGlobalVendorSharePercent = async () => DEFAULT_VENDOR_SHARE_PERCENT;

const invalidateVendorShareCache = () => {};

const resolveShare = (vendorShare, globalShare = DEFAULT_VENDOR_SHARE_PERCENT) => {
    const global = Number.isFinite(Number(globalShare))
        ? Number(globalShare)
        : DEFAULT_VENDOR_SHARE_PERCENT;
    if (vendorShare != null && vendorShare !== "" && Number.isFinite(Number(vendorShare))) {
        return {
            sharePercent: Number(vendorShare),
            useGlobalShare: false,
            effectiveSharePercent: Number(vendorShare),
            defaultVendorSharePercent: global,
        };
    }
    return {
        sharePercent: null,
        useGlobalShare: true,
        effectiveSharePercent: global,
        defaultVendorSharePercent: global,
    };
};

module.exports = {
    DEFAULT_VENDOR_SHARE_PERCENT,
    getGlobalVendorSharePercent,
    invalidateVendorShareCache,
    resolveShare,
};
