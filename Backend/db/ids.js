const crypto = require("crypto");

const newId = () => crypto.randomBytes(12).toString("hex");

class ObjectId {
    constructor(id) {
        this.id = id != null && String(id).trim() ? String(id) : newId();
    }
    toString() {
        return this.id;
    }
    toHexString() {
        return this.id;
    }
    equals(other) {
        return String(this.id) === String(other && other.id ? other.id : other);
    }
    valueOf() {
        return this.id;
    }
}

ObjectId.isValid = (value) => {
    const s = String(value && value.id ? value.id : value || "").trim();
    return /^[a-fA-F0-9]{24}$/.test(s);
};

const Types = { ObjectId };

const isObjectIdLike = (value) =>
    value instanceof ObjectId ||
    (value && typeof value === "object" && value._bsontype === "ObjectId");

const stringifyId = (value) => {
    if (value == null) return value;
    if (isObjectIdLike(value)) return String(value.id || value);
    return value;
};

module.exports = {
    ObjectId,
    Types,
    newId,
    isObjectIdLike,
    stringifyId,
};
