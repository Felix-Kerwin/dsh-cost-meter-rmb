/**
 * Published DeepSeek list-price snapshot and exact yuan pricing helpers.
 *
 * Rates are entered in yuan per one million tokens. Internally every amount is
 * an integer number of picoyuan (1 yuan = 1e12 picoyuan), so repeated folds and
 * per-turn subtotals never accumulate floating-point error. A displayed amount
 * is rounded, half up, to exactly seven decimal places of one yuan.
 */

/** Official pricing page snapshot used by the bundled default rates (re-verified 2027-01-02; values unchanged since 2026-12-24). */
export const PRICING_VERSION = '2027-01-02'

/** Time zone that defines DeepSeek's published peak and off-peak hours. */
export const PRICING_TIME_ZONE = 'Asia/Shanghai'

/** One million tokens per published rate unit. */
const PICO_PER_RATE_UNIT = 1_000_000
/** One yuan is one trillion picoyuan. */
const PICO_PER_YUAN = 1_000_000_000_000n
/** One unit in the seventh decimal place of a yuan. */
const PICO_PER_DISPLAY_UNIT = 100_000n
/** Number of seventh-decimal units in one yuan. */
const DISPLAY_UNITS_PER_YUAN = 10_000_000n
const RATE_FIELDS = ['cacheRead', 'cacheMiss', 'cacheWrite', 'output']

/**
 * Official DeepSeek API list prices in yuan per million tokens, peak hours.
 * Off-peak hours are half these prices. `cacheMiss` is uncached priced input;
 * `cacheRead` is cache-hit input; `output` includes reasoning tokens, which
 * are already part of provider-reported output. DeepSeek reports no separate
 * cache-write charge, so `cacheWrite` defaults to the cache-miss rate.
 */
const FLASH_PEAK = Object.freeze({ cacheRead: 0.04, cacheMiss: 2, cacheWrite: 2, output: 8 })
const PRO_PEAK = Object.freeze({ cacheRead: 0.3, cacheMiss: 9, cacheWrite: 9, output: 27 })

/** Routes billed at these prices. Legacy Flash ids are documented as Flash-billed aliases. */
const DEFAULT_RATE_TABLE = Object.freeze({
  'deepseek-account/deepseek-flash': FLASH_PEAK,
  'deepseek-account/deepseek-v4-flash': FLASH_PEAK,
  'deepseek-account/deepseek-v4-flash-vision-exp': FLASH_PEAK,
  'deepseek-account/deepseek-v4-pro': PRO_PEAK,
  'deepseek-official/deepseek-flash': FLASH_PEAK,
  'deepseek-official/deepseek-v4-flash': FLASH_PEAK,
  'deepseek-official/deepseek-v4-flash-vision-exp': FLASH_PEAK,
  'deepseek-official/deepseek-v4-pro': PRO_PEAK,
})

/**
 * Chinese statutory holidays for 2026 and 2027. Only weekdays can be peak
 * hours, so including weekend days in a holiday span is harmless. Sources:
 * 国办发明电〔2025〕7号 and 国办发明电〔2026〕10号 (published by gov.cn).
 */
const DEFAULT_HOLIDAY_RANGES = [
  ['2026-01-01', '2026-01-03'],
  ['2026-02-15', '2026-02-23'],
  ['2026-04-04', '2026-04-06'],
  ['2026-05-01', '2026-05-05'],
  ['2026-06-19', '2026-06-21'],
  ['2026-09-25', '2026-09-27'],
  ['2026-10-01', '2026-10-07'],
  ['2027-01-01', '2027-01-03'],
  ['2027-02-05', '2027-02-13'],
  ['2027-04-03', '2027-04-05'],
  ['2027-05-01', '2027-05-05'],
  ['2027-06-09', '2027-06-09'],
  ['2027-09-15', '2027-09-15'],
  ['2027-10-01', '2027-10-07'],
]

