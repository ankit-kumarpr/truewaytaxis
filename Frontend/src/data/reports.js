export const reportSummary = {
  totalRevenue: 485320,
  totalBookings: 1248,
  completedTrips: 1120,
  cancelledBookings: 48,
  avgBookingValue: 389,
  customerGrowth: 10.2,
  revenueGrowth: 18.7,
  tripGrowth: 14.3,
}

export const monthlyRevenue = [
  { month: 'Jul', revenue: 320000, bookings: 890 },
  { month: 'Aug', revenue: 355000, bookings: 950 },
  { month: 'Sep', revenue: 380000, bookings: 1020 },
  { month: 'Oct', revenue: 410000, bookings: 1100 },
  { month: 'Nov', revenue: 445000, bookings: 1180 },
  { month: 'Dec', revenue: 485320, bookings: 1248 },
]

export const serviceBreakdown = [
  { service: 'Outstation', bookings: 562, revenue: 218400, avgFare: 3886 },
  { service: 'Airport Transfer', bookings: 374, revenue: 112200, avgFare: 3000 },
  { service: 'Local Taxi', bookings: 187, revenue: 37400, avgFare: 200 },
  { service: 'Tour Packages', bookings: 125, revenue: 117320, avgFare: 9386 },
]

export const topDrivers = [
  { name: 'Suresh Yadav', trips: 420, revenue: 185000, rating: 4.9 },
  { name: 'Ajay Bisht', trips: 512, revenue: 210000, rating: 4.6 },
  { name: 'Dinesh Rawat', trips: 390, revenue: 168000, rating: 4.8 },
  { name: 'Ramesh Kumar', trips: 356, revenue: 142000, rating: 4.7 },
  { name: 'Manoj Thapa', trips: 298, revenue: 98000, rating: 4.8 },
]

export const topRoutes = [
  { route: 'Dehradun → Delhi', trips: 185, revenue: 832500 },
  { route: 'Dehradun → Mussoorie', trips: 142, revenue: 397600 },
  { route: 'Dehradun → Rishikesh', trips: 128, revenue: 256000 },
  { route: 'Haridwar → Chandigarh', trips: 65, revenue: 468000 },
  { route: 'Delhi → Dehradun', trips: 98, revenue: 470400 },
]

export const companyProfile = {
  name: 'Trueway Taxis',
  legalName: 'Trueway Taxis Private Limited',
  email: 'contact@truewaytaxis.com',
  phone: '+91 135 265 4321',
  altPhone: '+91 98765 00000',
  website: 'www.truewaytaxis.com',
  gstin: '05AABCT1234D1Z5',
  address: '45 Rajpur Road, Dehradun, Uttarakhand 248001',
  city: 'Dehradun',
  state: 'Uttarakhand',
  pincode: '248001',
  country: 'India',
  founded: '2018',
  description: 'Trueway Taxis is a premium taxi and tour booking service based in Dehradun, specializing in outstation trips, airport transfers, local taxis and curated tour packages across Uttarakhand and North India.',
}

export const settingsData = {
  general: {
    companyName: 'Trueway Taxis',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    dateFormat: 'DD/MM/YYYY',
    language: 'English',
  },
  booking: {
    autoConfirm: false,
    requireAdvance: true,
    advancePercent: 30,
    cancellationWindow: 24,
    defaultService: 'Outstation',
  },
  notifications: {
    emailAlerts: true,
    smsAlerts: true,
    bookingAlerts: true,
    paymentAlerts: true,
    tripAlerts: true,
    weeklyReport: true,
  },
  pricing: {
    baseFareLocal: 100,
    perKmLocal: 12,
    baseFareOutstation: 500,
    perKmOutstation: 14,
    nightChargePercent: 25,
    waitingChargePerHour: 150,
  },
}
