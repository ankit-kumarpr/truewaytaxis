import DOMPurify from 'dompurify'

/** Allow safe rich-text tags only (company terms, etc.). */
export function sanitizeHtml(dirty) {
  return DOMPurify.sanitize(String(dirty || ''), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'link'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'style'],
  })
}

/** Leaflet / CSS color — hex or rgb only. */
export function safeCssColor(raw, fallback = '#2563EB') {
  const s = String(raw || '').trim()
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s)) return s
  if (/^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(s)) return s
  return fallback
}
