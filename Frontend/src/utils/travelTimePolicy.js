const TIME_12H = /^(0?[1-9]|1[0-2]):([0-5]\d)\s?(AM|PM)$/i

function parse12hToParts(raw) {
  const m = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .match(TIME_12H)
  if (!m) return null
  let hour = parseInt(m[1], 10)
  const minute = parseInt(m[2], 10)
  const period = m[3].toUpperCase()
  if (period === 'AM') {
    if (hour === 12) hour = 0
  } else if (hour !== 12) {
    hour += 12
  }
  return { hour, minute }
}

function getTimeZoneOffsetMs(timeZone, utcDate) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  const parts = {}
  for (const p of dtf.formatToParts(utcDate)) {
    if (p.type !== 'literal') parts[p.type] = p.value
  }
  let hour = parseInt(parts.hour, 10)
  if (hour === 24) hour = 0
  const asUTC = Date.UTC(
    parseInt(parts.year, 10),
    parseInt(parts.month, 10) - 1,
    parseInt(parts.day, 10),
    hour,
    parseInt(parts.minute, 10),
    parseInt(parts.second, 10)
  )
  return asUTC - utcDate.getTime()
}

export function zonedTravelToUtc(dateStr, time12h, timeZone = 'Asia/Kolkata') {
  const parts = parse12hToParts(time12h)
  if (!dateStr || !parts) return null
  const [y, mo, d] = String(dateStr)
    .slice(0, 10)
    .split('-')
    .map((n) => parseInt(n, 10))
  if (!y || !mo || !d) return null
  let utcMs = Date.UTC(y, mo - 1, d, parts.hour, parts.minute, 0)
  for (let i = 0; i < 2; i += 1) {
    const offset = getTimeZoneOffsetMs(timeZone, new Date(utcMs))
    utcMs = Date.UTC(y, mo - 1, d, parts.hour, parts.minute, 0) - offset
  }
  return new Date(utcMs)
}

/**
 * @returns {string|null} error message or null if ok
 */
export function validateTravelNotTooSoon({
  travelDate,
  travelTime,
  blockPastTravelTime = true,
  leadTimeBufferMinutes = 5,
  timezone = 'Asia/Kolkata',
} = {}) {
  if (!blockPastTravelTime) return null
  if (!travelDate || !travelTime) return null
  const next = zonedTravelToUtc(travelDate, travelTime, timezone)
  if (!next) return null
  const mins = Math.max(0, Number(leadTimeBufferMinutes) || 0)
  const minAllowed = Date.now() + mins * 60_000
  if (next.getTime() < minAllowed) {
    return mins > 0
      ? `Travel date & time must be at least ${mins} minute${mins === 1 ? '' : 's'} ahead of now`
      : 'Travel date & time cannot be in the past'
  }
  return null
}

/** Today's YYYY-MM-DD in a timezone (for travel-date min). */
export function todayInTimeZone(timeZone = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/** Current clock parts in a timezone (for disabling past travel times). */
export function nowPartsInTimeZone(timeZone = 'Asia/Kolkata') {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
  const parts = {}
  for (const p of dtf.formatToParts(new Date())) {
    if (p.type !== 'literal') parts[p.type] = p.value
  }
  let hour12 = parseInt(parts.hour, 10)
  if (hour12 === 0) hour12 = 12
  const period = String(parts.dayPeriod || 'AM').toUpperCase().startsWith('P') ? 'PM' : 'AM'
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour12,
    minute: parseInt(parts.minute, 10) || 0,
    period,
  }
}

/**
 * Whether a 12h travel time on travelDate is already too soon / past.
 */
export function isTravelDateTimeTooSoon({
  travelDate,
  timeHour,
  timeMinute,
  timePeriod,
  blockPastTravelTime = true,
  leadTimeBufferMinutes = 5,
  timezone = 'Asia/Kolkata',
} = {}) {
  if (!blockPastTravelTime || !travelDate) return false
  const travelTime = `${String(timeHour).padStart(2, '0')}:${String(timeMinute).padStart(2, '0')} ${timePeriod}`
  return Boolean(
    validateTravelNotTooSoon({
      travelDate,
      travelTime,
      blockPastTravelTime,
      leadTimeBufferMinutes,
      timezone,
    })
  )
}

/**
 * Earliest selectable travel clock (now + buffer) as 12h form parts in `timeZone`.
 * Used to auto-bump when user picks today's date with a time that is already past.
 */
export function minAllowedTravelTimeParts(timeZone = 'Asia/Kolkata', leadTimeBufferMinutes = 5) {
  const mins = Math.max(0, Number(leadTimeBufferMinutes) || 0)
  const target = new Date(Date.now() + (mins + 1) * 60_000)
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
  const parts = {}
  for (const p of dtf.formatToParts(target)) {
    if (p.type !== 'literal') parts[p.type] = p.value
  }
  let hour12 = parseInt(parts.hour, 10)
  if (Number.isNaN(hour12) || hour12 === 0) hour12 = 12
  const period = String(parts.dayPeriod || 'AM').toUpperCase().startsWith('P') ? 'PM' : 'AM'
  return {
    timeHour: String(hour12).padStart(2, '0'),
    timeMinute: String(parseInt(parts.minute, 10) || 0).padStart(2, '0'),
    timePeriod: period,
  }
}
