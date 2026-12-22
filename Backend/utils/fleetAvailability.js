const Driver = require("../models/Driver");
const Vehicle = require("../models/Vehicle");
const Booking = require("../models/Booking");

/** Bookings that still hold a driver/vehicle as busy */
const activeFleetFilter = (exceptBookingId) => {
    const filter = {
        assignmentStatus: "ASSIGNED",
        status: { $nin: ["COMPLETED", "CANCELLED"] },
        tripStatus: { $ne: "COMPLETED" },
    };
    if (exceptBookingId) {
        filter._id = { $ne: exceptBookingId };
    }
    return filter;
};

const isDriverOnOtherActiveBooking = async (driverId, exceptBookingId) => {
    if (!driverId) return false;
    return Boolean(
        await Booking.exists({
            ...activeFleetFilter(exceptBookingId),
            driver: driverId,
        })
    );
};

const isVehicleOnOtherActiveBooking = async (vehicleId, exceptBookingId) => {
    if (!vehicleId) return false;
    return Boolean(
        await Booking.exists({
            ...activeFleetFilter(exceptBookingId),
            vehicle: vehicleId,
        })
    );
};

const markDriverBusy = async (driverId) => {
    if (!driverId) return;
    await Driver.updateOne({ _id: driverId }, { $set: { availability: "BUSY" } });
};

const markVehicleBusy = async (vehicleId) => {
    if (!vehicleId) return;
    await Vehicle.updateOne({ _id: vehicleId }, { $set: { availability: "BUSY" } });
};

const markFleetBusy = async (driverId, vehicleId) => {
    await Promise.all([markDriverBusy(driverId), markVehicleBusy(vehicleId)]);
};

/**
 * Set FREE only when the unit is not still assigned on another active booking.
 * Pass exceptBookingId when releasing after completing / changing the current booking.
 */
const releaseDriverIfIdle = async (driverId, exceptBookingId = null) => {
    if (!driverId) return;
    if (await isDriverOnOtherActiveBooking(driverId, exceptBookingId)) return;
    await Driver.updateOne({ _id: driverId }, { $set: { availability: "FREE" } });
};

const releaseVehicleIfIdle = async (vehicleId, exceptBookingId = null) => {
    if (!vehicleId) return;
    if (await isVehicleOnOtherActiveBooking(vehicleId, exceptBookingId)) return;
    await Vehicle.updateOne({ _id: vehicleId }, { $set: { availability: "FREE" } });
};

const releaseFleetIfIdle = async (driverId, vehicleId, exceptBookingId = null) => {
    await Promise.all([
        releaseDriverIfIdle(driverId, exceptBookingId),
        releaseVehicleIfIdle(vehicleId, exceptBookingId),
    ]);
};

/**
 * After assign / reassign: free previous units (if idle), mark new ones BUSY.
 */
const syncFleetAvailabilityOnAssign = async ({
    bookingId,
    previousDriverId = null,
    previousVehicleId = null,
    nextDriverId = null,
    nextVehicleId = null,
}) => {
    const prevDriver = previousDriverId ? String(previousDriverId) : "";
    const prevVehicle = previousVehicleId ? String(previousVehicleId) : "";
    const nextDriver = nextDriverId ? String(nextDriverId) : "";
    const nextVehicle = nextVehicleId ? String(nextVehicleId) : "";

    if (prevDriver && prevDriver !== nextDriver) {
        await releaseDriverIfIdle(prevDriver, bookingId);
    }
    if (prevVehicle && prevVehicle !== nextVehicle) {
        await releaseVehicleIfIdle(prevVehicle, bookingId);
    }
    await markFleetBusy(nextDriverId, nextVehicleId);
};

module.exports = {
    markFleetBusy,
    markDriverBusy,
    markVehicleBusy,
    releaseFleetIfIdle,
    releaseDriverIfIdle,
    releaseVehicleIfIdle,
    syncFleetAvailabilityOnAssign,
    isDriverOnOtherActiveBooking,
    isVehicleOnOtherActiveBooking,
};