/** @param {readonly [string, string][]} ranges */
function expandRanges(ranges) {
  const dates = new Set()
  for (const [start, end] of ranges) {
    const cursor = new Date(`${start}T00:00:00.000Z`)
    const last = new Date(`${end}T00:00:00.000Z`)
    while (cursor <= last) {
      dates.add(cursor.toISOString().slice(0, 10))
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
  }
  return [...dates].sort()
}

/** Holidays used when configuration does not replace them. */
export const DEFAULT_HOLIDAYS = Object.freeze(expandRanges(DEFAULT_HOLIDAY_RANGES))

/** @param {unknown} value */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} value */
function isCount(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Validate a YYYY-MM-DD calendar date. @param {unknown} value */
function isDateString(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/**
 * Convert yuan per million tokens into picoyuan per token without losing
 * precision beyond the supported six decimal places of a rate.
 * @param {unknown} rate
 * @param {string} label
 */
function rateToPico(rate, label) {
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0) {
    throw new TypeError(`dsh-cost-meter-rmb: ${label} must be a finite non-negative number (yuan per million tokens)`)
  }
  const scaled = rate * PICO_PER_RATE_UNIT
  const rounded = Math.round(scaled)
  if (!Number.isSafeInteger(rounded)) {
    throw new RangeError(`dsh-cost-meter-rmb: ${label} is too large`)
  }
  if (Math.abs(scaled - rounded) > 1e-6) {
    throw new RangeError(`dsh-cost-meter-rmb: ${label} supports at most 6 decimal places`)
  }
  return BigInt(rounded)
}

/**
 * Validate and compile the optional row config. Defaults are the official
 * DeepSeek list prices captured at PRICING_VERSION.
 *
 * Supported fields:
 * - mode: 'auto' (default), 'peak', or 'off-peak'
 * - rates: map of "provider/model" -> partial or complete peak rates
 * - holidays: full replacement list of YYYY-MM-DD off-peak dates
 *
 * @param {unknown} rawConfig
 */
export function resolvePricingConfig(rawConfig) {
  const config = rawConfig === undefined || rawConfig === null ? {} : rawConfig
  if (!isRecord(config)) throw new TypeError('dsh-cost-meter-rmb: plugin config must be an object')

  const mode = config.mode === undefined ? 'auto' : config.mode
  if (mode !== 'auto' && mode !== 'peak' && mode !== 'off-peak') {
    throw new TypeError('dsh-cost-meter-rmb: config.mode must be "auto", "peak", or "off-peak"')
  }

  /** @type {Map<string, {cacheRead:number,cacheMiss:number,cacheWrite:number,output:number}>} */
  const table = new Map()
  for (const [key, rate] of Object.entries(DEFAULT_RATE_TABLE)) table.set(key, { ...rate })

  if (config.rates !== undefined) {
    if (!isRecord(config.rates)) throw new TypeError('dsh-cost-meter-rmb: config.rates must be an object keyed by "provider/model"')
    for (const [key, override] of Object.entries(config.rates)) {
      const slash = key.indexOf('/')
      if (slash <= 0 || slash === key.length - 1) {
        throw new TypeError(`dsh-cost-meter-rmb: rates key ${JSON.stringify(key)} must have the form "provider/model"`)
      }
      if (!isRecord(override)) {
        throw new TypeError(`dsh-cost-meter-rmb: config.rates[${JSON.stringify(key)}] must be an object`)
      }
      const merged = { ...(table.get(key) ?? {}) }
      for (const field of RATE_FIELDS) {
        if (override[field] === undefined) continue
        const value = override[field]
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
          throw new TypeError(`dsh-cost-meter-rmb: ${key}.${field} must be a finite non-negative number`)
        }
        merged[field] = value
      }
      // cacheWrite is not separately published for DeepSeek; unless overridden
      // explicitly it follows cacheMiss, including when only cacheMiss changes.
      if (override.cacheWrite === undefined) merged.cacheWrite = merged.cacheMiss
      for (const field of RATE_FIELDS) {
        if (typeof merged[field] !== 'number') {
          throw new TypeError(`dsh-cost-meter-rmb: new rate ${JSON.stringify(key)} needs cacheRead, cacheMiss, and output`)
        }
      }
      table.set(key, {
        cacheRead: merged.cacheRead,
        cacheMiss: merged.cacheMiss,
        cacheWrite: merged.cacheWrite,
        output: merged.output,
      })
    }
  }

  let holidays
  if (config.holidays === undefined) {
    holidays = [...DEFAULT_HOLIDAYS]
  } else {
    if (!Array.isArray(config.holidays)) {
      throw new TypeError('dsh-cost-meter-rmb: config.holidays must be an array of YYYY-MM-DD dates')
    }
    for (const date of config.holidays) {
      if (!isDateString(date)) throw new TypeError(`dsh-cost-meter-rmb: invalid holiday date ${JSON.stringify(date)}`)
    }
    holidays = [...new Set(config.holidays)].sort()
  }

  /** @type {Map<string, {cacheRead:bigint,cacheMiss:bigint,cacheWrite:bigint,output:bigint}>} */
  const picoRates = new Map()
  const rateEntries = [...table.entries()].sort(([left], [right]) => left.localeCompare(right))
  for (const [key, rate] of rateEntries) {
    picoRates.set(key, {
      cacheRead: rateToPico(rate.cacheRead, `${key}.cacheRead`),
      cacheMiss: rateToPico(rate.cacheMiss, `${key}.cacheMiss`),
      cacheWrite: rateToPico(rate.cacheWrite, `${key}.cacheWrite`),
      output: rateToPico(rate.output, `${key}.output`),
    })
  }

  const signature = JSON.stringify({
    schema: 2,
    pricingVersion: PRICING_VERSION,
    mode,
    holidays: mode === 'auto' ? holidays : [],
    rates: rateEntries,
  })

  return Object.freeze({
    mode,
    pricingVersion: PRICING_VERSION,
    customRates: config.rates !== undefined && Object.keys(config.rates).length > 0,
    signature,
    picoRates,
    holidays: Object.freeze(holidays),
    holidaySet: new Set(holidays),
    peakRates: Object.freeze(Object.fromEntries(rateEntries.map(([key, rate]) => [key, Object.freeze({ ...rate })]))),
    formatter: new Intl.DateTimeFormat('en-CA', {
      timeZone: PRICING_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }),
  })
}

const WEEKDAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])

/**
 * Whether an instant falls in a published peak window: Beijing time, Monday
 * through Friday, excluding Chinese statutory holidays, 09:00–12:00 or
 * 14:00–18:00. Endpoints are half-open: 12:00 and 18:00 are off-peak.
 * @param {number} timestamp epoch milliseconds
 * @param {ReturnType<typeof resolvePricingConfig>} config
 */
export function isPeakClock(timestamp, config) {
  if (!Number.isFinite(timestamp)) return false
  const parts = config.formatter.formatToParts(new Date(timestamp))
  /** @type {Record<string, string>} */
  const fields = {}
  for (const part of parts) fields[part.type] = part.value
  if (!WEEKDAYS.has(fields.weekday)) return false
  const date = `${fields.year}-${fields.month}-${fields.day}`
  if (config.holidaySet.has(date)) return false
  const minutes = Number(fields.hour) * 60 + Number(fields.minute)
  return (minutes >= 9 * 60 && minutes < 12 * 60) || (minutes >= 14 * 60 && minutes < 18 * 60)
}

/**
 * Whether an instant is billed at the peak rates under the configured mode. A
 * forced mode never consults the clock. Unknown timestamps in auto mode are
 * treated as off-peak so a malformed clock can never inflate a displayed cost.
 * @param {number} timestamp epoch milliseconds
 * @param {ReturnType<typeof resolvePricingConfig>} config
 */
export function usesPeakRate(timestamp, config) {
  if (config.mode === 'peak') return true
  if (config.mode === 'off-peak') return false
  return isPeakClock(timestamp, config)
}

