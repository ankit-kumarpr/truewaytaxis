const odm = require("../db/odm");
const bcrypt = require("bcryptjs");

const addressSchema = new odm.Schema(
    {
        city: { type: String, required: true },
        state: { type: String, required: true },
        pincode: { type: String, required: true },
        locality: { type: String, required: true },
        street: { type: String, required: true },
        landmark: { type: String },
    },
    { _id: false }
);

const employeeDocumentSchema = new odm.Schema(
    {
        name: { type: String, required: true, trim: true },
        url: { type: String, required: true },
        publicId: { type: String, default: "" },
        resourceType: { type: String, default: "image" },
        originalName: { type: String, default: "" },
        mimeType: { type: String, default: "" },
        size: { type: Number, default: 0 },
        uploadedAt: { type: Date, default: Date.now },
    },
    { _id: true }
);

const userSchema = new odm.Schema(
    {
        name: { type: String, required: true },
        /** Business unique ID — e.g. TWEMP0001 */
        uniqueId: {
            type: String,
            unique: true,
            sparse: true,
            trim: true,
            uppercase: true,
        },
        email: { type: String, required: true, unique: true, lowercase: true },
        phone: { type: String, required: true, unique: true },
        password: { type: String, required: true, select: false },
        userType: {
            type: String,
            enum: ["ADMIN"],
            required: true,
            default: "ADMIN",
        },
        status: {
            type: String,
            enum: ["ACTIVE", "INACTIVE", "BLOCKED"],
            default: "ACTIVE",
        },
        address: { type: addressSchema, required: true },
        department: {
            type: odm.Schema.Types.ObjectId,
            ref: "Department",
            default: null,
        },
        designation: {
            type: odm.Schema.Types.ObjectId,
            ref: "Designation",
            default: null,
        },
        /**
         * Full bypass — owner / main admin.
         * Explicit true = super. Explicit false = never auto-promoted.
         * Legacy null kept as super in resolvePermissions (old owner docs only).
         */
        isSuperAdmin: {
            type: Boolean,
            default: false,
        },
        /**
         * Option C micro overrides on top of designation template:
         * grant = extra allow, deny = strip even if designation has it
         */
        permissionOverrides: {
            grant: { type: [String], default: [] },
            deny: { type: [String], default: [] },
        },
        /** Named docs: Aadhaar / offer letter / etc — image or PDF */
        documents: {
            type: [employeeDocumentSchema],
            default: [],
        },
        refreshToken: { type: String, select: false },
        /** Bumped on logout / password change — invalidates outstanding access JWTs */
        tokenVersion: { type: Number, default: 0 },
        loginFailedAttempts: { type: Number, default: 0 },
        loginLockUntil: { type: Date, default: null },
        createdBy: {
            type: odm.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
    },
    { timestamps: true }
);

userSchema.pre("save", async function () {
    if (!this.isModified("password")) return;
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

userSchema.methods.matchPassword = async function (enteredPassword) {
    if (!this.password || enteredPassword == null) return false;
    return await bcrypt.compare(String(enteredPassword), this.password);
};

module.exports = odm.model("User", userSchema);
