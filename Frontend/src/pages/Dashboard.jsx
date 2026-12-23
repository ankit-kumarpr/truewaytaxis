import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts'
import {
  CheckCircle2,
  CreditCard,
  Car,
  UserPlus,
  Calendar,
  ChevronDown,
  Eye,
  RefreshCw,
} from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import StatCard from '../components/ui/StatCard'
import StatusBadge from '../components/ui/StatusBadge'
import { useToast } from '../context/ToastContext'
import { getDashboard } from '../api/dashboard'
import { formatCurrency, formatDate, formatTravelRange } from '../utils/format'

const RANGE_OPTIONS = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 Days' },
  { value: '30d', label: 'Last 30 Days' },
  { value: 'month', label: 'This Month' },
]

const METHOD_COLORS = ['#6941D9', '#3B82F6', '#20B981', '#F59E0B', '#EF4444', '#777991']

const activityIcons = { CheckCircle2, CreditCard, Car, UserPlus }

function timeAgo(iso) {
  if (!iso) return ''
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'Just now'
  if (m < 60) return `${m} min ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function shortDateLabel(isoDate) {
  if (!isoDate) return ''
  const d = new Date(`${isoDate}T00:00:00`)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

export default function Dashboard() {
  const { addToast } = useToast()
  const navigate = useNavigate()
  const [chartTab, setChartTab] = useState('collections')
  const [range, setRange] = useState('7d')
  const [dateOpen, setDateOpen] = useState(false)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const json = await getDashboard({ range })
      setData(json.data || null)
    } catch (err) {
      addToast(err.message || 'Failed to load dashboard', 'error')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [range, addToast])

  useEffect(() => {
    load()
  }, [load])

  const s = data?.summary
  const rangeLabel = RANGE_OPTIONS.find((o) => o.value === range)?.label || 'Last 7 Days'

  const sparkFromDaily = useMemo(() => {
    const rows = data?.dailyCollections || []
    if (!rows.length) return [0, 0, 0, 0, 0, 0]
    return rows.map((r) => Number(r.total) || 0)
  }, [data])

  const stats = useMemo(() => {
    if (!s) return []
    return [
      {
        id: 'leads',
        title: 'Active Leads',
        value: String(s.leadsActive ?? 0),
        change: `${s.leadsInPeriod ?? 0} new`,
        trend: 'up',
        icon: 'Car',
        iconBg: '#F4F0FF',
        iconColor: '#6941D9',
        sparkline: sparkFromDaily,
        sparkColor: '#6941D9',
        to: '/leads',
      },
      {
        id: 'revenue',
        title: 'Collected',
        value: formatCurrency(s.collectedTotal),
        change: `${s.paymentCount ?? 0} payments`,
        trend: 'up',
        icon: 'IndianRupee',
        iconBg: '#ECFDF5',
        iconColor: '#20B981',
        sparkline: sparkFromDaily,
        sparkColor: '#20B981',
        to: '/payments',
      },
      {
        id: 'customers',
        title: 'Active Customers',
        value: String(s.customersActive ?? 0),
        change: `${s.vendorsActive ?? 0} vendors`,
        trend: 'up',
        icon: 'Users',
        iconBg: '#FFF7ED',
        iconColor: '#F59E0B',
        sparkline: sparkFromDaily.length ? sparkFromDaily.map((_, i) => i + 1) : [1, 2, 3, 4, 5, 6],
        sparkColor: '#F59E0B',
        to: '/customers',
      },
      {
        id: 'outstanding',
        title: 'Outstanding',
        value: formatCurrency(s.outstandingAmount),
        change: `${s.outstandingCount ?? 0} bookings`,
        trend: s.outstandingAmount > 0 ? 'down' : 'up',
        icon: 'MapPin',
        iconBg: '#EFF6FF',
        iconColor: '#3B82F6',
        sparkline: sparkFromDaily,
        sparkColor: '#3B82F6',
        to: '/payments',
      },
      {
        id: 'fleet',
        title: 'Active Drivers',
        value: String(s.driversActive ?? 0),
        change: `${s.vehiclesActive ?? 0} vehicles`,
        trend: 'up',
        icon: 'Star',
        iconBg: '#F4F0FF',
        iconColor: '#6941D9',
        sparkline: sparkFromDaily.length
          ? sparkFromDaily.map((v, i) => (v ? i + 2 : 1))
          : [2, 3, 3, 4, 4, 5],
        sparkColor: '#6941D9',
        to: '/drivers',
      },
    ]
  }, [s, sparkFromDaily])

  const chartData = useMemo(() => {
    const rows = data?.dailyCollections || []
    return rows.map((r) => ({
      date: shortDateLabel(r.date),
      thisPeriod: Number(r.total) || 0,
      count: r.count || 0,
    }))
  }, [data])

  const methodPie = useMemo(() => {
    const rows = data?.byMethod || []
    const total = rows.reduce((sum, r) => sum + (Number(r.total) || 0), 0) || 1
    return rows.map((r, i) => ({
      name: String(r.method || 'OTHER').replace(/_/g, ' '),
      value: Math.round(((Number(r.total) || 0) / total) * 100),
      amount: Number(r.total) || 0,
      color: METHOD_COLORS[i % METHOD_COLORS.length],
    }))
  }, [data])

  const pieTotal = useMemo(
    () => methodPie.reduce((sum, r) => sum + (r.amount || 0), 0),
    [methodPie]
  )

  const activities = useMemo(() => {
    const items = []
    for (const p of data?.recentPayments || []) {
      items.push({
        id: `pay-${p.id}`,
        title: `Payment · ${p.paidTo}`,
        description: `${formatCurrency(p.amount)} · ${p.paymentMethod}${
          p.lead?.name ? ` · ${p.lead.name}` : ''
        }`,
        time: p.paymentDate ? formatDate(p.paymentDate) : '',
        icon: 'CreditCard',
        iconBg: '#F4F0FF',
        iconColor: '#6941D9',
        to: p.lead?.code ? `/leads/${p.lead.code}?tab=booking` : '/payments',
      })
    }
    for (const l of (data?.recentLeads || []).slice(0, 4)) {
      items.push({
        id: `lead-${l.id}`,
        title: 'Lead update',
        description: `${l.uniqueId || l.code} — ${l.name || 'Customer'} · ${l.status}`,
        time: timeAgo(l.createdAt),
        icon: 'CheckCircle2',
        iconBg: '#ECFDF5',
        iconColor: '#20B981',
        to: `/leads/${l.code}`,
      })
    }
    return items.slice(0, 6)
  }, [data])

  const recentLeads = data?.recentLeads || []
  const upcoming = data?.upcomingTravel || []

  return (
    <div>
      <PageHeader
        title="Dashboard"
        emoji="👋"
        subtitle="Here's what's happening with your taxi & tour business today."
        actions={
          <div className="flex gap-2 flex-wrap">
            <button type="button" className="btn btn-secondary px-2" onClick={load} title="Refresh">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setDateOpen((o) => !o)}
                className="btn btn-secondary gap-1.5"
              >
                <Calendar size={14} />
                {rangeLabel}
                <ChevronDown size={14} />
              </button>
              {dateOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setDateOpen(false)} />
                  <div className="absolute right-0 top-full mt-1 z-20 bg-white border border-border rounded-lg shadow-lg py-1 min-w-[160px]">
                    {RANGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setRange(opt.value)
                          setDateOpen(false)
                        }}
                        className={`w-full text-left px-3 py-2 text-[12px] hover:bg-bg ${
                          range === opt.value ? 'text-primary font-medium' : 'text-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        }
      />

      {loading && !data ? (
        <div className="card p-10 text-center text-[13px] text-text-secondary">Loading dashboard…</div>
      ) : (
        <>
          {/* Stats — same StatCard design */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-5">
            {stats.map((stat) => (
              <button
                key={stat.id}
                type="button"
                className="text-left w-full"
                onClick={() => stat.to && navigate(stat.to)}
              >
                <StatCard {...stat} />
              </button>
            ))}
          </div>

          {/* Charts row */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 mb-5">
            <div className="card p-4 xl:col-span-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <h2 className="text-[15px] font-semibold text-text">Collections Overview</h2>
                <div className="flex items-center bg-bg rounded-lg p-0.5">
                  {['collections', 'company', 'driver'].map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setChartTab(tab)}
                      className={`px-3 py-1 rounded-md text-[11px] font-medium capitalize transition-colors ${
                        chartTab === tab
                          ? 'bg-white text-text shadow-sm'
                          : 'text-text-secondary hover:text-text'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-4 mb-3">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-primary" />
                  <span className="text-[11px] text-text-secondary">
                    {chartTab === 'company'
                      ? `Company ${formatCurrency(s?.companyCollected)}`
                      : chartTab === 'driver'
                        ? `Driver ${formatCurrency(s?.driverCollected)}`
                        : `Total ${formatCurrency(s?.collectedTotal)}`}
                  </span>
                </div>
              </div>
              {chartData.length === 0 ? (
                <p className="text-[13px] text-text-secondary py-16 text-center">
                  No collections in this range
                </p>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={chartData} barGap={4}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E9E9F2" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: '#777991' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#777991' }}
                      axisLine={false}
                      tickLine={false}
                      width={40}
                    />
                    <Tooltip
                      formatter={(v) => formatCurrency(v)}
                      contentStyle={{
                        fontSize: 12,
                        borderRadius: 8,
                        border: '1px solid #E9E9F2',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      }}
                    />
                    <Bar
                      dataKey="thisPeriod"
                      fill="#6941D9"
                      radius={[4, 4, 0, 0]}
                      barSize={16}
                      name="Collected"
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
              {chartTab !== 'collections' ? (
                <p className="text-[11px] text-text-secondary mt-2">
                  Split for period — company {formatCurrency(s?.companyCollected)} · driver{' '}
                  {formatCurrency(s?.driverCollected)}
                </p>
              ) : null}
            </div>

            {/* Payment methods pie — same card style as Top Services */}
            <div className="card p-4 xl:col-span-3">
              <h2 className="text-[15px] font-semibold text-text mb-4">By Method</h2>
              {methodPie.length === 0 ? (
                <p className="text-[13px] text-text-secondary py-16 text-center">No data</p>
              ) : (
                <>
                  <div className="relative flex items-center justify-center">
                    <ResponsiveContainer width="100%" height={180}>
                      <PieChart>
                        <Pie
                          data={methodPie}
                          cx="50%"
                          cy="50%"
                          innerRadius={55}
                          outerRadius={75}
                          paddingAngle={3}
                          dataKey="value"
                          stroke="none"
                        >
                          {methodPie.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-[16px] font-bold text-text tabular-nums">
                        {formatCurrency(pieTotal)}
                      </span>
                      <span className="text-[11px] text-text-secondary">Total</span>
                    </div>
                  </div>
                  <div className="space-y-2 mt-2">
                    {methodPie.map((m) => (
                      <div key={m.name} className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ background: m.color }}
                          />
                          <span className="text-[12px] text-text-secondary">{m.name}</span>
                        </div>
                        <span className="text-[12px] font-semibold text-text">{m.value}%</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Recent Activities */}
            <div className="card p-4 xl:col-span-4">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-[15px] font-semibold text-text">Recent Activities</h2>
                <button
                  type="button"
                  onClick={() => navigate('/notifications')}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="space-y-3">
                {activities.length === 0 ? (
                  <p className="text-[13px] text-text-secondary py-8 text-center">No recent activity</p>
                ) : (
                  activities.map((a) => {
                    const Icon = activityIcons[a.icon] || CheckCircle2
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className="flex items-start gap-3 w-full text-left hover:opacity-90"
                        onClick={() => a.to && navigate(a.to)}
                      >
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                          style={{ background: a.iconBg }}
                        >
                          <Icon size={14} style={{ color: a.iconColor }} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[12px] font-medium text-text">{a.title}</p>
                          <p className="text-[11px] text-text-secondary truncate">{a.description}</p>
                        </div>
                        <span className="text-[10px] text-text-secondary whitespace-nowrap shrink-0">
                          {a.time}
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>

          {/* Bottom row */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="card overflow-hidden xl:col-span-8">
              <div className="flex items-center justify-between px-4 py-3.5 border-b border-border">
                <h2 className="text-[15px] font-semibold text-text">Recent Leads</h2>
                <button
                  type="button"
                  onClick={() => navigate('/leads')}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px]">
                  <thead>
                    <tr className="border-b border-border bg-surface-muted">
                      {['#', 'Customer', 'Phone', 'Travel', 'Status', 'Action'].map((h) => (
                        <th
                          key={h}
                          className="px-4 py-2.5 text-left text-[11px] font-semibold text-text-secondary uppercase tracking-wide"
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {recentLeads.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-8 text-center text-[13px] text-text-secondary"
                        >
                          No leads yet
                        </td>
                      </tr>
                    ) : (
                      recentLeads.map((l, i) => (
                        <tr
                          key={l.id}
                          className="border-b border-border last:border-0 hover:bg-surface-muted/60"
                        >
                          <td className="px-4 py-3 text-[12px] text-text-secondary tabular-nums">
                            {l.uniqueId || i + 1}
                          </td>
                          <td className="px-4 py-3 text-[13px] font-medium text-text">{l.name || '—'}</td>
                          <td className="px-4 py-3 text-[12px] text-text-secondary">{l.phone || '—'}</td>
                          <td className="px-4 py-3 text-[12px] text-text-secondary">
                            {formatTravelRange(l.travelDate, l.travelEndDate)}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={l.status} />
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm px-2"
                              onClick={() => navigate(`/leads/${l.code}`)}
                              title="View"
                            >
                              <Eye size={14} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card overflow-hidden xl:col-span-4">
              <div className="flex items-center justify-between px-4 py-3.5 border-b border-border">
                <h2 className="text-[15px] font-semibold text-text">Upcoming Travel</h2>
                <button
                  type="button"
                  onClick={() => navigate('/leads')}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="divide-y divide-border">
                {upcoming.length === 0 ? (
                  <p className="px-4 py-8 text-[13px] text-text-secondary text-center">
                    No upcoming travel
                  </p>
                ) : (
                  upcoming.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className="w-full text-left px-4 py-3 hover:bg-surface-muted/60 flex items-start gap-3"
                      onClick={() => navigate(`/leads/${l.code}`)}
                    >
                      <div className="w-9 h-9 rounded-full bg-[#F4F0FF] text-primary flex items-center justify-center shrink-0 text-[11px] font-bold">
                        {(l.name || '?').slice(0, 1).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-text truncate">{l.name || '—'}</p>
                        <p className="text-[11px] text-text-secondary truncate">
                          {l.uniqueId || l.code} · {l.status}
                        </p>
                      </div>
                      <span className="text-[11px] text-text-secondary shrink-0">
                        {formatTravelRange(l.travelDate, l.travelEndDate)}
                      </span>
                    </button>
                  ))
                )}
              </div>
              {(s?.todayFollowUps > 0 || s?.overdueFollowUps > 0) && (
                <div className="px-4 py-3 border-t border-border bg-surface-muted text-[12px] flex justify-between">
                  <span className="text-text-secondary">Follow-ups</span>
                  <span className="font-semibold">
                    {s.todayFollowUps} today · {s.overdueFollowUps} overdue
                  </span>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
