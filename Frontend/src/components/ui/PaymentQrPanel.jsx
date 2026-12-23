import { useEffect, useRef, useState } from 'react'
import { QrCode } from 'lucide-react'
import { getPaymentQrStatus, sendPaymentQr } from '../../api/leads'
import { formatCurrency } from '../../utils/format'

const openShare = (url) => {
  if (!url) return
  window.open(url, '_blank', 'noopener,noreferrer')
}

export default function PaymentQrPanel({
  leadCode,
  amount,
  paidTo = 'COMPANY',
  disabled = false,
  prepare,
  onStatus,
  addToast,
}) {
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [request, setRequest] = useState(null)
  const paidNotified = useRef(false)

  const applyStatus = (data) => {
    const next = data?.paymentRequest || null
    setRequest(next)
    onStatus?.(next, data?.summary || null)
    if (next?.status === 'PAID' && !paidNotified.current) {
      paidNotified.current = true
      addToast?.('Payment received', 'success')
    }
    if (next?.status !== 'PAID') paidNotified.current = false
  }

  const refreshStatus = async (code = leadCode) => {
    if (!code) return null
    setChecking(true)
    try {
      const json = await getPaymentQrStatus(code)
      applyStatus(json.data)
      return json.data?.paymentRequest || null
    } catch (err) {
      addToast?.(err.message || 'Could not check payment status', 'error')
      return null
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    if (!leadCode) {
      setRequest(null)
      return undefined
    }
    refreshStatus(leadCode)
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadCode])

  useEffect(() => {
    if (!leadCode || request?.status !== 'PENDING') return undefined
    const timer = setInterval(() => {
      getPaymentQrStatus(leadCode)
        .then((json) => applyStatus(json.data))
        .catch(() => {})
    }, 4000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadCode, request?.status])

  const handleSend = async () => {
    if (!(Number(amount) > 0)) {
      addToast?.('Enter payment amount first', 'warning')
      return
    }
    setBusy(true)
    try {
      const code = prepare ? await prepare() : leadCode
      if (!code) throw new Error('Lead is required before sending payment QR')
      const json = await sendPaymentQr(code, {
        amount: Number(amount),
        paidTo,
      })
      applyStatus(json.data)
      const channels = json.data?.paymentRequest?.channels || {}
      openShare(channels.whatsapp?.shareUrl)
      openShare(channels.sms?.shareUrl)
      const bits = []
      if (channels.email?.sent) bits.push('Email sent')
      else if (channels.email?.reason) bits.push(`Email: ${channels.email.reason}`)
      if (channels.whatsapp?.shareUrl) bits.push('WhatsApp ready')
      if (channels.sms?.shareUrl) bits.push('SMS ready')
      addToast?.(
        bits.length ? `Payment QR ready · ${bits.join(' · ')}` : 'Payment QR ready',
        'success'
      )
    } catch (err) {
      addToast?.(err.message || 'Could not send payment QR', 'error')
    } finally {
      setBusy(false)
    }
  }

  const status = String(request?.status || '').toUpperCase()
  const statusLabel =
    status === 'PAID'
      ? 'Paid'
      : status === 'PENDING'
        ? 'Pending'
        : status === 'EXPIRED'
          ? 'Expired'
          : status === 'CANCELLED'
            ? 'Cancelled'
            : 'Not sent'

  return (
    <div className="rounded-lg border border-border bg-surface-muted p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-medium flex items-center gap-1.5">
          <QrCode size={15} className="text-primary" />
          Customer payment QR
        </p>
        <span
          className={`text-[12px] font-semibold ${
            status === 'PAID'
              ? 'text-emerald-700'
              : status === 'PENDING'
                ? 'text-warning'
                : 'text-text-secondary'
          }`}
        >
          Status: {statusLabel}
          {checking && status === 'PENDING' ? ' · checking…' : ''}
        </span>
      </div>
      <p className="text-[12px] text-text-secondary">
        Send QR to the customer by email, WhatsApp, and SMS. Confirm booking after payment status is
        Paid.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-primary"
          disabled={disabled || busy || !(Number(amount) > 0) || status === 'PAID'}
          onClick={handleSend}
        >
          {busy
            ? 'Sending QR…'
            : status === 'PENDING'
              ? `Resend QR · ${formatCurrency(amount)}`
              : `Send payment QR · ${formatCurrency(amount)}`}
        </button>
        {leadCode ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || checking}
            onClick={() => refreshStatus(leadCode)}
          >
            {checking ? 'Checking…' : 'Check payment status'}
          </button>
        ) : null}
      </div>
      {request?.qrDataUrl ? (
        <div className="flex flex-wrap items-start gap-3">
          <img
            src={request.qrDataUrl}
            alt="Payment QR"
            className="h-36 w-36 rounded-md border border-border bg-white p-1"
          />
          <div className="text-[12px] text-text-secondary space-y-1 min-w-0">
            <p>
              Amount{' '}
              <span className="font-semibold text-text">{formatCurrency(request.amount)}</span>
            </p>
            {request.shortUrl ? (
              <p className="break-all">
                Pay link:{' '}
                <a
                  className="text-primary underline"
                  href={request.shortUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {request.shortUrl}
                </a>
              </p>
            ) : null}
            {request.channels?.email?.sent ? <p>Email sent to customer.</p> : null}
            {request.channels?.email?.reason ? (
              <p>Email: {request.channels.email.reason}</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