/**
 * Normalize provider-reported usage into the disjoint billing buckets this
 * package prices. Returns null when a required count is malformed.
 * @param {unknown} rawUsage
 */
export function normalizeUsage(rawUsage) {
  if (!isRecord(rawUsage)) return null
  const inputTokens = rawUsage.inputTokens
  const outputTokens = rawUsage.outputTokens
  const cacheReadTokens = rawUsage.cacheReadTokens === undefined ? 0 : rawUsage.cacheReadTokens
  const cacheWriteTokens = rawUsage.cacheWriteTokens === undefined ? 0 : rawUsage.cacheWriteTokens
  if (!isCount(inputTokens) || !isCount(outputTokens) || !isCount(cacheReadTokens) || !isCount(cacheWriteTokens)) return null
  return Object.freeze({
    uncachedInput: inputTokens,
    cacheRead: cacheReadTokens,
    cacheWrite: cacheWriteTokens,
    output: outputTokens,
  })
}

/** @param {unknown} route */
export function normalizeRoute(route) {
  if (!isRecord(route)) return null
  const { provider, model } = route
  if (typeof provider !== 'string' || provider.length === 0 || typeof model !== 'string' || model.length === 0) return null
  return Object.freeze({ provider, model })
}

/** @param {{uncachedInput:number,cacheRead:number,cacheWrite:number,output:number}|null|undefined} buckets */
export function bucketsEqual(left, right) {
  if (left === null || left === undefined || right === null || right === undefined) return false
  return left.uncachedInput === right.uncachedInput
    && left.cacheRead === right.cacheRead
    && left.cacheWrite === right.cacheWrite
    && left.output === right.output
}

/**
 * Price one normalized usage sample. Returns a decimal string of picoyuan,
 * whether the route has a configured price, and the actual billed period.
 * Off-peak is half the configured peak rate, rounded to the nearest picoyuan
 * only when a custom odd rate makes halving non-integral (far below the seven
 * displayed decimal places).
 * @param {{uncachedInput:number,cacheRead:number,cacheWrite:number,output:number}} usage
 * @param {{provider:string,model:string}|null} route
 * @param {number} timestamp
 * @param {ReturnType<typeof resolvePricingConfig>} config
 */
export function priceUsage(usage, route, timestamp, config) {
  const peak = usesPeakRate(timestamp, config)
  const period = peak ? 'peak' : 'off-peak'
  if (route === null) return { priced: false, pico: '0', period }
  const rate = config.picoRates.get(`${route.provider}/${route.model}`)
  if (rate === undefined) return { priced: false, pico: '0', period }
  const peakPico = BigInt(usage.uncachedInput) * rate.cacheMiss
    + BigInt(usage.cacheRead) * rate.cacheRead
    + BigInt(usage.cacheWrite) * rate.cacheWrite
    + BigInt(usage.output) * rate.output
  const pico = peak ? peakPico : (peakPico + 1n) / 2n
  return { priced: true, pico: pico.toString(), period }
}

/**
 * Format integer picoyuan as yuan with exactly seven decimal places, rounded
 * half up. Returns an em dash amount for malformed or negative input.
 * @param {string|number|bigint} picoValue
 */
export function formatYuan(picoValue) {
  let pico
  try {
    pico = typeof picoValue === 'bigint' ? picoValue : BigInt(picoValue)
  } catch {
    return '¥—'
  }
  if (pico < 0n) return '¥—'
  const displayUnits = (pico + PICO_PER_DISPLAY_UNIT / 2n) / PICO_PER_DISPLAY_UNIT
  const whole = displayUnits / DISPLAY_UNITS_PER_YUAN
  const fraction = (displayUnits % DISPLAY_UNITS_PER_YUAN).toString().padStart(7, '0')
  return `¥${whole.toString()}.${fraction}`
}

export { PICO_PER_YUAN, PICO_PER_DISPLAY_UNIT, DISPLAY_UNITS_PER_YUAN }
