import { Routes, Route, Navigate } from 'react-router-dom'
import AdminLayout from './components/layout/AdminLayout'
import ProtectedRoute from './components/auth/ProtectedRoute'
import RequirePermission from './components/auth/RequirePermission'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'

import LeadsList from './pages/leads/LeadsList'
import LeadForm from './pages/leads/LeadForm'
import LeadDetail from './pages/leads/LeadDetail'
import UnassignedBookings from './pages/bookings/UnassignedBookings'
import AssignedBookings from './pages/bookings/AssignedBookings'
import CompletedBookings from './pages/bookings/CompletedBookings'
import QuotationSentList from './pages/bookings/QuotationSentList'

import CustomersList from './pages/customers/CustomersList'
import CustomerForm from './pages/customers/CustomerForm'
import CustomerDetail from './pages/customers/CustomerDetail'

import DriversList from './pages/drivers/DriversList'
import DriverForm from './pages/drivers/DriverForm'
import DriverDetail from './pages/drivers/DriverDetail'

import VehiclesList from './pages/vehicles/VehiclesList'
import VehicleForm from './pages/vehicles/VehicleForm'
import VehicleDetail from './pages/vehicles/VehicleDetail'
import CarCategories from './pages/vehicles/CarCategories'

import TripTypes from './pages/trips/TripTypes'
import Zones from './pages/zones/Zones'
import FeedbackTypes from './pages/feedback/FeedbackTypes'
import FeedbackReport from './pages/feedback/FeedbackReport'

import InvoicesList from './pages/invoices/InvoicesList'
import QuotationsList from './pages/quotations/QuotationsList'
import PaymentsList from './pages/payments/PaymentsList'
import PaymentDetails from './pages/accounts/PaymentDetails'
import AddPayment from './pages/accounts/AddPayment'
import DriverPaymentList from './pages/accounts/DriverPaymentList'
import DriverPayout from './pages/accounts/DriverPayout'
import AccountsCompleteReport from './pages/accounts/AccountsCompleteReport'

import Settings from './pages/settings/Settings'
import ApiKeys from './pages/settings/ApiKeys'
import CompanyProfile from './pages/company/CompanyProfile'
import Notifications from './pages/notifications/Notifications'
import MyProfile from './pages/profile/MyProfile'

