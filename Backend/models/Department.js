const odm = require("../db/odm");

const departmentSchema = new odm.Schema({
    name: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    status: {
        type: String,
        enum: ["ACTIVE", "INACTIVE"],
        default: "ACTIVE"
    },
    createdBy: {
        type: odm.Schema.Types.ObjectId,
        ref: "User"
    }
}, { timestamps: true });

module.exports = odm.model("Department", departmentSchema);
