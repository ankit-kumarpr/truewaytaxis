import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  History,
  LayoutDashboard,
  MapPin,
  Pencil,
  PhoneCall,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  UserPlus,
} from 'lucide-react'
import PageHeader from '../../components/ui/PageHeader'
import StatusBadge from '../../components/ui/StatusBadge'
import ConfirmationDialog from '../../components/ui/ConfirmationDialog'
import Modal from '../../components/ui/Modal'
import FormField from '../../components/ui/FormField'
import DriverFareFields, {
  completeFareFromRow,
  driverFareBodyFromForm,
  driverFareDeficit,
  driverFareOverConfirmMessage,
  isDriverFareOverTotal,
  moneyToInput,
  resolveBookingTotalFare,
} from '../../components/ui/DriverFareFields'
import OtherChargesEditor from '../../components/ui/OtherChargesEditor'
import OtherChargesList from '../../components/ui/OtherChargesList'
import {
  hydrateOtherChargeItems,
  otherChargeItemsPayload,
  sumOtherChargeItems,
} from '../../utils/otherCharges'
import EmptyState from '../../components/ui/EmptyState'
import Pagination from '../../components/ui/Pagination'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import {
  getLead,
  deleteLead,
  convertLead,
  changeLeadStatus,
  getLeadActivity,
  listFollowUps,
  createFollowUp,
  updateFollowUp,
  deleteFollowUp,
  completeFollowUp,
  rescheduleFollowUp,
  listQuotations,
  createQuotation,
  updateQuotationDraft,
  deleteQuotationDraft,
  duplicateQuotation,
  generateQuotationPdf,
  downloadQuotationPdf,
  sendQuotation,
  acceptQuotation,
  rejectQuotation,
  approveCustomer,
  saveFinalTrip,
  uploadLeadDocument,
  buildLeadDocumentFormData,
  configurePayment,
  recordPayment,
  buildPaymentRecordFormData,
  getPaymentSummary,
  confirmBooking,
  assignFleet,
  updateFleetDriverFare,
  completeTrip,
  getLeadBooking,
  getRazorpayStatus,
  getPaymentQrStatus,
  payWithRazorpay,
  listInvoices,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  sendInvoice,
  downloadInvoicePdf,
  calcQuotationTotals,
  LEAD_SOURCES,
  LEAD_STATUSES,
} from '../../api/leads'
import { CUSTOMER_TYPES } from '../../api/customers'
import CustomerTypeBadge, { customerTypeLabel } from '../../components/ui/CustomerTypeBadge'
import { listCarCategories } from '../../api/carCategories'
import { listVendors } from '../../api/vendors'
import { listDrivers } from '../../api/drivers'
import { listVehicles } from '../../api/vehicles'
import { getCompany } from '../../api/company'
import { calcTotalDays, formatCurrency, formatDate, formatDateTime, formatTravelRange } from '../../utils/format'
import PaymentQrPanel from '../../components/ui/PaymentQrPanel'
import { defaultSendChannels } from '../../utils/sendChannels'
import { buildQuotationMessages } from '../../utils/quotationMessages'

const SOURCE_LABEL = Object.fromEntries(LEAD_SOURCES.map((s) => [s.value, s.label]))
const STATUS_LABEL = Object.fromEntries(LEAD_STATUSES.map((s) => [s.value, s.label]))

const BOOKED_STATUSES = new Set([
  'UNASSIGNED',
  'ASSIGNED',
  'TRIP_STARTED',
  'COMPLETED',
  'CONFIRMED',
])

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'followups', label: 'Follow-ups', icon: CalendarClock },
  { id: 'quotations', label: 'Quotations', icon: FileText },
  { id: 'booking', label: 'Booking', icon: CreditCard },
  { id: 'activity', label: 'Activity', icon: History },
]

const FOLLOW_UP_TYPES = [
  { value: 'PHONE_CALL', label: 'Phone call' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'SMS', label: 'SMS' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'MEETING', label: 'Meeting' },
  { value: 'OTHER', label: 'Other' },
]

const CUSTOMER_RESPONSES = [
  { value: '', label: '—' },
  { value: 'INTERESTED', label: 'Interested' },
  { value: 'NOT_INTERESTED', label: 'Not interested' },
  { value: 'NEED_TIME', label: 'Need time' },
  { value: 'ASKED_FOR_QUOTATION', label: 'Asked for quotation' },
  { value: 'PRICE_DISCUSSION', label: 'Price discussion' },
  { value: 'CALL_BACK_LATER', label: 'Call back later' },
]

const FU_SCOPES = [
  { value: '', label: 'All open' },
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'completed', label: 'Completed' },
]

const PAYMENT_METHODS = ['RAZORPAY', 'UPI', 'BANK_TRANSFER', 'CASH', 'CARD', 'OTHER']
const MANUAL_STATUSES = new Set(['NEW', 'FOLLOW_UP', 'LOST', 'CANCELLED'])
/** Synthetic vendor option for single / unassigned drivers & vehicles */
const OTHER_VENDOR = '__other__'

function Tile({ label, value, children }) {
  return (
    <div className="rounded-lg bg-surface-muted border border-border px-3 py-2.5">
      <p className="text-[11px] text-text-secondary mb-0.5">{label}</p>
      {children || <p className="text-[13px] font-medium text-text break-words">{value ?? '—'}</p>}
    </div>
  )
}

function emptyFollowUpForm() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return {
    followUpDate: d.toISOString().slice(0, 10),
    followUpTime: '10:00 AM',
    followUpType: 'PHONE_CALL',
    purpose: '',
    discussionNotes: '',
    customerResponse: '',
  }
}

function quotationFormFromLead(lead) {
  return {
    customerName: lead?.name || '',
    customerPhone: lead?.phone || '',
    customerEmail: lead?.email || '',
    travelDate: lead?.travelDate || '',
    travelEndDate: lead?.travelEndDate || '',
    pickupTime: lead?.travelTime || '',
    pickupAddress: lead?.pickupLocation || '',
    dropAddress: lead?.dropLocation || '',
    travelType: lead?.tripType?.name || '',
    vehicleCategory: lead?.vehicleCategory?.id || '',
    vehicleType: lead?.vehicleCategory?.name || '',
    totalDays: lead?.totalDays || 1,
    specialNotes: lead?.remark || '',
    validityNotes: '',
    validUntil: '',
    baseFare:
      lead?.tripPrice != null && lead.tripPrice !== '' ? lead.tripPrice : '',
    gstPercent:
      lead?.gstPercent != null && lead.gstPercent !== '' ? lead.gstPercent : '',
    discount: 0,
    tollCharges: lead?.tollCharges != null && lead.tollCharges !== '' ? lead.tollCharges : 0,
    parkingCharges:
      lead?.parkingCharges != null && lead.parkingCharges !== '' ? lead.parkingCharges : 0,
    otherCharges: lead?.otherCharges != null && lead.otherCharges !== '' ? lead.otherCharges : 0,
    otherChargeItems: hydrateOtherChargeItems(lead?.otherChargeItems, lead?.otherCharges),
    additionalCharges:
      (Number(lead?.tollCharges) || 0) +
      (Number(lead?.parkingCharges) || 0) +
      (Number(lead?.otherCharges) || 0),
  }
}

