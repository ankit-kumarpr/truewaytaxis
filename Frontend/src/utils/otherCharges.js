export function newOtherChargeRow() {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    amount: '',
  }
}

export function sumOtherChargeItems(items) {
  const list = Array.isArray(items) ? items : []
  const sum = list.reduce((s, row) => s + (Number(row?.amount) || 0), 0)
  return Math.round(sum * 100) / 100
}

/** Hydrate form rows from API items or legacy amount. */
export function hydrateOtherChargeItems(items, fallbackAmount) {
  if (Array.isArray(items) && items.length) {
    return items.map((row) => ({
      key: row.key || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: row.name || '',
      amount: row.amount != null && row.amount !== '' ? String(row.amount) : '',
    }))
  }
  const amt = Number(fallbackAmount)
  if (Number.isFinite(amt) && amt > 0) {
    return [{ key: newOtherChargeRow().key, name: 'Other', amount: String(amt) }]
  }
  return []
}

/** Payload rows: skip fully empty lines. */
export function otherChargeItemsPayload(items) {
  return (Array.isArray(items) ? items : [])
    .map((row) => ({
      name: String(row?.name || '').trim(),
      amount: Math.max(0, Number(row?.amount) || 0),
    }))
    .filter((row) => row.name || row.amount > 0)
    .map((row) => ({
      name: row.name || 'Other',
      amount: Math.round(row.amount * 100) / 100,
    }))
}
