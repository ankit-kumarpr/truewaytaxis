/**
 * Default ticks when opening send quotation / invoice.
 * Phone → WhatsApp + SMS on; Email → Email on. User can change ticks.
 */
export function defaultSendChannels({ email = '', phone = '' } = {}) {
  const hasEmail = Boolean(String(email || '').trim())
  const hasPhone = String(phone || '').replace(/\D/g, '').slice(-10).length === 10
  return {
    WHATSAPP: hasPhone,
    EMAIL: hasEmail,
    SMS: hasPhone,
  }
}