export default function LeadDetail() {
  const { code } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { can } = useAuth()
  const { addToast } = useToast()

  const [lead, setLead] = useState(null)
  const [loading, setLoading] = useState(true)
  const initialTab = TABS.some((t) => t.id === searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'overview'
  const [tab, setTab] = useState(initialTab)

  useEffect(() => {
    const q = searchParams.get('tab')
    if (q && TABS.some((t) => t.id === q) && q !== tab) setTab(q)
  }, [searchParams, tab])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [convertOpen, setConvertOpen] = useState(false)
  const [customerType, setCustomerType] = useState('UNVERIFIED')
  const [converting, setConverting] = useState(false)

  const [statusModal, setStatusModal] = useState(null)
  const [statusReason, setStatusReason] = useState('')
  const [statusNotes, setStatusNotes] = useState('')
  const [statusBusy, setStatusBusy] = useState(false)

  const [followUps, setFollowUps] = useState([])
  const [fuScope, setFuScope] = useState('')
  const [fuLoading, setFuLoading] = useState(false)
  const [fuModal, setFuModal] = useState(null)
  const [fuForm, setFuForm] = useState(emptyFollowUpForm())
  const [fuDelete, setFuDelete] = useState(null)
  const [rescheduleTarget, setRescheduleTarget] = useState(null)
  const [rescheduleDate, setRescheduleDate] = useState('')
  const [rescheduleTime, setRescheduleTime] = useState('')

  const [quotations, setQuotations] = useState([])
  const [qtLoading, setQtLoading] = useState(false)
  const [qtSearch, setQtSearch] = useState('')
  const [qtSearchDebounced, setQtSearchDebounced] = useState('')
  const [qtStatus, setQtStatus] = useState('')
  const [qtPage, setQtPage] = useState(1)
  const [qtPagination, setQtPagination] = useState({ total: 0, pages: 1, limit: 10 })

  useEffect(() => {
    const t = setTimeout(() => {
      setQtSearchDebounced(qtSearch.trim())
      setQtPage(1)
    }, 350)
    return () => clearTimeout(t)
  }, [qtSearch])
  const [qtModal, setQtModal] = useState(null)
  const [qtForm, setQtForm] = useState(null)
  const [qtSaving, setQtSaving] = useState(false)
  const [sendTarget, setSendTarget] = useState(null)
  const [sendChannels, setSendChannels] = useState({ WHATSAPP: true, EMAIL: false, SMS: false })
  const [sendMsgs, setSendMsgs] = useState({
    whatsapp: '',
    emailSubject: '',
    email: '',
    sms: '',
  })
  const [sendBusy, setSendBusy] = useState(false)
  const [companyProfile, setCompanyProfile] = useState(null)
  const [carCategories, setCarCategories] = useState([])

  const [tripForm, setTripForm] = useState({
    locationsSameAsLead: true,
    pickupAddress: '',
    dropAddress: '',
    travelDate: '',
    travelEndDate: '',
    pickupTime: '',
    travelType: '',
    vehicleType: '',
    totalDays: 1,
    specialNotes: '',
  })
  const [tripSaving, setTripSaving] = useState(false)

  const [docFile, setDocFile] = useState(null)
  const [docName, setDocName] = useState('')
  const [docUploading, setDocUploading] = useState(false)

  const [paymentSummary, setPaymentSummary] = useState(null)
  const [payConfig, setPayConfig] = useState({
    paymentMode: 'COMPANY',
    collectionType: 'FULL',
    advancePercent: 50,
    companyPercent: 50,
    driverPercent: 50,
    companyCollectionType: 'FULL',
    driverCollectionType: 'FULL',
    companyAdvancePercent: 50,
    driverAdvancePercent: 50,
  })
  const [payForm, setPayForm] = useState({
    amount: '',
    paidTo: 'COMPANY',
    paymentMethod: 'RAZORPAY',
    transactionReference: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    notes: '',
    proof: null,
  })
  const [payBusy, setPayBusy] = useState(false)
  const [razorpayReady, setRazorpayReady] = useState(false)
  const [qrPayStatus, setQrPayStatus] = useState('')
  const [confirmBookingOpen, setConfirmBookingOpen] = useState(false)
  const [bookingInfo, setBookingInfo] = useState(null)
  const [fleetOptions, setFleetOptions] = useState({ vendors: [], drivers: [], vehicles: [] })
  const [assignForm, setAssignForm] = useState({
    vendor: '',
    driver: '',
    vehicle: '',
    availabilityFilter: 'All',
    changeReason: '',
    driverFare: '',
    driverAdvancePaid: '',
    tollCharges: '',
    parkingCharges: '',
    otherCharges: '',
    otherChargeItems: [],
    notifyEmail: true,
    notifyWhatsApp: true,
    notifySms: true,
  })
  const [assignBusy, setAssignBusy] = useState(false)
  const [fareBusy, setFareBusy] = useState(false)
  const [fareOverConfirm, setFareOverConfirm] = useState(null) // { message, loss } | null
  const fareOverActionRef = useRef(null)
  const [tripBusy, setTripBusy] = useState(false)
  const [invoices, setInvoices] = useState([])
  const [invoiceBusy, setInvoiceBusy] = useState(false)
  const [invoiceEdit, setInvoiceEdit] = useState(null)
  const [invoiceView, setInvoiceView] = useState(null)
  const [invoiceSend, setInvoiceSend] = useState(null)
  const [invSendChannels, setInvSendChannels] = useState({
    EMAIL: true,
    WHATSAPP: false,
    SMS: false,
  })
  const [remainPay, setRemainPay] = useState({
    amount: '',
    paidTo: 'COMPANY',
    paymentMethod: 'RAZORPAY',
    transactionReference: '',
    notes: '',
  })

  const [activity, setActivity] = useState([])
  const [activityLoading, setActivityLoading] = useState(false)

  const canConvert = can('leads.convert') || can('customers.create')
  const canStatus = can('leads.status') || can('leads.edit')
  const canQuotations = can('leads.quotations')
  const canQuotationsSend = can('leads.quotations_send') || canQuotations
  const canQuotationsDelete = can('leads.quotations_delete') || canQuotations
  const canFollowups = can('leads.followups') || can('leads.edit')
  const canConfirmBooking = can('leads.bookings_confirm')
  const canCompleteBooking =
    can('leads.bookings_complete') || can('leads.bookings_confirm') || can('leads.edit')
  // Strict: only employees with Cancel Booking permission (super admin bypasses via can())
  const canCancelBooking = can('leads.bookings_cancel')
  const canPayments = can('leads.payments')
  const becameCustomer = Boolean(lead?.convertedCustomer?.code || lead?.becameCustomer)
  const terminal =
    lead &&
    [
      'LOST',
      'CANCELLED',
      'UNASSIGNED',
      'ASSIGNED',
      'TRIP_STARTED',
      'COMPLETED',
      'CONFIRMED',
    ].includes(lead.status)
  const isBooked = lead && BOOKED_STATUSES.has(lead.status)

  const qtTotals = useMemo(() => {
    if (!qtForm) return null
    return calcQuotationTotals({
      baseFare: qtForm.baseFare === '' ? 0 : qtForm.baseFare,
      gstPercent: qtForm.gstPercent,
      discount: qtForm.discount,
      tollCharges: qtForm.tollCharges,
      parkingCharges: qtForm.parkingCharges,
      otherCharges:
        qtForm.otherChargeItems != null
          ? sumOtherChargeItems(otherChargeItemsPayload(qtForm.otherChargeItems))
          : qtForm.otherCharges,
      additionalCharges: qtForm.additionalCharges,
    })
  }, [qtForm])

  const refreshLead = useCallback(async () => {
    const json = await getLead(code)
    const data = json.data || null
    setLead(data)
    if (data) {
      setAssignForm((f) => ({
        ...f,
        tollCharges: moneyToInput(data.tollCharges),
        parkingCharges: moneyToInput(data.parkingCharges),
        otherCharges: moneyToInput(data.otherCharges),
        otherChargeItems: hydrateOtherChargeItems(
          data.otherChargeItems,
          data.otherCharges
        ),
      }))
    }
    return data
  }, [code])

  const loadFollowUps = useCallback(async () => {
    if (!code) return
    setFuLoading(true)
    try {
      const params = fuScope ? { scope: fuScope } : {}
      const json = await listFollowUps(code, params)
      setFollowUps(Array.isArray(json.data) ? json.data : [])
    } catch (err) {
      addToast(err.message || 'Failed to load follow-ups', 'error')
      setFollowUps([])
    } finally {
      setFuLoading(false)
    }
  }, [code, fuScope, addToast])

  const loadQuotations = useCallback(async () => {
    if (!code) return
    setQtLoading(true)
    try {
      const params = { page: qtPage, limit: 10 }
      if (qtSearchDebounced) params.search = qtSearchDebounced
      if (qtStatus) params.status = qtStatus
      const json = await listQuotations(code, params)
      setQuotations(Array.isArray(json.data) ? json.data : [])
      setQtPagination({
        total: json.pagination?.total ?? 0,
        pages: Math.max(1, json.pagination?.pages ?? 1),
        limit: json.pagination?.limit ?? 10,
      })
    } catch (err) {
      addToast(err.message || 'Failed to load quotations', 'error')
      setQuotations([])
    } finally {
      setQtLoading(false)
    }
  }, [code, addToast, qtPage, qtSearchDebounced, qtStatus])

  const loadPayment = useCallback(async () => {
    if (!code) return
    try {
      const json = await getPaymentSummary(code)
      setPaymentSummary(json.data || null)
    } catch {
      setPaymentSummary(null)
    }
  }, [code])

  const loadActivity = useCallback(async () => {
    if (!code) return
    setActivityLoading(true)
    try {
      const json = await getLeadActivity(code, { limit: 100 })
      setActivity(Array.isArray(json.data) ? json.data : [])
    } catch {
      setActivity([])
    } finally {
      setActivityLoading(false)
    }
  }, [code])

  useEffect(() => {
    if (!code || code === 'undefined' || !String(code).startsWith('led_')) {
      addToast('Invalid lead link', 'error')
      navigate('/leads', { replace: true })
      return
    }
    ;(async () => {
      setLoading(true)
      try {
        const data = await refreshLead()
        if (data?.finalTrip) {
          const ft = data.finalTrip
          setTripForm({
            locationsSameAsLead: Boolean(ft.locationsSameAsLead),
            pickupAddress: ft.pickupAddress || data.pickupLocation || '',
            dropAddress: ft.dropAddress || data.dropLocation || '',
            travelDate: ft.travelDate ? String(ft.travelDate).slice(0, 10) : data.travelDate || '',
            travelEndDate: ft.travelEndDate ? String(ft.travelEndDate).slice(0, 10) : data.travelEndDate || '',
            pickupTime: ft.pickupTime || data.travelTime || '',
            travelType: ft.travelType || data.tripType?.name || '',
            vehicleType: ft.vehicleType || data.vehicleCategory?.name || '',
            totalDays: ft.totalDays || data.totalDays || 1,
            specialNotes: ft.specialNotes || data.remark || '',
          })
        } else if (data) {
          setTripForm((f) => ({
            ...f,
            pickupAddress: data.pickupLocation || '',
            dropAddress: data.dropLocation || '',
            travelDate: data.travelDate || '',
            travelEndDate: data.travelEndDate || '',
            pickupTime: data.travelTime || '',
            travelType: data.tripType?.name || '',
            vehicleType: data.vehicleCategory?.name || '',
            totalDays: data.totalDays || 1,
            specialNotes: data.remark || '',
          }))
        }
        if (data?.paymentConfig) {
          setPayConfig((p) => ({ ...p, ...data.paymentConfig }))
        }
      } catch (err) {
        setLead(null)
        addToast(err.message || 'Failed to load lead', 'error')
      } finally {
        setLoading(false)
      }
    })()
  }, [code, addToast, navigate, refreshLead])

  useEffect(() => {
    listCarCategories({ limit: 100, status: 'ACTIVE' })
      .then((j) => setCarCategories(Array.isArray(j.data) ? j.data : []))
      .catch(() => setCarCategories([]))
    getCompany()
      .then((json) => setCompanyProfile(json.data || null))
      .catch(() => setCompanyProfile(null))
  }, [])

  const openSendModal = (q) => {
    const msgs = buildQuotationMessages({
      companyName: companyProfile?.name || 'TrueWay Taxis',
      companyPhone: companyProfile?.phone || '',
      companyEmail: companyProfile?.email || '',
      customerName: q.customerName || lead?.name || '',
      quotationNo: q.uniqueId || '',
      travelDate: q.travelDate,
      travelEndDate: q.travelEndDate,
      pickupAddress: q.pickupAddress || '',
      dropAddress: q.dropAddress || '',
      vehicleType: q.vehicleType || '',
      travelType: q.travelType || '',
      grandTotal: q.grandTotal,
      pdfLink: q.pdf?.cloudUrl || (q.pdf?.url?.startsWith?.('http') ? q.pdf.url : ''),
    })
    setSendMsgs(msgs)
    setSendChannels(
      defaultSendChannels({
        email: q.customerEmail || lead?.email,
        phone: q.customerPhone || lead?.phone,
      })
    )
    setSendTarget(q)
  }

  useEffect(() => {
    if (tab === 'followups') loadFollowUps()
  }, [tab, fuScope, loadFollowUps])

  useEffect(() => {
    if (tab === 'quotations') loadQuotations()
    if (tab === 'booking') {
      loadPayment()
      loadQuotations()
      getRazorpayStatus(code)
        .then((j) => setRazorpayReady(Boolean(j.data?.configured)))
        .catch(() => setRazorpayReady(false))
      if (lead && BOOKED_STATUSES.has(lead.status)) {
        getLeadBooking(code)
          .then((j) => {
            setBookingInfo(j.data)
            const b = j.data?.booking
            const pending = Number(j.data?.paymentSummary?.totalPending)
            if (Number.isFinite(pending) && pending > 0) {
              setRemainPay((p) => ({ ...p, amount: String(pending) }))
            }
            if (b) {
              setAssignForm((f) => ({
                ...f,
                vendor: b.vendor?.code || b.vendor?.id || (b.driver || b.vehicle ? OTHER_VENDOR : f.vendor),
                driver: b.driver?.code || b.driver?.id || f.driver,
                vehicle: b.vehicle?.code || b.vehicle?.id || f.vehicle,
                driverFare: moneyToInput(b.driverFare),
                driverAdvancePaid: moneyToInput(b.driverAdvancePaid),
                tollCharges: moneyToInput(
                  j.data?.tollCharges ?? lead?.tollCharges ?? f.tollCharges
                ),
                parkingCharges: moneyToInput(
                  j.data?.parkingCharges ?? lead?.parkingCharges ?? f.parkingCharges
                ),
                otherCharges: moneyToInput(
                  j.data?.otherCharges ?? lead?.otherCharges ?? f.otherCharges
                ),
                otherChargeItems: hydrateOtherChargeItems(
                  j.data?.otherChargeItems ?? lead?.otherChargeItems ?? f.otherChargeItems,
                  j.data?.otherCharges ?? lead?.otherCharges ?? f.otherCharges
                ),
              }))
            }
          })
          .catch(() => setBookingInfo(null))
        Promise.all([
          listVendors({ limit: 200, status: 'ACTIVE' }).catch(() => ({ data: [] })),
          listDrivers({ limit: 200, status: 'ACTIVE' }).catch(() => ({ data: [] })),
          listVehicles({ limit: 200, status: 'ACTIVE' }).catch(() => ({ data: [] })),
        ]).then(([v, d, veh]) => {
          setFleetOptions({
            vendors: v.data || v.rows || [],
            drivers: d.data || d.rows || [],
            vehicles: veh.data || veh.rows || [],
          })
        })
        if (lead.status === 'COMPLETED') {
          listInvoices(code)
            .then((j) => setInvoices(Array.isArray(j.data) ? j.data : []))
            .catch(() => setInvoices([]))
        }
      }
    }
    if (tab === 'activity') loadActivity()
  }, [tab, loadQuotations, loadPayment, loadActivity, lead?.status, code])

  const acceptedQuote = useMemo(() => {
    if (!quotations?.length) {
      if (lead?.acceptedQuotation?.grandTotal != null) return lead.acceptedQuotation
      return null
    }
    return (
      quotations.find((q) => q.isActiveAccepted || q.status === 'ACCEPTED') ||
      quotations.find((q) => String(q.id) === String(lead?.acceptedQuotation?.id || lead?.acceptedQuotation)) ||
      null
    )
  }, [quotations, lead])

  const bookingAmount = Number(acceptedQuote?.grandTotal ?? lead?.acceptedQuotation?.grandTotal ?? 0)

  /** Vendor selected → that vendor's drivers/vehicles. Other → unassigned (single) only. Free first. */
  const filteredFleetDrivers = useMemo(() => {
    const rows = fleetOptions.drivers || []
    let list = []
    if (!assignForm.vendor) list = []
    else if (assignForm.vendor === OTHER_VENDOR) {
      list = rows.filter((d) => !d.vendor?.code)
    } else {
      list = rows.filter((d) => d.vendor?.code === assignForm.vendor)
    }
    if (assignForm.availabilityFilter === 'BUSY') {
      list = list.filter((d) => d.availability === 'BUSY')
    } else if (assignForm.availabilityFilter === 'FREE') {
      list = list.filter((d) => d.availability !== 'BUSY')
    }
    return [...list].sort((a, b) => {
      const aBusy = a.availability === 'BUSY' ? 1 : 0
      const bBusy = b.availability === 'BUSY' ? 1 : 0
      return aBusy - bBusy
    })
  }, [fleetOptions.drivers, assignForm.vendor, assignForm.availabilityFilter])

  const filteredFleetVehicles = useMemo(() => {
    const rows = fleetOptions.vehicles || []
    let list = []
    if (!assignForm.vendor) list = []
    else if (assignForm.vendor === OTHER_VENDOR) {
      list = rows.filter((v) => !v.vendor?.code)
    } else {
      list = rows.filter((v) => v.vendor?.code === assignForm.vendor)
    }
    if (assignForm.availabilityFilter === 'BUSY') {
      list = list.filter((v) => v.availability === 'BUSY')
    } else if (assignForm.availabilityFilter === 'FREE') {
      list = list.filter((v) => v.availability !== 'BUSY')
    }
    return [...list].sort((a, b) => {
      const aBusy = a.availability === 'BUSY' ? 1 : 0
      const bBusy = b.availability === 'BUSY' ? 1 : 0
      return aBusy - bBusy
    })
  }, [fleetOptions.vehicles, assignForm.vendor, assignForm.availabilityFilter])

  const splitShares = useMemo(() => {
    if (!(bookingAmount > 0) || payConfig.paymentMode !== 'BOTH') {
      return { companyShare: 0, driverShare: 0, companyNow: 0 }
    }
    const companyShare =
      Math.round(((bookingAmount * (Number(payConfig.companyPercent) || 0)) / 100) * 100) / 100
    const driverShare =
      Math.round(((bookingAmount * (Number(payConfig.driverPercent) || 0)) / 100) * 100) / 100
    const companyNow =
      payConfig.companyCollectionType === 'HALF'
        ? Math.round(((companyShare * (Number(payConfig.companyAdvancePercent) || 50)) / 100) * 100) /
          100
        : companyShare
    return { companyShare, driverShare, companyNow }
  }, [bookingAmount, payConfig])

  const requiredAdvancePreview = useMemo(() => {
    if (!(bookingAmount > 0)) return 0
    // BOTH: only company share is collected now; driver share stays pending
    if (payConfig.paymentMode === 'BOTH') return splitShares.companyNow
    if (payConfig.collectionType === 'HALF') {
      return Math.round(((bookingAmount * (Number(payConfig.advancePercent) || 50)) / 100) * 100) / 100
    }
    return bookingAmount
  }, [bookingAmount, payConfig, splitShares])

  const prefillBookingFromAccepted = useCallback(() => {
    const q = acceptedQuote
    const src = q || lead
    if (!src && !lead) return
    setTripForm({
      locationsSameAsLead: true,
      pickupAddress: q?.pickupAddress || lead?.pickupLocation || '',
      dropAddress: q?.dropAddress || lead?.dropLocation || '',
      travelDate: (q?.travelDate || lead?.travelDate || '').toString().slice(0, 10),
      travelEndDate: (q?.travelEndDate || lead?.travelEndDate || '').toString().slice(0, 10),
      pickupTime: q?.pickupTime || lead?.travelTime || '',
      travelType: q?.travelType || lead?.tripType?.name || '',
      vehicleType: q?.vehicleType || lead?.vehicleCategory?.name || '',
      totalDays: q?.totalDays || lead?.totalDays || 1,
      specialNotes: q?.specialNotes || lead?.remark || '',
    })
    const adv =
      payConfig.collectionType === 'HALF'
        ? Math.round((((Number(q?.grandTotal) || 0) * (Number(payConfig.advancePercent) || 50)) / 100) * 100) /
          100
        : Number(q?.grandTotal) || 0
    setPayForm((p) => ({
      ...p,
      amount: String(adv || ''),
      paidTo: payConfig.paymentMode === 'DRIVER' ? 'DRIVER' : 'COMPANY',
    }))
  }, [acceptedQuote, lead, payConfig])

  // Keep payment amount synced to required advance from accepted quotation
  useEffect(() => {
    if (tab !== 'booking' || (lead && BOOKED_STATUSES.has(lead.status))) return
    if (!(requiredAdvancePreview > 0)) return
    setPayForm((p) => {
      const current = Number(p.amount)
      // BOTH / mode changes: always sync to company-now (or required advance)
      if (payConfig.paymentMode === 'BOTH' || !p.amount || current === 0) {
        return {
          ...p,
          amount: String(requiredAdvancePreview),
          paidTo: payConfig.paymentMode === 'DRIVER' ? 'DRIVER' : 'COMPANY',
        }
      }
      return p
    })
  }, [requiredAdvancePreview, tab, lead?.status, payConfig.paymentMode])

  const handleConvert = async () => {
    setConverting(true)
    try {
      const json = await convertLead(lead.code, { customerType })
      addToast(
        json?.upgraded
          ? json.message || 'Customer type updated'
          : json?.alreadyLinked
            ? json.message || 'Already linked to customer'
            : 'Lead converted to customer',
        json?.alreadyLinked && !json?.upgraded ? 'warning' : 'success'
      )
      setConvertOpen(false)
      await refreshLead()
    } catch (err) {
      if (err?.data?.data?.code) {
        addToast(err.message || 'Already converted', 'warning')
        setConvertOpen(false)
        await refreshLead()
        return
      }
      addToast(err.message || 'Convert failed', 'error')
    } finally {
      setConverting(false)
    }
  }

  const applyStatus = async (nextStatus) => {
    if (nextStatus === 'CANCELLED' && !canCancelBooking) {
      addToast('You do not have permission to cancel bookings', 'error')
      return
    }
    if (nextStatus === 'LOST' && !canStatus) {
      addToast('You do not have permission to change status', 'error')
      return
    }
    if (nextStatus === 'LOST' || nextStatus === 'CANCELLED') {
      setStatusModal(nextStatus)
      return
    }
    setStatusBusy(true)
    try {
      await changeLeadStatus(lead.code, { status: nextStatus })
      addToast('Status updated', 'success')
      await refreshLead()
      loadActivity()
    } catch (err) {
      addToast(err.message || 'Status update failed', 'error')
    } finally {
      setStatusBusy(false)
    }
  }

  const confirmTerminalStatus = async () => {
    if (!statusModal) return
    if (!statusReason.trim()) {
      addToast('Reason is required', 'error')
      return
    }
    setStatusBusy(true)
    try {
      await changeLeadStatus(lead.code, {
        status: statusModal,
        reason: statusReason.trim(),
        notes: statusNotes.trim(),
      })
      addToast('Status updated', 'success')
      setStatusModal(null)
      setStatusReason('')
      setStatusNotes('')
      await refreshLead()
      loadActivity()
    } catch (err) {
      addToast(err.message || 'Status update failed', 'error')
    } finally {
      setStatusBusy(false)
    }
  }

  const saveFollowUp = async () => {
    try {
      const payload = { ...fuForm }
      if (fuModal?.id) {
        await updateFollowUp(code, fuModal.id, payload)
        addToast('Follow-up updated', 'success')
      } else {
        await createFollowUp(code, payload)
        addToast('Follow-up added', 'success')
      }
      setFuModal(null)
      await refreshLead()
      loadFollowUps()
      loadActivity()
    } catch (err) {
      addToast(err.message || 'Save failed', 'error')
    }
  }

  const saveQuotation = async () => {
    if (!qtForm || qtForm.baseFare === '' || Number(qtForm.baseFare) < 0) {
      addToast('Base fare is required', 'error')
      return
    }
    setQtSaving(true)
    try {
      const body = {
        ...qtForm,
        travelEndDate: qtForm.travelEndDate || null,
        totalDays: calcTotalDays(qtForm.travelDate, qtForm.travelEndDate, qtForm.totalDays || 1),
        baseFare: Number(qtForm.baseFare),
        gstPercent:
          qtForm.gstPercent === '' || qtForm.gstPercent == null
            ? 0
            : Number(qtForm.gstPercent) || 0,
        discount: Number(qtForm.discount) || 0,
        tollCharges: Number(qtForm.tollCharges) || 0,
        parkingCharges: Number(qtForm.parkingCharges) || 0,
        otherCharges: sumOtherChargeItems(otherChargeItemsPayload(qtForm.otherChargeItems)),
        otherChargeItems: otherChargeItemsPayload(qtForm.otherChargeItems),
        additionalCharges:
          (Number(qtForm.tollCharges) || 0) +
          (Number(qtForm.parkingCharges) || 0) +
          sumOtherChargeItems(otherChargeItemsPayload(qtForm.otherChargeItems)),
        vehicleCategory: qtForm.vehicleCategory || undefined,
      }
      if (qtModal?.id) {
        await updateQuotationDraft(code, qtModal.id, body)
        addToast('Quotation updated', 'success')
      } else {
        await createQuotation(code, body)
        addToast('Quotation draft created', 'success')
      }
      setQtModal(null)
      setQtForm(null)
      loadQuotations()
      loadActivity()
    } catch (err) {
      addToast(err.message || 'Quotation save failed', 'error')
    } finally {
      setQtSaving(false)
    }
  }

  const renderQuickActions = () => {
    if (!lead) return null
    const st = lead.status
    if (st === 'NEW') {
      return (
        <div className="flex flex-wrap gap-2">
          {canFollowups ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setTab('followups')
                setFuForm(emptyFollowUpForm())
                setFuModal({})
              }}
            >
              <PhoneCall size={13} /> Start Follow-up
            </button>
          ) : null}
          {canQuotations ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setTab('quotations')
                setQtForm(quotationFormFromLead(lead))
                setQtModal({})
              }}
            >
              Create Quotation
            </button>
          ) : null}
        </div>
      )
    }
    if (st === 'FOLLOW_UP') {
      return (
        <div className="flex flex-wrap gap-2">
          {canFollowups ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setTab('followups')
                setFuForm(emptyFollowUpForm())
                setFuModal({})
              }}
            >
              <PhoneCall size={13} /> Add Follow-up
            </button>
          ) : null}
          {canQuotations ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setTab('quotations')
                setQtForm(quotationFormFromLead(lead))
                setQtModal({})
              }}
            >
              Create Quotation
            </button>
          ) : null}
        </div>
      )
    }
    if (st === 'QUOTATION_SENT' || st === 'QUOTATION_ACCEPTED') {
      return (
        <div className="flex flex-wrap gap-2">
          {(canQuotations || can('leads.view')) ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('quotations')}>
              Quotations
            </button>
          ) : null}
          {canConfirmBooking ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={async () => {
                try {
                  if (!lead.customerApproved) {
                    await approveCustomer(code)
                    await refreshLead()
                  }
                  prefillBookingFromAccepted()
                  setTab('booking')
                } catch (err) {
                  addToast(err.message || 'Open booking failed', 'error')
                }
              }}
            >
              Confirm Booking
            </button>
          ) : null}
        </div>
      )
    }
    if (BOOKED_STATUSES.has(st)) {
      const canOpenBooking =
        canConfirmBooking ||
        canCompleteBooking ||
        canPayments ||
        can('leads.edit') ||
        can('invoices.view') ||
        can('invoices.create')
      if (!canOpenBooking) return null
      const label =
        st === 'COMPLETED'
          ? 'Invoice / booking'
          : st === 'ASSIGNED' || st === 'TRIP_STARTED'
            ? 'Complete trip / payment'
            : 'Assign vendor / driver / vehicle'
      return (
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('booking')}>
          {label}
        </button>
      )
    }
    if (st === 'LOST' || st === 'CANCELLED') {
      return (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTab('activity')}>
          View History
        </button>
      )
    }
    return null
  }

  if (loading) {
    return <div className="card p-10 text-center text-[13px] text-text-secondary">Loading…</div>
  }

  if (!lead) {
    return (
      <div className="card p-8 text-center">
        <p className="text-text-secondary mb-4">Lead not found.</p>
        <button type="button" className="btn btn-secondary" onClick={() => navigate('/leads')}>
          Back to list
        </button>
      </div>
    )
  }

  const manualStatusOptions = LEAD_STATUSES.filter((s) => {
    if (!MANUAL_STATUSES.has(s.value) || s.value === lead.status) return false
    if (s.value === 'CANCELLED') return canCancelBooking
    if (s.value === 'LOST') return canStatus
    return canStatus
  })

  return (
    <div>
      <PageHeader
        title={lead.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {lead.uniqueId ? (
              <span className="font-semibold tracking-wide text-primary text-[12px]">{lead.uniqueId}</span>
            ) : null}
            <span>{lead.phone}</span>
            <StatusBadge status={lead.status} />
            {becameCustomer ? (
              <CustomerTypeBadge
                type={lead.convertedCustomer?.customerType || 'UNVERIFIED'}
                prefix="Customer · "
                to={
                  lead.convertedCustomer?.code
                    ? `/customers/${lead.convertedCustomer.code}`
                    : undefined
                }
              />
            ) : null}
            {lead.customerApproved ? (
              <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/15">
                Customer Approved
              </span>
            ) : null}
            <span className="text-text-secondary text-[12px]">
              {SOURCE_LABEL[lead.leadSource] || lead.leadSource}
            </span>
          </span>
        }
        actions={
          <div className="flex gap-2 flex-wrap">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/leads')}>
              <ArrowLeft size={14} /> Back
            </button>
            {can('leads.edit') && (
              <Link to={`/leads/${lead.code}/edit`} className="btn btn-primary">
                <Pencil size={14} /> Edit
              </Link>
            )}
            {can('leads.create') && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() =>
                  navigate(`/leads/new?repeatFrom=${encodeURIComponent(lead.code)}`)
                }
              >
                <RotateCcw size={14} /> Repeat trip
              </button>
            )}
            {canConvert &&
              String(lead.convertedCustomer?.customerType || '').toUpperCase() !== 'B2B' &&
              String(lead.convertedCustomer?.customerType || '').toUpperCase() !== 'VERIFIED' && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setCustomerType('UNVERIFIED')
                  setConvertOpen(true)
                }}
              >
                <UserPlus size={14} /> Make customer
              </button>
            )}
            {becameCustomer && lead.convertedCustomer?.code && (
              <Link to={`/customers/${lead.convertedCustomer.code}`} className="btn btn-secondary">
                View Customer
                {lead.convertedCustomer?.customerType
                  ? ` (${customerTypeLabel(lead.convertedCustomer.customerType)})`
                  : ''}
              </Link>
            )}
            {can('leads.delete') && (
              <button type="button" className="btn btn-secondary text-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} /> Delete
              </button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-1 border-b border-border mb-4">
        {TABS.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id)
                setSearchParams(t.id === 'overview' ? {} : { tab: t.id }, { replace: true })
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium rounded-t-md border-b-2 -mb-px ${
                tab === t.id
                  ? 'border-primary text-primary bg-primary-light/30'
                  : 'border-transparent text-text-secondary hover:text-text'
              }`}
            >
              <Icon size={14} className="shrink-0" />
              {t.label}
            </button>
          )
        })}
      </div>

      {tab === 'overview' && (
        <div className="space-y-4 max-w-5xl">
          <div className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-[14px] font-semibold">Overview</h3>
                <p className="text-[12px] text-text-secondary mt-0.5">Status and quick actions for this lead.</p>
              </div>
              {renderQuickActions()}
            </div>
            {(canStatus || canCancelBooking) &&
              !['LOST', 'CANCELLED', 'COMPLETED'].includes(lead.status) &&
              (manualStatusOptions.length > 0 || canCancelBooking) && (
              <div className="flex flex-wrap items-end gap-3 mb-4 pb-4 border-b border-border">
                {manualStatusOptions.length > 0 ? (
                  <FormField label="Change status" className="min-w-[180px]">
                    <select
                      className="form-input"
                      defaultValue=""
                      disabled={statusBusy}
                      onChange={(e) => {
                        const v = e.target.value
                        e.target.value = ''
                        if (v) applyStatus(v)
                      }}
                    >
                      <option value="">Select…</option>
                      {manualStatusOptions.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </FormField>
                ) : null}
                {canCancelBooking && lead.status !== 'CANCELLED' ? (
                  <button
                    type="button"
                    className="btn btn-secondary text-danger btn-sm"
                    disabled={statusBusy}
                    onClick={() => applyStatus('CANCELLED')}
                  >
                    Cancel booking
                  </button>
                ) : null}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Tile label="Lead ID" value={lead.uniqueId || '—'} />
              <Tile label="Name" value={lead.name} />
              <Tile label="Phone" value={lead.phone} />
              <Tile label="Alternate phone" value={lead.alternatePhone || '—'} />
              <Tile label="Email" value={lead.email || '—'} />
              <Tile label="Lead source" value={SOURCE_LABEL[lead.leadSource] || lead.leadSource} />
              <Tile label="Assigned" value={lead.assignedTo?.name || '—'} />
              <Tile
                label="Customer"
                value={
                  becameCustomer
                    ? `${customerTypeLabel(lead.convertedCustomer?.customerType || 'UNVERIFIED')}${
                        lead.convertedCustomer?.uniqueId
                          ? ` · ${lead.convertedCustomer.uniqueId}`
                          : ''
                      }`
                    : 'Not converted'
                }
              />
              {lead.booking?.uniqueId ? (
                <Tile label="Booking ID" value={lead.booking.uniqueId} />
              ) : null}
            </div>
          </div>

          {lead.status === 'CANCELLED' ? (
            <div className="card p-5 border-danger/25 bg-danger-bg/30">
              <h3 className="text-[14px] font-semibold mb-3 text-danger">Booking cancelled</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Tile label="Reason" value={lead.cancelReason || '—'} />
                <Tile
                  label="Cancelled at"
                  value={lead.cancelledAt ? formatDateTime(lead.cancelledAt) : '—'}
                />
                <Tile
                  label="Cancelled by"
                  value={
                    lead.cancelledBySnapshot?.name ||
                    lead.cancelledBy?.name ||
                    '—'
                  }
                />
                <Tile
                  label="Designation"
                  value={
                    lead.cancelledBySnapshot?.designation ||
                    lead.cancelledBy?.designation ||
                    '—'
                  }
                />
                {(lead.cancelledBySnapshot?.department ||
                  lead.cancelledBy?.department) && (
                  <Tile
                    label="Department"
                    value={
                      lead.cancelledBySnapshot?.department ||
                      lead.cancelledBy?.department
                    }
                  />
                )}
                {lead.cancelNotes ? (
                  <Tile label="Notes" value={lead.cancelNotes} />
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="card p-5">
            <h3 className="text-[14px] font-semibold mb-3">Trip enquiry</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Tile label="Trip type" value={lead.tripType?.name} />
              <Tile
                label="Travel date"
                value={formatTravelRange(lead.travelDate, lead.travelEndDate)}
              />
              <Tile label="Travel time" value={lead.travelTime} />
              <Tile label="Pickup" value={lead.pickupLocation} />
              <Tile label="Drop" value={lead.dropLocation} />
              <Tile
                label="Zone"
                value={
                  lead.zone?.name ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: lead.zone.color || '#2563EB' }}
                      />
                      {lead.zone.name}
                    </span>
                  ) : (
                    '—'
                  )
                }
              />
              <Tile label="Vehicle" value={lead.vehicleCategory?.name || '—'} />
              <Tile
                label="Trip price"
                value={
                  lead.tripPrice != null && lead.tripPrice !== ''
                    ? formatCurrency(lead.tripPrice)
                    : '—'
                }
              />
              <Tile
                label="GST %"
                value={
                  lead.gstPercent != null && lead.gstPercent !== ''
                    ? `${lead.gstPercent}%`
                    : '—'
                }
              />
              <Tile
                label="Toll"
                value={
                  lead.tollCharges != null && lead.tollCharges !== ''
                    ? formatCurrency(lead.tollCharges)
                    : '—'
                }
              />
              <Tile
                label="Parking"
                value={
                  lead.parkingCharges != null && lead.parkingCharges !== ''
                    ? formatCurrency(lead.parkingCharges)
                    : '—'
                }
              />
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
                  Other charges
                </p>
                <div className="mt-0.5 text-[13px] font-medium text-text">
                  {Array.isArray(lead.otherChargeItems) && lead.otherChargeItems.length ? (
                    <OtherChargesList
                      items={lead.otherChargeItems}
                      fallbackAmount={lead.otherCharges}
                    />
                  ) : lead.otherCharges != null && lead.otherCharges !== '' ? (
                    formatCurrency(lead.otherCharges)
                  ) : (
                    '—'
                  )}
                </div>
              </div>
            </div>
          </div>

          {lead.remark ? (
            <div className="card p-5">
              <h3 className="text-[14px] font-semibold mb-2">Remark / requirement</h3>
              <p className="text-[13px] text-text whitespace-pre-wrap">{lead.remark}</p>
            </div>
          ) : null}

          {isBooked && (bookingInfo?.booking || lead.booking) ? (
            <div className="card p-5 border-success/30 bg-success-bg/20">
              <h3 className="text-[14px] font-semibold mb-3 flex items-center gap-2">
                <CheckCircle2 size={16} className="text-success" /> Booking confirmed
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[13px]">
                <Tile
                  label="Booking number"
                  value={bookingInfo?.booking?.uniqueId || lead.booking?.uniqueId}
                />
                <Tile
                  label="Complete fare"
                  value={formatCurrency(
                    completeFareFromRow({
                      ...lead,
                      booking: bookingInfo?.booking || lead.booking,
                    }) ??
                      bookingInfo?.booking?.totalAmount ??
                      lead.booking?.totalAmount
                  )}
                />
                <Tile
                  label="Payment"
                  children={
                    <StatusBadge
                      status={
                        bookingInfo?.booking?.paymentStatus || lead.booking?.paymentStatus || 'UNPAID'
                      }
                    />
                  }
                />
                <Tile label="Lead status" children={<StatusBadge status={lead.status} />} />
              </div>
            </div>
          ) : null}
        </div>
      )}

      {tab === 'followups' && (
        <div className="space-y-4 max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterDropdownLocal value={fuScope} onChange={setFuScope} options={FU_SCOPES} />
            {!terminal && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setFuForm(emptyFollowUpForm())
                  setFuModal({})
                }}
              >
                <PhoneCall size={14} /> Add Follow-up
              </button>
            )}
          </div>
          {fuLoading ? (
            <div className="card p-8 text-center text-text-secondary text-[13px]">Loading follow-ups…</div>
          ) : followUps.length === 0 ? (
            <EmptyState title="No follow-ups" description="Schedule a call or reminder for this lead." />
          ) : (
            <ul className="space-y-3">
              {followUps.map((fu) => (
                <li key={fu.id} className="card p-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <CalendarClock size={14} className="text-primary" />
                        <span className="font-medium text-[13px]">
                          {formatDate(fu.followUpDate)} {fu.followUpTime || ''}
                        </span>
                        <StatusBadge status={fu.status} />
                        <span className="text-[11px] text-text-secondary">{fu.followUpType}</span>
                      </div>
                      {fu.purpose ? <p className="text-[13px] mt-2">{fu.purpose}</p> : null}
                      {fu.discussionNotes ? (
                        <p className="text-[12px] text-text-secondary mt-1 whitespace-pre-wrap">{fu.discussionNotes}</p>
                      ) : null}
                    </div>
                    {!terminal && fu.status !== 'COMPLETED' && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setFuModal(fu)
                            setFuForm({
                              followUpDate: formatFollowUpDate(fu.followUpDate),
                              followUpTime: fu.followUpTime || '',
                              followUpType: fu.followUpType,
                              purpose: fu.purpose || '',
                              discussionNotes: fu.discussionNotes || '',
                              customerResponse: fu.customerResponse || '',
                            })
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            try {
                              await completeFollowUp(code, fu.id, {})
                              addToast('Completed', 'success')
                              loadFollowUps()
                              loadActivity()
                            } catch (err) {
                              addToast(err.message, 'error')
                            }
                          }}
                        >
                          Complete
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setRescheduleTarget(fu)
                            setRescheduleDate('')
                            setRescheduleTime(fu.followUpTime || '')
                          }}
                        >
                          Reschedule
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm text-danger"
                          onClick={() => setFuDelete(fu)}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'quotations' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
            <div className="flex flex-wrap gap-2 flex-1">
              <input
                className="form-input !py-1.5 text-[12px] max-w-xs"
                value={qtSearch}
                onChange={(e) => setQtSearch(e.target.value)}
                placeholder="Search quotation ID / route…"
              />
              <select
                className="form-input !py-1.5 text-[12px] w-auto"
                value={qtStatus}
                onChange={(e) => {
                  setQtStatus(e.target.value)
                  setQtPage(1)
                }}
              >
                <option value="">All statuses</option>
                {['DRAFT', 'SENT', 'VIEWED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED'].map(
                  (s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ')}
                    </option>
                  )
                )}
              </select>
            </div>
            {!terminal &&
              canQuotations &&
              ['NEW', 'FOLLOW_UP', 'QUOTATION_SENT', 'QUOTATION_ACCEPTED'].includes(lead.status) && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setQtForm(quotationFormFromLead(lead))
                  setQtModal({})
                }}
              >
                <Plus size={14} /> New quotation
              </button>
            )}
          </div>
          {qtLoading ? (
            <div className="card p-8 text-center text-text-secondary">Loading quotations…</div>
          ) : quotations.length === 0 ? (
            <EmptyState title="No quotations" description="Create a draft from lead trip details." />
          ) : (
            <>
            <div className="card overflow-x-auto">
              <table className="w-full text-left min-w-[720px]">
                <thead>
                  <tr className="border-b border-border bg-surface-muted text-[11px] uppercase text-text-secondary">
                    <th className="px-4 py-3">ID / Rev</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Grand total</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {quotations.map((q) => (
                    <tr key={q.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 text-[13px] font-medium">
                        {q.uniqueId}
                        <span className="text-text-secondary text-[11px] ml-1">rev {q.revisionNumber}</span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={q.status} />
                      </td>
                      <td className="px-4 py-3 font-medium">{formatCurrency(q.grandTotal)}</td>
                      <td className="px-4 py-3 text-[12px] text-text-secondary">
                        {formatDate(q.quotationDate || q.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {q.status === 'DRAFT' && canQuotations && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => {
                                  setQtModal(q)
                                  setQtForm({
                                    ...quotationFormFromLead(lead),
                                    customerName: q.customerName,
                                    customerPhone: q.customerPhone,
                                    customerEmail: q.customerEmail || '',
                                    travelDate: q.travelDate || '',
                                    travelEndDate: q.travelEndDate || '',
                                    pickupTime: q.pickupTime || '',
                                    pickupAddress: q.pickupAddress,
                                    dropAddress: q.dropAddress,
                                    travelType: q.travelType || '',
                                    vehicleCategory: q.vehicleCategory?.id || q.vehicleCategory || '',
                                    vehicleType: q.vehicleType || '',
                                    totalDays: q.totalDays || 1,
                                    specialNotes: q.specialNotes || '',
                                    validityNotes: q.validityNotes || '',
                                    validUntil: q.validUntil || '',
                                    baseFare: q.baseFare,
                                    gstPercent: q.gstPercent ?? '',
                                    discount: q.discount ?? 0,
                                    tollCharges: q.tollCharges ?? 0,
                                    parkingCharges: q.parkingCharges ?? 0,
                                    otherCharges: q.otherCharges ?? 0,
                                    otherChargeItems: hydrateOtherChargeItems(
                                      q.otherChargeItems,
                                      q.otherCharges
                                    ),
                                    additionalCharges: q.additionalCharges ?? 0,
                                  })
                                }}
                              >
                                Edit
                              </button>
                          )}
                          {q.status === 'DRAFT' && canQuotationsDelete && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm text-danger"
                                onClick={async () => {
                                  try {
                                    await deleteQuotationDraft(code, q.id)
                                    addToast('Draft deleted', 'success')
                                    loadQuotations()
                                  } catch (err) {
                                    addToast(err.message, 'error')
                                  }
                                }}
                              >
                                Delete
                              </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={async () => {
                              try {
                                addToast('Preparing PDF…', 'info')
                                await generateQuotationPdf(code, q.id)
                                await downloadQuotationPdf(
                                  code,
                                  q.id,
                                  `${q.uniqueId || 'quotation'}.pdf`
                                )
                                addToast('PDF downloaded', 'success')
                              } catch (err) {
                                addToast(err.message || 'PDF failed', 'error')
                              }
                            }}
                          >
                            PDF
                          </button>
                          {canQuotations ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={async () => {
                                try {
                                  await duplicateQuotation(code, q.id)
                                  addToast('Revision created', 'success')
                                  loadQuotations()
                                } catch (err) {
                                  addToast(err.message, 'error')
                                }
                              }}
                            >
                              Duplicate
                            </button>
                          ) : null}
                          {['DRAFT', 'SENT', 'VIEWED'].includes(q.status) && canQuotationsSend && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => openSendModal(q)}
                            >
                              <Send size={12} /> Send
                            </button>
                          )}
                          {['SENT', 'VIEWED', 'DRAFT'].includes(q.status) && canConfirmBooking && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={async () => {
                                try {
                                  await acceptQuotation(code, q.id)
                                  addToast('Quotation accepted — confirm booking', 'success')
                                  const data = await refreshLead()
                                  const qJson = await listQuotations(code)
                                  const list = Array.isArray(qJson.data) ? qJson.data : []
                                  setQuotations(list)
                                  const acc =
                                    list.find((x) => x.isActiveAccepted || x.status === 'ACCEPTED') || q
                                  setTripForm({
                                    locationsSameAsLead: true,
                                    pickupAddress: acc.pickupAddress || data?.pickupLocation || '',
                                    dropAddress: acc.dropAddress || data?.dropLocation || '',
                                    travelDate: String(acc.travelDate || data?.travelDate || '').slice(0, 10),
                                    travelEndDate: String(acc.travelEndDate || data?.travelEndDate || '').slice(
                                      0,
                                      10
                                    ),
                                    pickupTime: acc.pickupTime || data?.travelTime || '',
                                    travelType: acc.travelType || data?.tripType?.name || '',
                                    vehicleType: acc.vehicleType || data?.vehicleCategory?.name || '',
                                    totalDays: acc.totalDays || data?.totalDays || 1,
                                    specialNotes: acc.specialNotes || data?.remark || '',
                                  })
                                  const total = Number(acc.grandTotal) || 0
                                  setPayForm((p) => ({
                                    ...p,
                                    amount: String(total),
                                    paidTo: 'COMPANY',
                                  }))
                                  setTab('booking')
                                } catch (err) {
                                  addToast(err.message, 'error')
                                }
                              }}
                            >
                              Accept & Confirm
                            </button>
                          )}
                          {q.status !== 'REJECTED' && q.status !== 'ACCEPTED' && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={async () => {
                                const reason = window.prompt('Rejection reason (optional)') || ''
                                try {
                                  await rejectQuotation(code, q.id, { reason })
                                  addToast('Quotation rejected', 'success')
                                  loadQuotations()
                                  await refreshLead()
                                } catch (err) {
                                  addToast(err.message, 'error')
                                }
                              }}
                            >
                              Reject
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-[12px] text-text-secondary">
                Showing {(qtPage - 1) * (qtPagination.limit || 10) + 1} to{' '}
                {Math.min(qtPage * (qtPagination.limit || 10), qtPagination.total)} of{' '}
                {qtPagination.total}
              </p>
              <Pagination page={qtPage} pages={qtPagination.pages} onChange={setQtPage} />
            </div>
            </>
          )}
        </div>
      )}

      {tab === 'booking' && (
        <div className={`${isBooked ? 'space-y-2 max-w-6xl' : 'space-y-3 max-w-6xl'}`}>
          {isBooked ? (
            <>
              {/* Compact post-confirm dashboard — less scroll */}
              <div className="card p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <h3 className="text-[13px] font-semibold">Booking</h3>
                    {bookingInfo?.booking?.uniqueId ? (
                      <span className="text-[12px] font-semibold text-primary tracking-wide">
                        {bookingInfo.booking.uniqueId}
                      </span>
                    ) : null}
                    <StatusBadge status={lead.status} />
                    {bookingInfo?.booking?.paymentStatus ? (
                      <StatusBadge status={bookingInfo.booking.paymentStatus} />
                    ) : null}
                  </div>
                  <span className="text-[11px] text-text-secondary">
                    {bookingInfo?.booking?.paymentMode || ''}
                  </span>
                </div>

                {bookingInfo?.booking ? (
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {[
                      ['Total', formatCurrency(bookingInfo.booking.totalAmount)],
                      ['Received', formatCurrency(bookingInfo.booking.totalReceived)],
                      [
                        'Pending',
                        formatCurrency(
                          (bookingInfo.booking.totalAmount || 0) -
                            (bookingInfo.booking.totalReceived || 0)
                        ),
                      ],
                      [
                        'Vendor',
                        bookingInfo.booking.vendor?.name ||
                          (bookingInfo.booking.assignmentStatus === 'ASSIGNED' ? 'Other' : '—'),
                      ],
                      [
                        'Driver',
                        bookingInfo.booking.driver?.name
                          ? `${bookingInfo.booking.driver.name}${
                              bookingInfo.booking.driver.phone
                                ? ` · ${bookingInfo.booking.driver.phone}`
                                : ''
                            }`
                          : '—',
                      ],
                      ['Vehicle', bookingInfo.booking.vehicle?.vehicleNumber || '—'],
                      [
                        'Driver fare',
                        bookingInfo.booking.driverFare != null ||
                        Number(lead?.tollCharges) > 0 ||
                        Number(lead?.parkingCharges) > 0 ||
                        Number(lead?.otherCharges) > 0
                          ? formatCurrency(
                              (Number(bookingInfo.booking.driverFare) || 0) +
                                (Number(lead?.tollCharges) || 0) +
                                (Number(lead?.parkingCharges) || 0) +
                                (Number(lead?.otherCharges) || 0)
                            )
                          : '—',
                      ],
                      [
                        'Advanced',
                        bookingInfo.booking.driverAdvancePaid != null
                          ? formatCurrency(bookingInfo.booking.driverAdvancePaid)
                          : '—',
                      ],
                      [
                        'Drv pending',
                        bookingInfo.booking.driverPending != null
                          ? formatCurrency(bookingInfo.booking.driverPending)
                          : '—',
                      ],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded-md bg-surface-muted px-2 py-1.5 min-w-0"
                      >
                        <p className="text-[10px] uppercase tracking-wide text-text-secondary">
                          {label}
                        </p>
                        <p className="text-[12px] font-medium truncate" title={String(value)}>
                          {value}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-text-secondary">Loading…</p>
                )}

                {Array.isArray(bookingInfo?.payments) && bookingInfo.payments.length > 0 ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-text-secondary border-t border-border pt-1.5">
                    {bookingInfo.payments.map((p) => (
                      <span key={p._id || p.id || p.transactionReference}>
                        <span className="font-medium text-text">{formatCurrency(p.amount)}</span>{' '}
                        {p.paymentMethod}
                        {p.transactionReference ? ` · ${p.transactionReference.slice(0, 12)}` : ''}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>

              {['UNASSIGNED', 'ASSIGNED', 'CONFIRMED', 'TRIP_STARTED'].includes(lead.status) ? (
                <div className="card p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold flex items-center gap-1.5">
                      <UserPlus size={14} className="text-primary" />{' '}
                      {bookingInfo?.booking?.driver ? 'Change fleet' : 'Assign fleet'}
                    </h3>
                    <span className="text-[10px] text-text-secondary">
                      {bookingInfo?.booking?.driver
                        ? 'Already assigned — reason required to change · notify auto'
                        : 'Assign vendor / driver / vehicle · Email / WA / SMS auto'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <FormField
                      label="Vendor"
                      required
                      className="!mb-0"
                      helper="Other = single drivers / vehicles not under any vendor"
                    >
                      <select
                        className="form-input !py-1.5 text-[12px]"
                        value={assignForm.vendor}
                        onChange={(e) =>
                          setAssignForm((f) => ({
                            ...f,
                            vendor: e.target.value,
                            driver: '',
                            vehicle: '',
                          }))
                        }
                      >
                        <option value="">Select vendor</option>
                        <option value={OTHER_VENDOR}>Other</option>
                        {fleetOptions.vendors.map((v) => (
                          <option key={v.code || v.id} value={v.code || v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField label="Availability" className="!mb-0">
                      <select
                        className="form-input !py-1.5 text-[12px]"
                        value={assignForm.availabilityFilter}
                        onChange={(e) =>
                          setAssignForm((f) => ({
                            ...f,
                            availabilityFilter: e.target.value,
                            driver: '',
                            vehicle: '',
                          }))
                        }
                      >
                        <option value="All">All</option>
                        <option value="FREE">Free only</option>
                        <option value="BUSY">Busy only</option>
                      </select>
                    </FormField>
                    <FormField
                      label="Driver"
                      required
                      className="!mb-0"
                      helper={
                        !assignForm.vendor
                          ? 'Choose a vendor first'
                          : assignForm.vendor === OTHER_VENDOR
                            ? 'Single / unassigned drivers'
                            : 'Drivers under the selected vendor'
                      }
                    >
                      <select
                        className="form-input !py-1.5 text-[12px]"
                        value={assignForm.driver}
                        onChange={(e) => setAssignForm((f) => ({ ...f, driver: e.target.value }))}
                        disabled={!assignForm.vendor}
                      >
                        <option value="">Select driver</option>
                        {filteredFleetDrivers.map((d) => (
                          <option key={d.code || d.id} value={d.code || d.id}>
                            {d.name}
                            {d.phone ? ` · ${d.phone}` : ''}
                            {d.availability === 'BUSY' ? ' · Busy' : ''}
                          </option>
                        ))}
                      </select>
                      {assignForm.vendor && !filteredFleetDrivers.length ? (
                        <p className="text-[10px] text-text-secondary mt-1">
                          {assignForm.vendor === OTHER_VENDOR
                            ? 'No single drivers under Other'
                            : 'No drivers under this vendor'}
                        </p>
                      ) : null}
                    </FormField>
                    <FormField
                      label="Vehicle"
                      required
                      className="!mb-0"
                      helper={
                        !assignForm.vendor
                          ? 'Choose a vendor first'
                          : assignForm.vendor === OTHER_VENDOR
                            ? 'Unassigned vehicles'
                            : 'Vehicles under the selected vendor'
                      }
                    >
                      <select
                        className="form-input !py-1.5 text-[12px]"
                        value={assignForm.vehicle}
                        onChange={(e) => setAssignForm((f) => ({ ...f, vehicle: e.target.value }))}
                        disabled={!assignForm.vendor}
                      >
                        <option value="">Select vehicle</option>
                        {filteredFleetVehicles.map((veh) => (
                          <option key={veh.code || veh.id} value={veh.code || veh.id}>
                            {veh.vehicleNumber}
                            {veh.availability === 'BUSY' ? ' · Busy' : ''}
                          </option>
                        ))}
                      </select>
                      {assignForm.vendor && !filteredFleetVehicles.length ? (
                        <p className="text-[10px] text-text-secondary mt-1">
                          {assignForm.vendor === OTHER_VENDOR
                            ? 'No unassigned vehicles under Other'
                            : 'No vehicles under this vendor'}
                        </p>
                      ) : null}
                    </FormField>
                  </div>
                  {bookingInfo?.booking?.driver ? (
                    <FormField
                      label="Reason for change"
                      required
                      className="!mb-0"
                      helper="Mandatory when changing fleet after assignment"
                    >
                      <input
                        className="form-input !py-1.5 text-[12px]"
                        value={assignForm.changeReason}
                        onChange={(e) =>
                          setAssignForm((f) => ({ ...f, changeReason: e.target.value }))
                        }
                        placeholder="e.g. Driver unavailable / vehicle breakdown"
                      />
                    </FormField>
                  ) : null}
                  <DriverFareFields
                    compact
                    tripPrice={lead?.acceptedQuotation?.baseFare ?? lead?.tripPrice}
                    gstPercent={lead?.acceptedQuotation?.gstPercent ?? lead?.gstPercent}
                    discount={lead?.acceptedQuotation?.discount ?? 0}
                    totalFare={
                      resolveBookingTotalFare(bookingInfo?.booking) ??
                      resolveBookingTotalFare(lead)
                    }
                    driverFare={assignForm.driverFare}
                    driverAdvancePaid={assignForm.driverAdvancePaid}
                    tollCharges={assignForm.tollCharges}
                    parkingCharges={assignForm.parkingCharges}
                    otherCharges={assignForm.otherCharges}
                    otherChargeItems={assignForm.otherChargeItems}
                    disabled={assignBusy || fareBusy}
                    onChange={(patch) => setAssignForm((f) => ({ ...f, ...patch }))}
                  />
                  {bookingInfo?.booking ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={fareBusy || assignBusy}
                        onClick={() => {
                          const totalFare =
                            resolveBookingTotalFare(bookingInfo?.booking) ??
                            resolveBookingTotalFare(lead)
                          const run = async () => {
                            setFareBusy(true)
                            try {
                              const json = await updateFleetDriverFare(
                                code,
                                driverFareBodyFromForm(assignForm)
                              )
                              const b = json.data?.booking
                              setBookingInfo((prev) => ({
                                ...(prev || {}),
                                booking: {
                                  ...(prev?.booking || {}),
                                  ...(b || {}),
                                  driverFare: b?.driverFare ?? null,
                                  driverAdvancePaid: b?.driverAdvancePaid ?? null,
                                  driverPending: b?.driverPending ?? null,
                                },
                              }))
                              setAssignForm((f) => ({
                                ...f,
                                driverFare: moneyToInput(b?.driverFare),
                                driverAdvancePaid: moneyToInput(b?.driverAdvancePaid),
                                tollCharges: moneyToInput(
                                  json.data?.tollCharges ?? f.tollCharges
                                ),
                                parkingCharges: moneyToInput(
                                  json.data?.parkingCharges ?? f.parkingCharges
                                ),
                                otherCharges: moneyToInput(
                                  json.data?.otherCharges ?? f.otherCharges
                                ),
                                otherChargeItems: hydrateOtherChargeItems(
                                  json.data?.otherChargeItems ?? f.otherChargeItems,
                                  json.data?.otherCharges ?? f.otherCharges
                                ),
                              }))
                              addToast('Driver settlement saved', 'success')
                              loadActivity()
                              refreshLead()
                            } catch (err) {
                              addToast(err.message || 'Fare update failed', 'error')
                            } finally {
                              setFareBusy(false)
                            }
                          }
                          if (isDriverFareOverTotal(assignForm.driverFare, totalFare)) {
                            fareOverActionRef.current = run
                            setFareOverConfirm({
                              message: driverFareOverConfirmMessage(
                                assignForm.driverFare,
                                totalFare
                              ),
                              loss: driverFareDeficit(assignForm.driverFare, totalFare),
                            })
                            return
                          }
                          run()
                        }}
                      >
                        {fareBusy ? 'Saving…' : 'Save settlement'}
                      </button>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <input
                        type="checkbox"
                        checked={assignForm.notifyEmail}
                        onChange={(e) =>
                          setAssignForm((f) => ({ ...f, notifyEmail: e.target.checked }))
                        }
                      />
                      Email
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <input
                        type="checkbox"
                        checked={assignForm.notifyWhatsApp}
                        onChange={(e) =>
                          setAssignForm((f) => ({ ...f, notifyWhatsApp: e.target.checked }))
                        }
                      />
                      WhatsApp
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px]">
                      <input
                        type="checkbox"
                        checked={assignForm.notifySms}
                        onChange={(e) =>
                          setAssignForm((f) => ({ ...f, notifySms: e.target.checked }))
                        }
                      />
                      SMS
                    </label>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm ml-auto"
                      disabled={
                        assignBusy ||
                        !assignForm.vendor ||
                        !assignForm.driver ||
                        !assignForm.vehicle ||
                        (bookingInfo?.booking?.driver &&
                          String(assignForm.changeReason || '').trim().length < 3)
                      }
                      onClick={() => {
                        if (
                          bookingInfo?.booking?.driver &&
                          String(assignForm.changeReason || '').trim().length < 3
                        ) {
                          addToast('Enter a reason to change fleet after assignment', 'warning')
                          return
                        }
                        const totalFare =
                          resolveBookingTotalFare(bookingInfo?.booking) ??
                          resolveBookingTotalFare(lead)
                        const run = async () => {
                          setAssignBusy(true)
                          try {
                            const json = await assignFleet(code, {
                              vendor:
                                assignForm.vendor === OTHER_VENDOR ? 'other' : assignForm.vendor,
                              driver: assignForm.driver,
                              vehicle: assignForm.vehicle,
                              changeReason: bookingInfo?.booking?.driver
                                ? String(assignForm.changeReason || '').trim()
                                : undefined,
                              ...driverFareBodyFromForm(assignForm),
                              notifyEmail: assignForm.notifyEmail,
                              notifyWhatsApp: assignForm.notifyWhatsApp,
                              notifySms: assignForm.notifySms,
                            })
                            const n = json.data?.notifications
                            const bits = []
                            if (n?.email?.sent) bits.push('Email')
                            if (n?.whatsapp?.shareUrl) bits.push('WhatsApp')
                            if (n?.sms?.shareUrl) bits.push('SMS')
                            addToast(
                              bits.length
                                ? `Fleet saved · notify: ${bits.join(', ')}`
                                : bookingInfo?.booking?.driver
                                  ? 'Fleet changed (reason saved)'
                                  : 'Fleet assigned',
                              'success'
                            )
                            setBookingInfo((prev) => ({
                              ...(prev || {}),
                              booking: json.data?.booking || prev?.booking,
                            }))
                            setAssignForm((f) => ({ ...f, changeReason: '' }))
                            Promise.all([
                              listVendors({ limit: 200, status: 'ACTIVE' }).catch(() => ({
                                data: [],
                              })),
                              listDrivers({ limit: 200, status: 'ACTIVE' }).catch(() => ({
                                data: [],
                              })),
                              listVehicles({ limit: 200, status: 'ACTIVE' }).catch(() => ({
                                data: [],
                              })),
                            ]).then(([v, d, veh]) => {
                              setFleetOptions({
                                vendors: v.data || v.rows || [],
                                drivers: d.data || d.rows || [],
                                vehicles: veh.data || veh.rows || [],
                              })
                            })
                            if (n?.whatsapp?.shareUrl) {
                              window.open(n.whatsapp.shareUrl, '_blank', 'noopener,noreferrer')
                            }
                            if (n?.sms?.shareUrl) {
                              setTimeout(() => {
                                window.open(n.sms.shareUrl, '_blank', 'noopener,noreferrer')
                              }, 400)
                            }
                            await refreshLead()
                            loadActivity()
                          } catch (err) {
                            addToast(err.message || 'Assignment failed', 'error')
                          } finally {
                            setAssignBusy(false)
                          }
                        }
                        if (isDriverFareOverTotal(assignForm.driverFare, totalFare)) {
                          fareOverActionRef.current = run
                          setFareOverConfirm({
                            message: driverFareOverConfirmMessage(
                              assignForm.driverFare,
                              totalFare
                            ),
                            loss: driverFareDeficit(assignForm.driverFare, totalFare),
                          })
                          return
                        }
                        run()
                      }}
                    >
                      {assignBusy
                        ? '…'
                        : bookingInfo?.booking?.driver
                          ? 'Change & notify'
                          : 'Assign & notify'}
                    </button>
                  </div>
                </div>
              ) : null}

              {lead.status === 'ASSIGNED' || lead.status === 'TRIP_STARTED' ? (
                <div className="card p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold">Remaining payment → complete</h3>
                    <span className="text-[11px]">
                      Pending:{' '}
                      <strong>
                        {formatCurrency(bookingInfo?.paymentSummary?.totalPending)}
                      </strong>
                    </span>
                  </div>
                  {(Number(bookingInfo?.paymentSummary?.totalPending) || 0) > 0.001 ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <FormField label="Amount" className="!mb-0 w-28">
                        <input
                          type="number"
                          className="form-input !py-1.5 text-[12px]"
                          value={remainPay.amount}
                          onChange={(e) =>
                            setRemainPay((p) => ({ ...p, amount: e.target.value }))
                          }
                        />
                      </FormField>
                      <FormField label="To" className="!mb-0 w-28">
                        <select
                          className="form-input !py-1.5 text-[12px]"
                          value={remainPay.paidTo}
                          onChange={(e) =>
                            setRemainPay((p) => ({ ...p, paidTo: e.target.value }))
                          }
                        >
                          <option value="COMPANY">Company</option>
                          <option value="DRIVER">Driver</option>
                        </select>
                      </FormField>
                      <FormField label="Method" className="!mb-0 w-32">
                        <select
                          className="form-input !py-1.5 text-[12px]"
                          value={remainPay.paymentMethod}
                          onChange={(e) =>
                            setRemainPay((p) => ({ ...p, paymentMethod: e.target.value }))
                          }
                        >
                          <option value="RAZORPAY">Razorpay</option>
                          <option value="UPI">UPI</option>
                          <option value="CASH">Cash</option>
                          <option value="BANK_TRANSFER">Bank</option>
                          <option value="CARD">Card</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </FormField>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={payBusy || !(Number(remainPay.amount) > 0)}
                        onClick={async () => {
                          setPayBusy(true)
                          try {
                            const amt = Number(remainPay.amount)
                            if (remainPay.paymentMethod === 'RAZORPAY') {
                              await payWithRazorpay(code, {
                                amount: amt,
                                paidTo: remainPay.paidTo,
                              })
                            } else {
                              await recordPayment(
                                code,
                                buildPaymentRecordFormData({
                                  amount: amt,
                                  paidTo: remainPay.paidTo,
                                  paymentMethod: remainPay.paymentMethod,
                                  transactionReference: remainPay.transactionReference,
                                  notes: remainPay.notes || 'Remaining trip payment',
                                })
                              )
                            }
                            addToast('Payment recorded', 'success')
                            const j = await getLeadBooking(code)
                            setBookingInfo(j.data)
                            const pending = Number(j.data?.paymentSummary?.totalPending) || 0
                            setRemainPay((p) => ({
                              ...p,
                              amount: pending > 0 ? String(pending) : '',
                            }))
                            loadPayment()
                            loadActivity()
                          } catch (err) {
                            if (err.message !== 'Razorpay checkout closed') {
                              addToast(err.message || 'Payment failed', 'error')
                            }
                          } finally {
                            setPayBusy(false)
                          }
                        }}
                      >
                        {payBusy ? '…' : 'Collect'}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-success">Full payment received</p>
                  )}
                  {canCompleteBooking ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={tripBusy}
                      onClick={async () => {
                        setTripBusy(true)
                        try {
                          await completeTrip(code)
                          addToast('Trip completed — create invoice now', 'success')
                          await refreshLead()
                          loadActivity()
                          const j = await getLeadBooking(code)
                          setBookingInfo(j.data)
                          const inv = await listInvoices(code)
                          setInvoices(Array.isArray(inv.data) ? inv.data : [])
                        } catch (err) {
                          addToast(err.message || 'Complete trip failed', 'error')
                        } finally {
                          setTripBusy(false)
                        }
                      }}
                    >
                      {tripBusy ? 'Completing…' : 'Complete trip (admin)'}
                    </button>
                  ) : null}
                </div>
              ) : null}

              {lead.status === 'COMPLETED' ? (
                <div className="card p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold">Invoices</h3>
                    {(can('invoices.create') || canConfirmBooking || can('leads.edit')) && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={invoiceBusy}
                        onClick={async () => {
                          setInvoiceBusy(true)
                          try {
                            const json = await createInvoice(code)
                            addToast('Invoice created (auto-filled)', 'success')
                            setInvoices((rows) => [json.data, ...rows])
                            setInvoiceView(json.data)
                            loadActivity()
                          } catch (err) {
                            addToast(err.message || 'Create invoice failed', 'error')
                          } finally {
                            setInvoiceBusy(false)
                          }
                        }}
                      >
                        <Plus size={13} /> Create
                      </button>
                    )}
                  </div>
                  {invoices.length === 0 ? (
                    <p className="text-[11px] text-text-secondary py-1">
                      No invoices yet — create after trip complete.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border border border-border rounded-md overflow-hidden">
                      {invoices.map((inv) => (
                        <li
                          key={inv.id || inv._id}
                          className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-white"
                        >
                          <div className="text-[12px] flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-semibold text-primary">
                              {inv.uniqueId || '—'}
                            </span>
                            <span>{formatCurrency(inv.grandTotal)}</span>
                            <StatusBadge status={inv.status} />
                          </div>
                          <div className="flex flex-wrap gap-1">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm !px-2 !py-0.5 text-[11px]"
                              onClick={() => setInvoiceView(inv)}
                            >
                              <Eye size={11} /> View
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm !px-2 !py-0.5 text-[11px]"
                              onClick={async () => {
                                try {
                                  await downloadInvoicePdf(
                                    code,
                                    inv.id || inv._id,
                                    `${inv.uniqueId || 'invoice'}.pdf`
                                  )
                                } catch (err) {
                                  addToast(err.message || 'PDF open failed', 'error')
                                }
                              }}
                            >
                              <FileText size={11} /> PDF
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm !px-2 !py-0.5 text-[11px]"
                              onClick={() =>
                                setInvoiceEdit({
                                  ...inv,
                                  otherChargeItems: hydrateOtherChargeItems(
                                    inv.otherChargeItems,
                                    inv.additionalCharges
                                  ),
                                })
                              }
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm !px-2 !py-0.5 text-[11px]"
                              onClick={() => {
                                setInvoiceSend(inv)
                                setInvSendChannels(
                                  defaultSendChannels({
                                    email: inv.customerEmail || lead.email,
                                    phone: inv.customerPhone || lead.phone,
                                  })
                                )
                              }}
                            >
                              <Send size={11} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm !px-2 !py-0.5 text-[11px] text-danger"
                              onClick={async () => {
                                if (!window.confirm(`Delete invoice ${inv.uniqueId}?`)) return
                                try {
                                  await deleteInvoice(code, inv.id || inv._id)
                                  addToast('Invoice deleted', 'success')
                                  setInvoices((rows) =>
                                    rows.filter((r) => (r.id || r._id) !== (inv.id || inv._id))
                                  )
                                  loadActivity()
                                } catch (err) {
                                  addToast(err.message || 'Delete failed', 'error')
                                }
                              }}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div className="card p-5 bg-surface-muted space-y-2">
                <h3 className="text-[14px] font-semibold">Accepted quotation amount</h3>
                {!acceptedQuote && !bookingAmount ? (
                  <p className="text-[13px] text-warning">
                    Accept the quotation first. The amount will come from that quotation.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <Tile label="Quotation" value={acceptedQuote?.uniqueId || lead.acceptedQuotation?.uniqueId || '—'} />
                    <Tile label="Final amount" value={formatCurrency(bookingAmount)} />
                    <Tile label="Required now" value={formatCurrency(requiredAdvancePreview)} />
                    <Tile label="Customer" value={acceptedQuote?.customerName || lead.name} />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
              <div className="space-y-3 min-w-0">
              <div className="card p-5 space-y-4">
                <h3 className="text-[14px] font-semibold flex items-center gap-2">
                  <MapPin size={15} className="text-primary" /> Pickup & drop
                </h3>
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={tripForm.locationsSameAsLead}
                    onChange={(e) => {
                      const checked = e.target.checked
                      setTripForm((f) => ({
                        ...f,
                        locationsSameAsLead: checked,
                        pickupAddress: checked
                          ? acceptedQuote?.pickupAddress || lead.pickupLocation || ''
                          : f.pickupAddress,
                        dropAddress: checked
                          ? acceptedQuote?.dropAddress || lead.dropLocation || ''
                          : f.dropAddress,
                      }))
                    }}
                  />
                  Same as quotation / lead
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="Pickup" required>
                    <input
                      className="form-input"
                      value={tripForm.pickupAddress}
                      disabled={tripForm.locationsSameAsLead}
                      onChange={(e) => setTripForm((f) => ({ ...f, pickupAddress: e.target.value }))}
                    />
                  </FormField>
                  <FormField label="Drop" required>
                    <input
                      className="form-input"
                      value={tripForm.dropAddress}
                      disabled={tripForm.locationsSameAsLead}
                      onChange={(e) => setTripForm((f) => ({ ...f, dropAddress: e.target.value }))}
                    />
                  </FormField>
                  <FormField label="Travel date">
                    <input type="date" className="form-input" value={tripForm.travelDate} readOnly />
                  </FormField>
                  {tripForm.travelEndDate ? (
                    <FormField label="End date">
                      <input type="date" className="form-input" value={tripForm.travelEndDate} readOnly />
                    </FormField>
                  ) : null}
                  <FormField label="Pickup time">
                    <input className="form-input" value={tripForm.pickupTime} readOnly />
                  </FormField>
                </div>
                <p className="text-[11px] text-text-secondary">
                  Date and time come from the quotation. Uncheck the box only to change pickup or drop.
                </p>
              </div>

              <div className="card p-5 space-y-3">
                <h3 className="text-[14px] font-semibold flex items-center gap-2">
                  <FolderOpen size={15} className="text-primary" /> Documents (optional)
                </h3>
                <div className="flex flex-col sm:flex-row gap-3 items-end">
                  <FormField label="Name" className="flex-1 w-full">
                    <input className="form-input" value={docName} onChange={(e) => setDocName(e.target.value)} />
                  </FormField>
                  <FormField label="File" className="flex-1 w-full">
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,image/*,application/pdf"
                      onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                    />
                  </FormField>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={docUploading || !docFile}
                    onClick={async () => {
                      setDocUploading(true)
                      try {
                        await uploadLeadDocument(
                          code,
                          buildLeadDocumentFormData({
                            file: docFile,
                            documentName: docName || docFile.name,
                          })
                        )
                        addToast('Document uploaded', 'success')
                        setDocFile(null)
                        setDocName('')
                        await refreshLead()
                      } catch (err) {
                        addToast(err.message || 'Upload failed', 'error')
                      } finally {
                        setDocUploading(false)
                      }
                    }}
                  >
                    {docUploading ? 'Uploading…' : 'Upload'}
                  </button>
                </div>
                {(lead.documents || []).length > 0 && (
                  <ul className="space-y-1.5">
                    {(lead.documents || []).map((d, i) => (
                      <li key={d.publicId || d.url || i} className="text-[12px] flex justify-between gap-2">
                        <span className="truncate">{d.name || d.originalName}</span>
                        {d.url ? (
                          <a href={d.url} target="_blank" rel="noreferrer" className="text-primary">
                            Open
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              </div>

              <div className="space-y-3 lg:sticky lg:top-3 min-w-0">
              <div className="card p-5 space-y-3">
                <h3 className="text-[14px] font-semibold flex items-center gap-2">
                  <CreditCard size={15} className="text-primary" /> Payment
                </h3>
                {(() => {
                  const companyGot = Number(paymentSummary?.companyReceived) || 0
                  const totalGot = Number(paymentSummary?.totalReceived) || 0
                  const needNow =
                    payConfig.paymentMode === 'BOTH'
                      ? Number(splitShares.companyNow) || Number(payForm.amount) || 0
                      : Number(requiredAdvancePreview) || Number(payForm.amount) || 0
                  const advancePaid =
                    totalGot > 0 &&
                    (Boolean(paymentSummary?.requiredAdvanceMet) ||
                      (payConfig.paymentMode === 'BOTH'
                        ? companyGot + 0.001 >= needNow && needNow > 0
                        : totalGot + 0.001 >= needNow && needNow > 0))
                  return (
                    <>
                      {advancePaid ? (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-800">
                          Payment received {formatCurrency(totalGot)}
                          {payConfig.paymentMode === 'BOTH'
                            ? ` · Company paid · Driver later ${formatCurrency(paymentSummary?.driverPending ?? splitShares.driverShare)}`
                            : paymentSummary?.totalPending > 0
                              ? ` · Pending ${formatCurrency(paymentSummary.totalPending)}`
                              : ''}
                          {' — '}now confirm the booking.
                        </div>
                      ) : null}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <FormField label="Pay to">
                          <select
                            className="form-input"
                            value={payConfig.paymentMode}
                            disabled={advancePaid}
                            onChange={(e) => {
                              const mode = e.target.value
                              const cp = Number(payConfig.companyPercent) || 50
                              let nextAmount = bookingAmount
                              if (mode === 'BOTH') {
                                nextAmount =
                                  Math.round(((bookingAmount * cp) / 100) * 100) / 100
                              } else if (payConfig.collectionType === 'HALF') {
                                nextAmount =
                                  Math.round(
                                    ((bookingAmount *
                                      (Number(payConfig.advancePercent) || 50)) /
                                      100) *
                                      100
                                  ) / 100
                              }
                              setPayConfig((p) => ({ ...p, paymentMode: mode }))
                              setPayForm((f) => ({
                                ...f,
                                paidTo: mode === 'DRIVER' ? 'DRIVER' : 'COMPANY',
                                amount: String(nextAmount || ''),
                              }))
                            }}
                          >
                            <option value="COMPANY">Company</option>
                            <option value="DRIVER">Driver</option>
                            <option value="BOTH">Both (split)</option>
                          </select>
                        </FormField>
                        <FormField label="Method">
                          <select
                            className="form-input"
                            value={payForm.paymentMethod}
                            disabled={advancePaid}
                            onChange={(e) =>
                              setPayForm((p) => ({ ...p, paymentMethod: e.target.value }))
                            }
                          >
                            {PAYMENT_METHODS.map((m) => (
                              <option key={m} value={m}>
                                {m.replace('_', ' ')}
                              </option>
                            ))}
                          </select>
                        </FormField>
                        {(payConfig.paymentMode === 'COMPANY' ||
                          payConfig.paymentMode === 'DRIVER') && (
                          <FormField label="Collection">
                            <select
                              className="form-input"
                              value={payConfig.collectionType}
                              disabled={advancePaid}
                              onChange={(e) => {
                                const collectionType = e.target.value
                                setPayConfig((p) => ({ ...p, collectionType }))
                                const adv =
                                  collectionType === 'HALF'
                                    ? Math.round(
                                        ((bookingAmount * (payConfig.advancePercent || 50)) /
                                          100) *
                                          100
                                      ) / 100
                                    : bookingAmount
                                setPayForm((f) => ({ ...f, amount: String(adv || '') }))
                              }}
                            >
                              <option value="FULL">Full payment</option>
                              <option value="HALF">Half / advance</option>
                            </select>
                          </FormField>
                        )}
                        {payConfig.paymentMode === 'BOTH' && (
                          <>
                            <FormField label="Company % (pay now)">
                              <input
                                type="number"
                                className="form-input"
                                value={payConfig.companyPercent}
                                disabled={advancePaid}
                                onChange={(e) => {
                                  const cp = Math.min(
                                    100,
                                    Math.max(0, Number(e.target.value) || 0)
                                  )
                                  const companyNow =
                                    Math.round(((bookingAmount * cp) / 100) * 100) / 100
                                  setPayConfig((p) => ({
                                    ...p,
                                    companyPercent: cp,
                                    driverPercent: 100 - cp,
                                  }))
                                  setPayForm((f) => ({
                                    ...f,
                                    paidTo: 'COMPANY',
                                    amount: String(companyNow || ''),
                                  }))
                                }}
                              />
                            </FormField>
                            <FormField label="Driver % (pay later)">
                              <input
                                type="number"
                                className="form-input"
                                value={payConfig.driverPercent}
                                readOnly
                              />
                            </FormField>
                          </>
                        )}
                        <FormField
                          label={
                            payConfig.paymentMode === 'BOTH'
                              ? 'Company amount now (auto)'
                              : payConfig.collectionType === 'HALF'
                                ? 'Amount received now (editable for advance)'
                                : 'Amount received now (full payment)'
                          }
                          helper={
                            !advancePaid &&
                            payConfig.paymentMode !== 'BOTH' &&
                            payConfig.collectionType === 'FULL'
                              ? 'Full payment — amount locked to total'
                              : undefined
                          }
                        >
                          <input
                            className="form-input font-semibold"
                            type="number"
                            min={0}
                            value={payForm.amount}
                            disabled={advancePaid}
                            readOnly={
                              !advancePaid &&
                              payConfig.paymentMode !== 'BOTH' &&
                              payConfig.collectionType === 'FULL'
                            }
                            onChange={(e) =>
                              setPayForm((p) => ({ ...p, amount: e.target.value }))
                            }
                          />
                        </FormField>
                        {payForm.paymentMethod !== 'RAZORPAY' && !advancePaid ? (
                          <FormField label="Txn reference (optional)">
                            <input
                              className="form-input"
                              value={payForm.transactionReference}
                              onChange={(e) =>
                                setPayForm((p) => ({
                                  ...p,
                                  transactionReference: e.target.value,
                                }))
                              }
                            />
                          </FormField>
                        ) : null}
                      </div>

                      {bookingAmount > 0 && !advancePaid ? (
                        <div className="rounded-lg border border-border bg-surface-muted px-3 py-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
                          <span className="text-text-secondary">
                            Total{' '}
                            <span className="font-semibold text-text">
                              {formatCurrency(bookingAmount)}
                            </span>
                          </span>
                          <span className="text-text-secondary">
                            Paying now{' '}
                            <span className="font-semibold text-text">
                              {formatCurrency(Math.max(0, Number(payForm.amount) || 0))}
                            </span>
                          </span>
                          <span className="text-text-secondary">
                            Pending{' '}
                            <span className="font-semibold text-warning">
                              {formatCurrency(
                                Math.max(0, bookingAmount - (Number(payForm.amount) || 0))
                              )}
                            </span>
                          </span>
                        </div>
                      ) : null}

                      {payConfig.paymentMode === 'BOTH' && bookingAmount > 0 ? (
                        <p className="text-[12px] text-text-secondary">
                          Total {formatCurrency(bookingAmount)} · Company now{' '}
                          {formatCurrency(splitShares.companyNow)} · Driver later{' '}
                          {formatCurrency(splitShares.driverShare)}
                        </p>
                      ) : null}

                      {!advancePaid && payForm.paymentMethod === 'RAZORPAY' ? (
                        <PaymentQrPanel
                          leadCode={code}
                          amount={Number(payForm.amount) || 0}
                          paidTo={payConfig.paymentMode === 'DRIVER' ? 'DRIVER' : 'COMPANY'}
                          disabled={payBusy || !razorpayReady}
                          addToast={addToast}
                          onStatus={(req, summary) => {
                            setQrPayStatus(String(req?.status || '').toUpperCase())
                            if (summary) setPaymentSummary(summary)
                          }}
                          prepare={async () => {
                            if (!lead.customerApproved) {
                              await approveCustomer(
                                code,
                                acceptedQuote?.id ? { quotationId: acceptedQuote.id } : {}
                              )
                            }
                            await saveFinalTrip(code, tripForm)
                            await configurePayment(code, payConfig)
                            return code
                          }}
                        />
                      ) : null}
                    </>
                  )
                })()}
              </div>

              <div className="flex flex-wrap gap-2">
                {canConfirmBooking ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={
                      payBusy ||
                      tripSaving ||
                      !(bookingAmount > 0) ||
                      (payForm.paymentMethod === 'RAZORPAY' &&
                        !advancePaid &&
                        qrPayStatus !== 'PAID')
                    }
                    onClick={() => setConfirmBookingOpen(true)}
                  >
                    Confirm booking
                  </button>
                ) : null}
                {canConfirmBooking || canQuotations ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      prefillBookingFromAccepted()
                      addToast('Filled from accepted quotation', 'success')
                    }}
                  >
                    Reset from quotation
                  </button>
                ) : null}
              </div>
              </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'activity' && (
        <div className="max-w-3xl">
          {activityLoading ? (
            <div className="card p-8 text-center text-text-secondary">Loading activity…</div>
          ) : activity.length === 0 ? (
            <EmptyState title="No activity" description="Actions on this lead will appear here." />
          ) : (
            <ul className="space-y-2">
              {activity.map((a) => (
                <li key={a.id} className="card px-4 py-3">
                  <div className="flex justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-medium">{a.title || a.type}</p>
                      {a.message ? <p className="text-[12px] text-text-secondary mt-0.5">{a.message}</p> : null}
                      {a.createdBy?.name ? (
                        <p className="text-[11px] text-text-secondary mt-1">by {a.createdBy.name}</p>
                      ) : null}
                    </div>
                    <span className="text-[11px] text-text-secondary shrink-0">
                      {formatDateTime(a.createdAt)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Modal
        open={Boolean(fuModal)}
        onClose={() => setFuModal(null)}
        title={fuModal?.id ? 'Edit follow-up' : 'Add follow-up'}
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setFuModal(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={saveFollowUp}>
              Save
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Date" required>
            <input
              type="date"
              className="form-input"
              value={fuForm.followUpDate}
              onChange={(e) => setFuForm((f) => ({ ...f, followUpDate: e.target.value }))}
            />
          </FormField>
          <FormField label="Time">
            <input
              className="form-input"
              placeholder="10:00 AM"
              value={fuForm.followUpTime}
              onChange={(e) => setFuForm((f) => ({ ...f, followUpTime: e.target.value }))}
            />
          </FormField>
          <FormField label="Type" required>
            <select
              className="form-input"
              value={fuForm.followUpType}
              onChange={(e) => setFuForm((f) => ({ ...f, followUpType: e.target.value }))}
            >
              {FOLLOW_UP_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Customer response">
            <select
              className="form-input"
              value={fuForm.customerResponse}
              onChange={(e) => setFuForm((f) => ({ ...f, customerResponse: e.target.value }))}
            >
              {CUSTOMER_RESPONSES.map((r) => (
                <option key={r.value || 'x'} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </FormField>
        </div>
        <FormField label="Purpose">
          <input
            className="form-input"
            value={fuForm.purpose}
            onChange={(e) => setFuForm((f) => ({ ...f, purpose: e.target.value }))}
          />
        </FormField>
        <FormField label="Notes">
          <textarea
            className="form-input min-h-[80px]"
            value={fuForm.discussionNotes}
            onChange={(e) => setFuForm((f) => ({ ...f, discussionNotes: e.target.value }))}
          />
        </FormField>
      </Modal>

      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        title="Reschedule follow-up"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setRescheduleTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                try {
                  await rescheduleFollowUp(code, rescheduleTarget.id, {
                    followUpDate: rescheduleDate,
                    followUpTime: rescheduleTime,
                  })
                  addToast('Rescheduled', 'success')
                  setRescheduleTarget(null)
                  loadFollowUps()
                } catch (err) {
                  addToast(err.message, 'error')
                }
              }}
            >
              Reschedule
            </button>
          </>
        }
      >
        <FormField label="New date" required>
          <input
            type="date"
            className="form-input"
            value={rescheduleDate}
            onChange={(e) => setRescheduleDate(e.target.value)}
          />
        </FormField>
        <FormField label="Time">
          <input
            className="form-input"
            value={rescheduleTime}
            onChange={(e) => setRescheduleTime(e.target.value)}
          />
        </FormField>
      </Modal>

      <Modal
        open={Boolean(qtModal) && Boolean(qtForm)}
        onClose={() => {
          setQtModal(null)
          setQtForm(null)
        }}
        title={qtModal?.id ? 'Edit quotation draft' : 'Create quotation'}
        size="xl"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setQtModal(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={qtSaving} onClick={saveQuotation}>
              {qtSaving ? 'Saving…' : 'Save draft'}
            </button>
          </>
        }
      >
        {qtForm && (
          <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Customer name">
                <input
                  className="form-input"
                  value={qtForm.customerName}
                  onChange={(e) => setQtForm((f) => ({ ...f, customerName: e.target.value }))}
                />
              </FormField>
              <FormField label="Phone">
                <input
                  className="form-input"
                  value={qtForm.customerPhone}
                  onChange={(e) => setQtForm((f) => ({ ...f, customerPhone: e.target.value }))}
                />
              </FormField>
              <FormField label="Email">
                <input
                  className="form-input"
                  value={qtForm.customerEmail}
                  onChange={(e) => setQtForm((f) => ({ ...f, customerEmail: e.target.value }))}
                />
              </FormField>
              <FormField label="Vehicle category">
                <select
                  className="form-input"
                  value={qtForm.vehicleCategory}
                  onChange={(e) => {
                    const id = e.target.value
                    const cat = carCategories.find((c) => String(c._id) === String(id))
                    setQtForm((f) => ({
                      ...f,
                      vehicleCategory: id,
                      vehicleType: cat?.name || f.vehicleType,
                    }))
                  }}
                >
                  <option value="">—</option>
                  {carCategories.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Travel date">
                <input
                  type="date"
                  className="form-input"
                  value={qtForm.travelDate}
                  onChange={(e) =>
                    setQtForm((f) => ({
                      ...f,
                      travelDate: e.target.value,
                      totalDays: calcTotalDays(e.target.value, f.travelEndDate, f.totalDays || 1),
                    }))
                  }
                />
              </FormField>
              <FormField label="End date">
                <input
                  type="date"
                  className="form-input"
                  value={qtForm.travelEndDate || ''}
                  min={qtForm.travelDate || undefined}
                  onChange={(e) =>
                    setQtForm((f) => ({
                      ...f,
                      travelEndDate: e.target.value,
                      totalDays: calcTotalDays(f.travelDate, e.target.value, f.totalDays || 1),
                    }))
                  }
                />
              </FormField>
              <FormField label="Pickup time">
                <input
                  className="form-input"
                  value={qtForm.pickupTime}
                  onChange={(e) => setQtForm((f) => ({ ...f, pickupTime: e.target.value }))}
                />
              </FormField>
            </div>
            <FormField label="Pickup">
              <input
                className="form-input"
                value={qtForm.pickupAddress}
                onChange={(e) => setQtForm((f) => ({ ...f, pickupAddress: e.target.value }))}
              />
            </FormField>
            <FormField label="Drop">
              <input
                className="form-input"
                value={qtForm.dropAddress}
                onChange={(e) => setQtForm((f) => ({ ...f, dropAddress: e.target.value }))}
              />
            </FormField>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 border-t border-border pt-3">
              <FormField label="Base fare (INR)" required>
                <input
                  type="number"
                  min={0}
                  className="form-input"
                  value={qtForm.baseFare}
                  onChange={(e) => setQtForm((f) => ({ ...f, baseFare: e.target.value }))}
                />
              </FormField>
              <FormField label="GST %">
                <input
                  type="number"
                  className="form-input"
                  value={qtForm.gstPercent}
                  onChange={(e) => setQtForm((f) => ({ ...f, gstPercent: e.target.value }))}
                />
              </FormField>
              <FormField label="Discount">
                <input
                  type="number"
                  min={0}
                  className="form-input"
                  value={qtForm.discount}
                  onChange={(e) => setQtForm((f) => ({ ...f, discount: e.target.value }))}
                />
              </FormField>
              <FormField label="Toll">
                <input
                  type="number"
                  min={0}
                  className="form-input"
                  value={qtForm.tollCharges ?? ''}
                  onChange={(e) => setQtForm((f) => ({ ...f, tollCharges: e.target.value }))}
                />
              </FormField>
              <FormField label="Parking">
                <input
                  type="number"
                  min={0}
                  className="form-input"
                  value={qtForm.parkingCharges ?? ''}
                  onChange={(e) => setQtForm((f) => ({ ...f, parkingCharges: e.target.value }))}
                />
              </FormField>
              <div className="col-span-full">
                <FormField label="Other charges" helper="Optional">
                  <OtherChargesEditor
                    showTitle={false}
                    items={
                      Array.isArray(qtForm.otherChargeItems)
                        ? qtForm.otherChargeItems
                        : hydrateOtherChargeItems(null, qtForm.otherCharges)
                    }
                    onChange={(rows) => {
                      const total = sumOtherChargeItems(rows)
                      setQtForm((f) => ({
                        ...f,
                        otherChargeItems: rows,
                        otherCharges: total,
                      }))
                    }}
                  />
                </FormField>
              </div>
            </div>
            {qtTotals && (
              <div className="rounded-lg bg-primary-light/40 border border-primary/20 px-4 py-3 text-[13px] space-y-0.5">
                {(Number(qtTotals.tollCharges) > 0 ||
                  Number(qtTotals.parkingCharges) > 0 ||
                  Number(qtTotals.otherCharges) > 0) && (
                  <p className="text-text-secondary">
                    Extras: Toll {formatCurrency(qtTotals.tollCharges || 0)}
                    {' · '}Parking {formatCurrency(qtTotals.parkingCharges || 0)}
                    {' · '}Other {formatCurrency(qtTotals.otherCharges || 0)}
                  </p>
                )}
                <p>GST: {formatCurrency(qtTotals.gstAmount)}</p>
                <p className="font-semibold text-[15px] mt-1">
                  Grand total: {formatCurrency(qtTotals.grandTotal)}
                </p>
              </div>
            )}
            <FormField label="Special notes">
              <textarea
                className="form-input min-h-[60px]"
                value={qtForm.specialNotes}
                onChange={(e) => setQtForm((f) => ({ ...f, specialNotes: e.target.value }))}
              />
            </FormField>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(sendTarget)}
        onClose={() => !sendBusy && setSendTarget(null)}
        title={`Send quotation — ${sendTarget?.uniqueId || ''}`}
        size="lg"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={sendBusy}
              onClick={() => setSendTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={sendBusy || !Object.values(sendChannels).some(Boolean)}
              onClick={async () => {
                const channels = Object.entries(sendChannels)
                  .filter(([, v]) => v)
                  .map(([k]) => k)
                if (!channels.length) {
                  addToast('Select at least one channel', 'error')
                  return
                }
                setSendBusy(true)
                try {
                  // Best-effort PDF prep — send API also builds PDF server-side
                  let payloadMsgs = { ...sendMsgs }
                  try {
                    const pdfJson = await generateQuotationPdf(code, sendTarget.id)
                    const pdfLink =
                      pdfJson.data?.url?.startsWith?.('http')
                        ? pdfJson.data.url
                        : sendMsgs.whatsapp.match(/https?:\/\/\S+/)?.[0] || ''
                    if (pdfLink) {
                      const refreshed = buildQuotationMessages({
                        companyName: companyProfile?.name || 'TrueWay Taxis',
                        companyPhone: companyProfile?.phone || '',
                        companyEmail: companyProfile?.email || '',
                        customerName: sendTarget.customerName || lead?.name || '',
                        quotationNo: sendTarget.uniqueId || '',
                        travelDate: sendTarget.travelDate,
                        travelEndDate: sendTarget.travelEndDate,
                        pickupAddress: sendTarget.pickupAddress || '',
                        dropAddress: sendTarget.dropAddress || '',
                        vehicleType: sendTarget.vehicleType || '',
                        travelType: sendTarget.travelType || '',
                        grandTotal: sendTarget.grandTotal,
                        pdfLink,
                      })
                      if (!sendMsgs.whatsapp.includes('http')) payloadMsgs = refreshed
                      else if (!sendMsgs.whatsapp.includes(pdfLink)) {
                        payloadMsgs = {
                          ...sendMsgs,
                          whatsapp: sendMsgs.whatsapp.includes('http')
                            ? sendMsgs.whatsapp
                            : refreshed.whatsapp,
                          email: sendMsgs.email.includes('http')
                            ? sendMsgs.email
                            : refreshed.email,
                          sms: sendMsgs.sms.includes('http') ? sendMsgs.sms : refreshed.sms,
                          emailSubject: sendMsgs.emailSubject || refreshed.emailSubject,
                        }
                      }
                      setSendMsgs(payloadMsgs)
                    }
                  } catch {
                    /* send endpoint will generate PDF if needed */
                  }
                  const json = await sendQuotation(code, sendTarget.id || sendTarget._id, {
                    channels,
                    whatsappMessage: payloadMsgs.whatsapp,
                    emailSubject: payloadMsgs.emailSubject,
                    emailMessage: payloadMsgs.email,
                    smsMessage: payloadMsgs.sms,
                  })
                  const communications = json.data?.communications || []
                  const wa = communications.find(
                    (c) => c.channel === 'WHATSAPP' && c.status === 'SENT' && c.shareUrl
                  )
                  if (wa?.shareUrl) {
                    window.open(wa.shareUrl, '_blank', 'noopener,noreferrer')
                  }
                  const failed = communications.filter((c) => c.status === 'FAILED')
                  if (json.data?.anySuccess) {
                    addToast(
                      failed.length
                        ? `Sent on some channels; ${failed.length} failed`
                        : 'Quotation sent',
                      failed.length ? 'warning' : 'success'
                    )
                  } else {
                    addToast(
                      failed[0]?.failureReason || 'All channels failed — lead status unchanged',
                      'error'
                    )
                  }
                  setSendTarget(null)
                  await refreshLead()
                  loadQuotations()
                  loadActivity()
                } catch (err) {
                  addToast(err.message || 'Send failed', 'error')
                } finally {
                  setSendBusy(false)
                }
              }}
            >
              {sendBusy ? 'Sending…' : 'Send quotation'}
            </button>
          </>
        }
      >
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <div>
            <p className="text-[13px] font-medium text-text mb-2">Channels</p>
            <div className="flex flex-wrap gap-4">
              {['WHATSAPP', 'EMAIL', 'SMS'].map((ch) => {
                const hasEmail = Boolean(
                  String(sendTarget?.customerEmail || lead?.email || '').trim()
                )
                const emailDisabled = ch === 'EMAIL' && !hasEmail
                return (
                  <label
                    key={ch}
                    className={`flex items-center gap-2 text-[13px] ${
                      emailDisabled ? 'opacity-50 cursor-not-allowed' : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={sendChannels[ch]}
                      disabled={emailDisabled}
                      onChange={(e) =>
                        setSendChannels((s) => ({ ...s, [ch]: e.target.checked }))
                      }
                    />
                    {ch === 'WHATSAPP' ? 'WhatsApp' : ch === 'EMAIL' ? 'Email' : 'SMS'}
                  </label>
                )
              })}
            </div>
            <p className="text-[11px] text-text-secondary mt-1.5">
              Tick channels, edit message if needed, then Send.
            </p>
          </div>

          {sendChannels.WHATSAPP ? (
            <FormField label="WhatsApp message preview">
              <textarea
                className="form-input font-mono text-[12px] leading-relaxed min-h-[180px]"
                value={sendMsgs.whatsapp}
                onChange={(e) => setSendMsgs((m) => ({ ...m, whatsapp: e.target.value }))}
              />
            </FormField>
          ) : null}

          {sendChannels.EMAIL ? (
            <div className="space-y-3">
              <FormField label="Email subject">
                <input
                  className="form-input"
                  value={sendMsgs.emailSubject}
                  onChange={(e) => setSendMsgs((m) => ({ ...m, emailSubject: e.target.value }))}
                />
              </FormField>
              <FormField label="Email message preview">
                <textarea
                  className="form-input font-mono text-[12px] leading-relaxed min-h-[200px]"
                  value={sendMsgs.email}
                  onChange={(e) => setSendMsgs((m) => ({ ...m, email: e.target.value }))}
                />
              </FormField>
            </div>
          ) : null}

          {sendChannels.SMS ? (
            <FormField label="SMS message preview">
              <textarea
                className="form-input font-mono text-[12px] leading-relaxed min-h-[100px]"
                value={sendMsgs.sms}
                onChange={(e) => setSendMsgs((m) => ({ ...m, sms: e.target.value }))}
              />
              <p className="text-[11px] text-text-secondary mt-1">
                Keep SMS short. PDF cannot be attached on SMS — link is included when available.
              </p>
            </FormField>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={convertOpen}
        onClose={() => !converting && setConvertOpen(false)}
        title="Convert to Customer"
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={converting}
              onClick={() => setConvertOpen(false)}
            >
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={converting} onClick={handleConvert}>
              {converting ? 'Converting…' : 'Convert'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-[13px] text-text-secondary">
            Create or upgrade customer for{' '}
            <span className="font-medium text-text">{lead.name}</span> ({lead.phone}). Normal can be
            upgraded to Verified or B2B.
          </p>
          <FormField label="Customer type" required>
            <select
              className="form-input"
              value={customerType}
              onChange={(e) => setCustomerType(e.target.value)}
              disabled={converting}
            >
              {CUSTOMER_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </FormField>
        </div>
      </Modal>

      <Modal
        open={Boolean(statusModal)}
        onClose={() => !statusBusy && setStatusModal(null)}
        title={
          statusModal === 'CANCELLED'
            ? 'Cancel booking?'
            : `Mark as ${STATUS_LABEL[statusModal] || statusModal}?`
        }
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={statusBusy}
              onClick={() => setStatusModal(null)}
            >
              Back
            </button>
            <button
              type="button"
              className={`btn ${statusModal === 'LOST' || statusModal === 'CANCELLED' ? 'btn-danger' : 'btn-primary'}`}
              disabled={statusBusy || !statusReason.trim()}
              onClick={confirmTerminalStatus}
            >
              {statusBusy
                ? 'Saving…'
                : statusModal === 'CANCELLED'
                  ? 'Cancel booking'
                  : 'Update status'}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-text-secondary mb-3">
          {statusModal === 'CANCELLED'
            ? 'Reason is required. Your name and designation will be saved with this cancellation.'
            : 'A reason is required for this status change.'}
        </p>
        <FormField label="Reason" required>
          <input
            className="form-input"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
            placeholder={
              statusModal === 'CANCELLED'
                ? 'e.g. Customer requested cancellation'
                : 'Reason'
            }
          />
        </FormField>
        <FormField label="Notes (optional)">
          <textarea
            className="form-input min-h-[72px]"
            value={statusNotes}
            onChange={(e) => setStatusNotes(e.target.value)}
          />
        </FormField>
      </Modal>

      <ConfirmationDialog
        open={Boolean(fareOverConfirm)}
        title="Driver fare above total"
        message={
          fareOverConfirm?.message ||
          'Driver fare is higher than total fare. Margin will go negative. Continue?'
        }
        confirmLabel={
          fareOverConfirm?.loss != null
            ? `Confirm (−${formatCurrency(fareOverConfirm.loss)})`
            : 'Continue'
        }
        danger
        onConfirm={() => {
          const fn = fareOverActionRef.current
          fareOverActionRef.current = null
          setFareOverConfirm(null)
          if (typeof fn === 'function') fn()
        }}
        onClose={() => {
          fareOverActionRef.current = null
          setFareOverConfirm(null)
        }}
      />

      <ConfirmationDialog
        open={Boolean(fuDelete)}
        title="Delete follow-up?"
        message="This cannot be undone."
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          try {
            await deleteFollowUp(code, fuDelete.id)
            addToast('Deleted', 'success')
            setFuDelete(null)
            loadFollowUps()
          } catch (err) {
            addToast(err.message, 'error')
          }
        }}
        onClose={() => setFuDelete(null)}
      />

      <ConfirmationDialog
        open={confirmBookingOpen}
        title="Confirm booking?"
        message={`Final amount ${formatCurrency(bookingAmount)}. Advance/received now: ${formatCurrency(
          payForm.paymentMethod === 'RAZORPAY'
            ? Number(paymentSummary?.totalReceived) || 0
            : Number(payForm.amount) || 0
        )}. Lead will move to Unassigned and confirmation email will be sent.`}
        confirmLabel="Confirm booking"
        onConfirm={async () => {
          setPayBusy(true)
          setTripSaving(true)
          try {
            if (!lead.customerApproved) {
              await approveCustomer(code, acceptedQuote?.id ? { quotationId: acceptedQuote.id } : {})
            }
            await saveFinalTrip(code, {
              ...tripForm,
              locationsSameAsLead: tripForm.locationsSameAsLead,
            })
            await configurePayment(code, payConfig)
            const amt = Number(payForm.amount) || 0
            const alreadyPaid = Number(paymentSummary?.totalReceived) || 0
            if (payForm.paymentMethod === 'RAZORPAY') {
              const qrJson = await getPaymentQrStatus(code)
              const qrStatus = String(qrJson.data?.paymentRequest?.status || '').toUpperCase()
              setQrPayStatus(qrStatus)
              if (qrJson.data?.summary) setPaymentSummary(qrJson.data.summary)
              if (qrStatus !== 'PAID' && !(alreadyPaid >= amt && amt > 0)) {
                throw new Error('Wait until payment status is Paid, then confirm')
              }
            } else if (payForm.paymentMethod !== 'RAZORPAY' && amt > 0 && !(alreadyPaid >= amt)) {
              await recordPayment(
                code,
                buildPaymentRecordFormData({
                  amount: amt,
                  paidTo:
                    payConfig.paymentMode === 'DRIVER'
                      ? 'DRIVER'
                      : payForm.paidTo || 'COMPANY',
                  paymentMethod: payForm.paymentMethod,
                  transactionReference: payForm.transactionReference,
                  paymentDate: payForm.paymentDate,
                  notes: payForm.notes || 'Advance at booking confirmation',
                  proof: payForm.proof ? { file: payForm.proof } : undefined,
                })
              )
            }
            const confirmed = await confirmBooking(code)
            if (confirmed?.data?.booking) {
              setBookingInfo({
                booking: confirmed.data.booking,
                payments: confirmed.data.payments || [],
                paymentSummary: confirmed.data.paymentSummary,
              })
            }
            addToast(
              confirmed?.data?.confirmEmail?.sent
                ? 'Booking confirmed — moved to Unassigned, email sent'
                : 'Booking confirmed — moved to Unassigned',
              'success'
            )
            setConfirmBookingOpen(false)
            await refreshLead()
            setTab('booking')
            loadActivity()
            loadPayment()
          } catch (err) {
            addToast(err.message || 'Confirmation failed', 'error')
          } finally {
            setPayBusy(false)
            setTripSaving(false)
          }
        }}
        onClose={() => setConfirmBookingOpen(false)}
      />

      <ConfirmationDialog
        open={confirmDelete}
        title="Delete lead?"
        message={`Remove lead for ${lead.name}?`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          try {
            await deleteLead(lead.code)
            addToast('Lead deleted', 'success')
            navigate('/leads')
          } catch (err) {
            addToast(err.message || 'Delete failed', 'error')
          }
        }}
        onClose={() => setConfirmDelete(false)}
      />

      <Modal
        open={Boolean(invoiceView)}
        onClose={() => setInvoiceView(null)}
        title={invoiceView ? `Invoice ${invoiceView.uniqueId || ''}` : 'Invoice'}
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setInvoiceView(null)}>
              Close
            </button>
            {invoiceView ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={async () => {
                    try {
                      await downloadInvoicePdf(
                        code,
                        invoiceView.id || invoiceView._id,
                        `${invoiceView.uniqueId || 'invoice'}.pdf`
                      )
                    } catch (err) {
                      addToast(err.message || 'PDF open failed', 'error')
                    }
                  }}
                >
                  <FileText size={13} /> Open PDF
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setInvoiceEdit({
                      ...invoiceView,
                      otherChargeItems: hydrateOtherChargeItems(
                        invoiceView.otherChargeItems,
                        invoiceView.additionalCharges
                      ),
                    })
                    setInvoiceView(null)
                  }}
                >
                  <Pencil size={13} /> Edit
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setInvoiceSend(invoiceView)
                    setInvSendChannels(
                      defaultSendChannels({
                        email: invoiceView.customerEmail || lead.email,
                        phone: invoiceView.customerPhone || lead.phone,
                      })
                    )
                    setInvoiceView(null)
                  }}
                >
                  <Send size={13} /> Send
                </button>
              </>
            ) : null}
          </>
        }
      >
        {invoiceView ? (
          <div className="space-y-4 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-text-secondary">Invoice No</p>
                <p className="text-[16px] font-semibold text-primary">{invoiceView.uniqueId || '—'}</p>
              </div>
              <StatusBadge status={invoiceView.status} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Tile label="Invoice date" value={formatDate(invoiceView.invoiceDate)} />
              <Tile label="Booking" value={invoiceView.bookingNo || '—'} />
              <Tile
                label="Travel date"
                value={formatTravelRange(invoiceView.travelDate, invoiceView.travelEndDate)}
              />
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <p className="text-[11px] uppercase tracking-wide text-text-secondary font-medium">
                Bill to
              </p>
              <p className="font-semibold text-[14px]">{invoiceView.customerName || '—'}</p>
              <p className="text-text-secondary">{invoiceView.customerPhone || '—'}</p>
              {invoiceView.customerEmail ? (
                <p className="text-text-secondary">{invoiceView.customerEmail}</p>
              ) : null}
            </div>

            <div className="rounded-lg border border-border p-3 space-y-2">
              <p className="text-[11px] uppercase tracking-wide text-text-secondary font-medium">
                Trip
              </p>
              <p>
                <span className="text-text-secondary">Pickup: </span>
                {invoiceView.pickupAddress || '—'}
              </p>
              <p>
                <span className="text-text-secondary">Drop: </span>
                {invoiceView.dropAddress || '—'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <p>
                  <span className="text-text-secondary">Vehicle: </span>
                  {invoiceView.vehicleNumber || invoiceView.vehicleType || '—'}
                </p>
                <p>
                  <span className="text-text-secondary">Driver: </span>
                  {invoiceView.driverName || '—'}
                  {invoiceView.driverPhone ? ` · ${invoiceView.driverPhone}` : ''}
                </p>
                <p>
                  <span className="text-text-secondary">Days: </span>
                  {invoiceView.totalDays || 1}
                </p>
              </div>
            </div>

            {Array.isArray(invoiceView.lineItems) && invoiceView.lineItems.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left">
                  <thead className="bg-surface-muted text-[11px] text-text-secondary uppercase">
                    <tr>
                      <th className="px-3 py-2 font-medium">Description</th>
                      <th className="px-3 py-2 font-medium text-right">Qty</th>
                      <th className="px-3 py-2 font-medium text-right">Rate</th>
                      <th className="px-3 py-2 font-medium text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceView.lineItems.map((item, idx) => (
                      <tr key={item._id || idx} className="border-t border-border">
                        <td className="px-3 py-2">{item.description || '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{item.quantity ?? 1}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatCurrency(item.unitPrice)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-medium">
                          {formatCurrency(item.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="ml-auto w-full max-w-sm rounded-lg border border-border bg-surface-muted p-3 space-y-2">
              {[
                ['Journey fare', formatCurrency(invoiceView.journeyFare ?? invoiceView.subtotal)],
                [
                  'Toll',
                  invoiceView.tollPlaza &&
                  String(invoiceView.tollPlaza).toLowerCase() !== 'inclusive'
                    ? formatCurrency(invoiceView.tollPlaza)
                    : String(invoiceView.tollPlaza || 'Inclusive'),
                ],
                [
                  'Parking',
                  invoiceView.parkingFee
                    ? formatCurrency(invoiceView.parkingFee)
                    : '—',
                ],
                [`GST (${invoiceView.gstPercent || 0}%)`, formatCurrency(invoiceView.gstAmount)],
                ['Discount', formatCurrency(invoiceView.discount)],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-3 text-[12px]"
                >
                  <span className="text-text-secondary">{label}</span>
                  <span className="font-medium tabular-nums text-text">{value}</span>
                </div>
              ))}
              {Array.isArray(invoiceView.otherChargeItems) &&
              invoiceView.otherChargeItems.length ? (
                <OtherChargesList
                  items={invoiceView.otherChargeItems}
                  fallbackAmount={invoiceView.additionalCharges}
                />
              ) : (
                <div className="flex items-center justify-between gap-3 text-[12px]">
                  <span className="text-text-secondary">Other charges</span>
                  <span className="font-medium tabular-nums text-text">
                    {formatCurrency(invoiceView.additionalCharges)}
                  </span>
                </div>
              )}
              <div className="border-t border-border pt-2 flex items-center justify-between gap-3">
                <span className="text-[13px] font-semibold text-text">Total amount</span>
                <span className="text-[15px] font-semibold tabular-nums text-primary">
                  {formatCurrency(invoiceView.grandTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-[12px]">
                <span className="text-text-secondary">Paid</span>
                <span className="font-medium tabular-nums text-text">
                  {formatCurrency(invoiceView.amountPaid)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
                <span className="text-[13px] font-semibold text-text">Amount due</span>
                <span className="text-[15px] font-semibold tabular-nums text-text">
                  {formatCurrency(invoiceView.amountDue)}
                </span>
              </div>
            </div>

            {Array.isArray(invoiceView.paymentSnapshot) && invoiceView.paymentSnapshot.length > 0 ? (
              <div className="rounded-lg border border-border p-3 space-y-2">
                <p className="text-[11px] uppercase tracking-wide text-text-secondary font-medium">
                  Payments
                </p>
                <ul className="space-y-1">
                  {invoiceView.paymentSnapshot.map((p, idx) => (
                    <li key={idx} className="flex flex-wrap gap-x-3 gap-y-1">
                      <span className="font-medium">{formatCurrency(p.amount)}</span>
                      <span>{p.paymentMethod || '—'}</span>
                      <span className="text-text-secondary">{p.paidTo || ''}</span>
                      {p.transactionReference ? (
                        <span className="text-text-secondary truncate max-w-[160px]">
                          Ref: {p.transactionReference}
                        </span>
                      ) : null}
                      {p.paymentDate ? (
                        <span className="text-text-secondary">{formatDate(p.paymentDate)}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {invoiceView.notes ? (
              <div>
                <p className="text-[11px] uppercase tracking-wide text-text-secondary mb-1">Notes</p>
                <p className="whitespace-pre-wrap">{invoiceView.notes}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(invoiceEdit)}
        onClose={() => setInvoiceEdit(null)}
        title={invoiceEdit ? `Edit invoice ${invoiceEdit.uniqueId || ''}` : 'Edit invoice'}
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setInvoiceEdit(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={invoiceBusy}
              onClick={async () => {
                if (!invoiceEdit) return
                setInvoiceBusy(true)
                try {
                  const json = await updateInvoice(code, invoiceEdit.id || invoiceEdit._id, {
                    customerName: invoiceEdit.customerName,
                    customerPhone: invoiceEdit.customerPhone,
                    customerEmail: invoiceEdit.customerEmail,
                    notes: invoiceEdit.notes,
                    terms: invoiceEdit.terms,
                    discount: invoiceEdit.discount,
                    additionalCharges: sumOtherChargeItems(
                      otherChargeItemsPayload(invoiceEdit.otherChargeItems)
                    ),
                    otherChargeItems: otherChargeItemsPayload(invoiceEdit.otherChargeItems),
                    tollPlaza: invoiceEdit.tollPlaza,
                    parkingFee: invoiceEdit.parkingFee,
                    gstPercent: invoiceEdit.gstPercent,
                    lineItems: invoiceEdit.lineItems,
                    grandTotal: invoiceEdit.grandTotal,
                    amountPaid: invoiceEdit.amountPaid,
                  })
                  addToast('Invoice updated', 'success')
                  setInvoices((rows) =>
                    rows.map((r) =>
                      (r.id || r._id) === (json.data.id || json.data._id) ? json.data : r
                    )
                  )
                  setInvoiceEdit(null)
                  loadActivity()
                } catch (err) {
                  addToast(err.message || 'Update failed', 'error')
                } finally {
                  setInvoiceBusy(false)
                }
              }}
            >
              {invoiceBusy ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        {invoiceEdit ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Customer">
                <input
                  className="form-input"
                  value={invoiceEdit.customerName || ''}
                  onChange={(e) =>
                    setInvoiceEdit((f) => ({ ...f, customerName: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Email">
                <input
                  className="form-input"
                  value={invoiceEdit.customerEmail || ''}
                  onChange={(e) =>
                    setInvoiceEdit((f) => ({ ...f, customerEmail: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Phone">
                <input
                  className="form-input"
                  value={invoiceEdit.customerPhone || ''}
                  onChange={(e) =>
                    setInvoiceEdit((f) => ({ ...f, customerPhone: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Grand total">
                <input
                  type="number"
                  className="form-input"
                  value={invoiceEdit.grandTotal ?? ''}
                  onChange={(e) =>
                    setInvoiceEdit((f) => ({ ...f, grandTotal: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Amount paid">
                <input
                  type="number"
                  className="form-input"
                  value={invoiceEdit.amountPaid ?? ''}
                  onChange={(e) =>
                    setInvoiceEdit((f) => ({ ...f, amountPaid: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="GST %">
                <input
                  type="number"
                  className="form-input"
                  value={invoiceEdit.gstPercent ?? ''}
                  onChange={(e) =>
                    setInvoiceEdit((f) => ({ ...f, gstPercent: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Toll (amount or Inclusive)">
                <input
                  className="form-input"
                  value={invoiceEdit.tollPlaza ?? ''}
                  onChange={(e) =>
                    setInvoiceEdit((f) => ({ ...f, tollPlaza: e.target.value }))
                  }
                />
              </FormField>
              <FormField label="Parking">
                <input
                  className="form-input"
                  value={invoiceEdit.parkingFee ?? ''}
                  onChange={(e) =>
                    setInvoiceEdit((f) => ({ ...f, parkingFee: e.target.value }))
                  }
                />
              </FormField>
              <div className="sm:col-span-2">
                <FormField label="Other charges" helper="Optional">
                  <OtherChargesEditor
                    showTitle={false}
                    items={
                      Array.isArray(invoiceEdit.otherChargeItems)
                        ? invoiceEdit.otherChargeItems
                        : hydrateOtherChargeItems(
                            null,
                            invoiceEdit.additionalCharges
                          )
                    }
                    onChange={(rows) => {
                      const total = sumOtherChargeItems(rows)
                      setInvoiceEdit((f) => {
                        const prev = Number(f.additionalCharges) || 0
                        const grand = Number(f.grandTotal) || 0
                        return {
                          ...f,
                          otherChargeItems: rows,
                          additionalCharges: total,
                          grandTotal: Math.round((grand - prev + total) * 100) / 100,
                        }
                      })
                    }}
                  />
                </FormField>
              </div>
            </div>
            <FormField label="Notes">
              <textarea
                className="form-input min-h-[72px]"
                value={invoiceEdit.notes || ''}
                onChange={(e) => setInvoiceEdit((f) => ({ ...f, notes: e.target.value }))}
              />
            </FormField>
            <p className="text-[12px] text-text-secondary">
              Trip: {invoiceEdit.pickupAddress} → {invoiceEdit.dropAddress}
              {invoiceEdit.vehicleNumber ? ` · ${invoiceEdit.vehicleNumber}` : ''}
              {invoiceEdit.driverName ? ` · ${invoiceEdit.driverName}` : ''}
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(invoiceSend)}
        onClose={() => setInvoiceSend(null)}
        title={invoiceSend ? `Send invoice ${invoiceSend.uniqueId || ''}` : 'Send invoice'}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setInvoiceSend(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                invoiceBusy ||
                !(invSendChannels.EMAIL || invSendChannels.WHATSAPP || invSendChannels.SMS)
              }
              onClick={async () => {
                if (!invoiceSend) return
                setInvoiceBusy(true)
                try {
                  const channels = Object.entries(invSendChannels)
                    .filter(([, on]) => on)
                    .map(([k]) => k)
                  const json = await sendInvoice(code, invoiceSend.id || invoiceSend._id, {
                    channels,
                  })
                  addToast('Invoice send processed', 'success')
                  const comms = json.data?.communications || []
                  for (const c of comms) {
                    if (c.shareUrl) window.open(c.shareUrl, '_blank', 'noopener,noreferrer')
                  }
                  if (json.data?.invoice) {
                    setInvoices((rows) =>
                      rows.map((r) =>
                        (r.id || r._id) === (json.data.invoice.id || json.data.invoice._id)
                          ? json.data.invoice
                          : r
                      )
                    )
                  }
                  setInvoiceSend(null)
                  loadActivity()
                } catch (err) {
                  addToast(err.message || 'Send failed', 'error')
                } finally {
                  setInvoiceBusy(false)
                }
              }}
            >
              {invoiceBusy ? 'Sending…' : 'Send'}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-text-secondary mb-3">
          Tick Email / WhatsApp / SMS, then Send.
        </p>
        <div className="flex flex-col gap-2 text-[13px]">
          {['EMAIL', 'WHATSAPP', 'SMS'].map((ch) => {
            const hasEmail = Boolean(
              String(invoiceSend?.customerEmail || lead?.email || '').trim()
            )
            const emailDisabled = ch === 'EMAIL' && !hasEmail
            return (
              <label
                key={ch}
                className={`flex items-center gap-2 ${
                  emailDisabled ? 'opacity-50 cursor-not-allowed' : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(invSendChannels[ch])}
                  disabled={emailDisabled}
                  onChange={(e) =>
                    setInvSendChannels((f) => ({ ...f, [ch]: e.target.checked }))
                  }
                />
                {ch === 'EMAIL' ? 'Email' : ch === 'WHATSAPP' ? 'WhatsApp' : 'SMS / Text'}
              </label>
            )
          })}
        </div>
      </Modal>
    </div>
  )
}

function FilterDropdownLocal({ value, onChange, options }) {
  return (
    <select
      className="form-input max-w-[200px] text-[13px]"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o) => (
        <option key={o.value || 'all'} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

function formatFollowUpDate(raw) {
  if (!raw) return ''
  if (typeof raw === 'string' && raw.length >= 10) return raw.slice(0, 10)
  try {
    return new Date(raw).toISOString().slice(0, 10)
  } catch {
    return ''
  }
}