import Departments from './pages/organization/Departments'
import Designations from './pages/organization/Designations'
import Employees from './pages/organization/Employees'
import EmployeeForm from './pages/organization/EmployeeForm'
import EmployeeDetail from './pages/organization/EmployeeDetail'
import Vendors from './pages/vendors/Vendors'
import VendorForm from './pages/vendors/VendorForm'
import VendorDetail from './pages/vendors/VendorDetail'
import VendorTypes from './pages/vendors/VendorTypes'

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AdminLayout />}>
          <Route
            element={
              <RequirePermission
                permissions={['dashboard.view', 'leads.view', 'staff.view']}
              />
            }
          >
            <Route index element={<Dashboard />} />
          </Route>

          <Route path="profile" element={<MyProfile />} />

          <Route element={<RequirePermission allowAuth />}>
            <Route element={<RequirePermission permissions={['leads.create']} />}>
              <Route path="leads/new" element={<LeadForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['leads.edit']} />}>
              <Route path="leads/:code/edit" element={<LeadForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['leads.view', 'leads.feedback']} />}>
              <Route path="feedback" element={<FeedbackReport />} />
            </Route>
            <Route element={<RequirePermission permissions={['feedback_types.view']} />}>
              <Route path="feedback-types" element={<FeedbackTypes />} />
            </Route>

            <Route element={<RequirePermission permissions={['leads.view']} />}>
              <Route path="leads" element={<LeadsList />} />
              <Route path="leads/:code" element={<LeadDetail />} />
              <Route path="bookings/quotation-sent" element={<QuotationSentList />} />
              <Route path="bookings/unassigned" element={<UnassignedBookings />} />
              <Route path="bookings/assigned" element={<AssignedBookings />} />
              <Route path="bookings/completed" element={<CompletedBookings />} />
            </Route>

            <Route element={<RequirePermission permissions={['customers.create']} />}>
              <Route path="customers/new" element={<CustomerForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['customers.edit']} />}>
              <Route path="customers/:code/edit" element={<CustomerForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['customers.view']} />}>
              <Route path="customers" element={<CustomersList />} />
              <Route path="customers/:code" element={<CustomerDetail />} />
            </Route>

            <Route element={<RequirePermission permissions={['drivers.create']} />}>
              <Route path="drivers/new" element={<DriverForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['drivers.edit']} />}>
              <Route path="drivers/:code/edit" element={<DriverForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['drivers.convert', 'vendors.create']} />}>
              <Route path="drivers/:driverCode/become-vendor" element={<VendorForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['drivers.view']} />}>
              <Route path="drivers" element={<DriversList />} />
              <Route path="drivers/:code" element={<DriverDetail />} />
            </Route>

            <Route element={<RequirePermission permissions={['vehicles.create']} />}>
              <Route path="vehicles/new" element={<VehicleForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['vehicles.edit']} />}>
              <Route path="vehicles/:code/edit" element={<VehicleForm />} />
            </Route>
            <Route element={<RequirePermission permissions={['vehicles.view']} />}>
              <Route path="vehicles" element={<VehiclesList />} />
              <Route path="vehicles/:code" element={<VehicleDetail />} />
            </Route>

            <Route element={<RequirePermission permissions={['car_categories.view']} />}>
              <Route path="car-categories" element={<CarCategories />} />
            </Route>

            <Route element={<RequirePermission permissions={['trip_types.view']} />}>
              <Route path="trip-types" element={<TripTypes />} />
            </Route>

            <Route element={<RequirePermission permissions={['zones.view']} />}>
              <Route path="zones" element={<Zones />} />
            </Route>

            <Route element={<RequirePermission permissions={['leads.view', 'leads.quotations']} />}>
              <Route path="quotations" element={<QuotationsList />} />
            </Route>

            <Route
              element={
                <RequirePermission
                  permissions={['invoices.view', 'leads.bookings_confirm']}
                />
              }
            >
              <Route path="invoices" element={<InvoicesList />} />
            </Route>

            <Route element={<RequirePermission permissions={['leads.payments', 'leads.view']} />}>
              <Route path="payments" element={<PaymentsList />} />
            </Route>

            <Route
              element={
                <RequirePermission
                  permissions={['accounts.view', 'leads.payments', 'leads.view']}
                />
              }
            >
              <Route path="accounts" element={<PaymentDetails />} />
              <Route path="accounts/payment-details" element={<PaymentDetails />} />
              <Route path="accounts/complete-report" element={<AccountsCompleteReport />} />
              <Route path="accounts/add-payment" element={<AddPayment />} />
              <Route path="accounts/driver-payments" element={<DriverPaymentList />} />
              <Route path="accounts/driver-payout" element={<DriverPayout />} />
            </Route>
          </Route>

          <Route element={<RequirePermission permissions={['company.view', 'company.edit']} />}>
            <Route path="company" element={<CompanyProfile />} />
          </Route>
          <Route element={<RequirePermission permissions={['api_keys.view', 'api_keys.edit']} />}>
            <Route path="api-keys" element={<ApiKeys />} />
          </Route>

          <Route element={<RequirePermission permissions={['departments.view']} />}>
            <Route path="departments" element={<Departments />} />
          </Route>
          <Route element={<RequirePermission permissions={['designations.view']} />}>
            <Route path="designations" element={<Designations />} />
          </Route>
          <Route element={<RequirePermission permissions={['staff.create']} />}>
            <Route path="employees/new" element={<EmployeeForm />} />
          </Route>
          <Route element={<RequirePermission permissions={['staff.edit']} />}>
            <Route path="employees/:id/edit" element={<EmployeeForm />} />
          </Route>
          <Route element={<RequirePermission permissions={['staff.view']} />}>
            <Route path="employees" element={<Employees />} />
            <Route path="employees/:id" element={<EmployeeDetail />} />
          </Route>

          <Route element={<RequirePermission permissions={['vendors.create']} />}>
            <Route path="vendors/new" element={<VendorForm />} />
          </Route>
          <Route element={<RequirePermission permissions={['vendors.edit']} />}>
            <Route path="vendors/:code/edit" element={<VendorForm />} />
          </Route>
          <Route element={<RequirePermission permissions={['vendors.view']} />}>
            <Route path="vendors" element={<Vendors />} />
            <Route path="vendors/:code" element={<VendorDetail />} />
          </Route>
          <Route element={<RequirePermission permissions={['vendor_types.view']} />}>
            <Route path="vendor-types" element={<VendorTypes />} />
          </Route>

          <Route path="settings" element={<Settings />} />
          <Route path="notifications" element={<Notifications />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
