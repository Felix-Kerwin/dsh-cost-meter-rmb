/**
 * Host half of the conversation cost meter.
 *
 * Registers the `dshCostMeter` session projection: a pure fold over the durable
 * Session log that prices every provider-reported usage sample. The same fold
 * supplies the whole-session running total and the per-Turn totals; the Client
 * half only formats the already-computed integers. No network request, DOM
 * access, or mutable per-session cache lives here.
 */

import {
  bucketsEqual,
  normalizeRoute,
  normalizeUsage,
  priceUsage,
  resolvePricingConfig,
} from './pricing.js'

export const name = 'dsh-cost-meter-rmb'
export const inject = ['sessionProjections']

/** Session projection key read by the Client through useProjection. */
export const COST_PROJECTION_KEY = 'dshCostMeter'
/** Bump when the fold state shape or semantics change. */
export const STATE_VERSION = 2
/** Display currency and decimal places carried in every wire view. */
export const CURRENCY = 'CNY'
export const DISPLAY_PRECISION = 7

const TOKEN_FIELDS = ['uncachedInput', 'cacheRead', 'cacheWrite', 'output']
const ZERO_TOKENS = Object.freeze({ uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 0 })

function zeroTokens() {
  return { ...ZERO_TOKENS }
}

function sameRoute(left, right) {
  return left !== null && right !== null && left.provider === right.provider && left.model === right.model
}

function plainRoute(route) {
  return route === null ? null : { provider: route.provider, model: route.model }
}

function initialState(signature) {
  return {
    signature,
    totalPico: '0',
    peakPico: '0',
    offPeakPico: '0',
    unpriced: 0,
    tokens: zeroTokens(),
    turns: {},
    messageTurns: {},
    last: null,
    route: null,
  }
}

function withRoute(state, route) {
  const normalized = normalizeRoute(route)
  if (normalized === null || sameRoute(state.route, normalized)) return state
  return { ...state, route: plainRoute(normalized) }
}

/** Remember which Turn owns the finalized assistant message shown by the Client. */
function withMessageTurn(state, event) {
  const id = event.data?.message?.id
  const turn = event.data?.turn
  if (typeof id !== 'string' || id.length === 0 || !isCount(turn)) return state
  const messageTurns = state.messageTurns ?? {}
  if (messageTurns[id] === turn) return state
  return { ...state, messageTurns: { ...messageTurns, [id]: turn } }
}

function adjustTokens(base, previous, next) {
  const result = {}
  for (const field of TOKEN_FIELDS) {
    result[field] = base[field] - (previous === null ? 0 : previous.buckets[field]) + next.buckets[field]
  }
  return result
}

/**
 * Fold one normalized usage sample into the totals. `previous` is the current
 * sample for the same Turn/step when this event replaces it (the first sample
 * or a later snapshot of one attempt); a retry clears that slot first so each
 * billed attempt is counted once.
 */
function applySample(state, event, usage, route, config) {
  const turn = event.data.turn
  const step = event.data.step
  const previous = state.last !== null && state.last.turn === turn && state.last.step === step
    ? state.last
    : null
  const provider = route === null ? '' : route.provider
  const model = route === null ? '' : route.model

  const quote = priceUsage(usage, route, event.time, config)
  const next = {
    turn,
    step,
    buckets: usage,
    provider,
    model,
    priced: quote.priced,
    pico: quote.pico,
    period: quote.period,
  }

  if (previous !== null
    && previous.provider === provider
    && previous.model === model
    && previous.priced === next.priced
    && previous.pico === next.pico
    && previous.period === next.period
    && bucketsEqual(previous.buckets, usage)) {
    return state
  }

  const previousPico = previous === null ? 0n : BigInt(previous.pico)
  const nextPico = BigInt(next.pico)
  const totalPico = BigInt(state.totalPico) - previousPico + nextPico
  const previousPeakPico = previous !== null && previous.period === 'peak' ? previousPico : 0n
  const previousOffPeakPico = previous !== null && previous.period === 'off-peak' ? previousPico : 0n
  const nextPeakPico = next.period === 'peak' ? nextPico : 0n
  const nextOffPeakPico = next.period === 'off-peak' ? nextPico : 0n
  const peakPico = BigInt(state.peakPico ?? '0') - previousPeakPico + nextPeakPico
  const offPeakPico = BigInt(state.offPeakPico ?? '0') - previousOffPeakPico + nextOffPeakPico
  const totalTokens = adjustTokens(state.tokens, previous, next)
  const totalUnpriced = state.unpriced
    - (previous !== null && !previous.priced ? 1 : 0)
    + (next.priced ? 0 : 1)

  const turnKey = String(turn)
  const hadTurn = Object.hasOwn(state.turns, turnKey)
  const oldTurn = hadTurn
    ? state.turns[turnKey]
    : { pico: '0', peakPico: '0', offPeakPico: '0', unpriced: 0, calls: 0, tokens: zeroTokens() }
  const nextTurn = {
    pico: (BigInt(oldTurn.pico) - previousPico + nextPico).toString(),
    peakPico: (BigInt(oldTurn.peakPico ?? '0') - previousPeakPico + nextPeakPico).toString(),
    offPeakPico: (BigInt(oldTurn.offPeakPico ?? '0') - previousOffPeakPico + nextOffPeakPico).toString(),
    unpriced: oldTurn.unpriced
      - (previous !== null && !previous.priced ? 1 : 0)
      + (next.priced ? 0 : 1),
    calls: oldTurn.calls - (previous === null ? 0 : 1) + 1,
    tokens: adjustTokens(oldTurn.tokens, previous, next),
  }
  const turns = { ...state.turns, [turnKey]: nextTurn }
  const routeForState = provider === '' || model === '' ? state.route : { provider, model }
  return {
    ...state,
    totalPico: totalPico.toString(),
    peakPico: peakPico.toString(),
    offPeakPico: offPeakPico.toString(),
    unpriced: totalUnpriced,
    tokens: totalTokens,
    turns,
    last: next,
    route: routeForState,
  }
}

/** Last provider usage sample retained in a durable assistant stream. */
function lastStreamUsage(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index]
    if (record !== null && typeof record === 'object'
      && record.type === 'chunk'
      && record.chunk !== null && typeof record.chunk === 'object'
      && record.chunk.type === 'usage') {
      return record.chunk.usage
    }
  }
  return undefined
}

function sampleFromEvent(event) {
  const data = event.data
  if (data === null || typeof data !== 'object') return undefined
  if (event.type === 'assistant/message') {
    return data.usage !== undefined ? data.usage : lastStreamUsage(data.stream)
  }
  return lastStreamUsage(data.stream)
}

/** Pure fold used by the Session projection registry. */
export function applyCostEvent(state, event, config) {
  switch (event.type) {
    case 'request/header':
      return withRoute(state, event.data?.header?.config)
    case 'request/context':
      return withRoute(state, event.data)
    case 'llm/retry-started': {
      const data = event.data
      if (state.last !== null && state.last.turn === data?.turn && state.last.step === data?.step) {
        return { ...state, last: null }
      }
      return state
    }
    case 'assistant/message': {
      const declared = normalizeRoute(event.data?.message?.source)
      const routed = declared === null ? state : withRoute(state, declared)
      const base = withMessageTurn(routed, event)
      const route = declared ?? normalizeRoute(state.route)
      const usage = normalizeUsage(sampleFromEvent(event))
      if (usage === null) return base
      return applySample(base, event, usage, route, config)
    }
    case 'assistant/attempt': {
      const usage = normalizeUsage(sampleFromEvent(event))
      if (usage === null) return state
      return applySample(state, event, usage, normalizeRoute(state.route), config)
    }
    default:
      return state
  }
}

function assertState(condition, message) {
  if (!condition) throw new TypeError(`dsh-cost-meter-rmb: invalid checkpoint: ${message}`)
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isPico(value) {
  return typeof value === 'string' && /^\d+$/.test(value)
}

function validateBuckets(value, path) {
  assertState(isRecord(value), `${path} must be an object`)
  for (const field of TOKEN_FIELDS) assertState(isCount(value[field]), `${path}.${field} must be a non-negative integer`)
}

function validateRoute(value, path) {
  if (value === null) return
  assertState(isRecord(value), `${path} must be an object or null`)
  assertState(typeof value.provider === 'string' && typeof value.model === 'string', `${path} must carry provider and model strings`)
}

function validateMessageTurns(value, path) {
  assertState(isRecord(value), `${path} must be an object`)
  for (const [id, turn] of Object.entries(value)) {
    assertState(id.length > 0, `${path} keys must be non-empty message ids`)
    assertState(isCount(turn), `${path}.${id} must be a non-negative turn number`)
  }
}

function parseState(value, expectedSignature) {
  assertState(isRecord(value), 'state must be an object')
  assertState(value.signature === expectedSignature, 'pricing configuration changed')
  assertState(isPico(value.totalPico), 'totalPico must be a non-negative integer string')
  assertState(isPico(value.peakPico), 'peakPico must be a non-negative integer string')
  assertState(isPico(value.offPeakPico), 'offPeakPico must be a non-negative integer string')
  assertState(isCount(value.unpriced), 'unpriced must be a non-negative integer')
  validateBuckets(value.tokens, 'tokens')
  validateRoute(value.route, 'route')
  validateMessageTurns(value.messageTurns, 'messageTurns')
  assertState(isRecord(value.turns), 'turns must be an object')
  for (const [key, turn] of Object.entries(value.turns)) {
    assertState(/^\d+$/.test(key), 'turn keys must be numeric')
    assertState(isRecord(turn), `turns.${key} must be an object`)
    assertState(isPico(turn.pico), `turns.${key}.pico must be a non-negative integer string`)
    assertState(isPico(turn.peakPico), `turns.${key}.peakPico must be a non-negative integer string`)
    assertState(isPico(turn.offPeakPico), `turns.${key}.offPeakPico must be a non-negative integer string`)
    assertState(isCount(turn.unpriced), `turns.${key}.unpriced must be a non-negative integer`)
    assertState(isCount(turn.calls), `turns.${key}.calls must be a non-negative integer`)
    validateBuckets(turn.tokens, `turns.${key}.tokens`)
  }
  if (value.last !== null) {
    assertState(isRecord(value.last), 'last must be an object or null')
    assertState(isCount(value.last.turn), 'last.turn must be a non-negative integer')
    assertState(isCount(value.last.step), 'last.step must be a non-negative integer')
    validateBuckets(value.last.buckets, 'last.buckets')
    assertState(typeof value.last.provider === 'string' && typeof value.last.model === 'string', 'last route attribution must be strings')
    assertState(typeof value.last.priced === 'boolean', 'last.priced must be a boolean')
    assertState(isPico(value.last.pico), 'last.pico must be a non-negative integer string')
    assertState(value.last.period === 'peak' || value.last.period === 'off-peak', 'last.period must be peak or off-peak')
  }
  return value
}

function parseView(value) {
  assertState(isRecord(value), 'view must be an object')
  assertState(value.currency === CURRENCY, 'view.currency must be CNY')
  assertState(value.precision === DISPLAY_PRECISION, 'view.precision must be 7')
  assertState(typeof value.customRates === 'boolean', 'view.customRates must be a boolean')
  assertState(isPico(value.totalPico), 'view.totalPico must be a non-negative integer string')
  assertState(isPico(value.peakPico), 'view.peakPico must be a non-negative integer string')
  assertState(isPico(value.offPeakPico), 'view.offPeakPico must be a non-negative integer string')
  assertState(isCount(value.unpriced), 'view.unpriced must be a non-negative integer')
  validateBuckets(value.tokens, 'view.tokens')
  validateMessageTurns(value.messageTurns, 'view.messageTurns')
  assertState(value.mode === 'auto' || value.mode === 'peak' || value.mode === 'off-peak', 'view.mode is invalid')
  assertState(typeof value.pricingVersion === 'string' && value.pricingVersion.length > 0, 'view.pricingVersion is missing')
  assertState(isRecord(value.turns), 'view.turns must be an object')
  for (const [key, turn] of Object.entries(value.turns)) {
    assertState(/^\d+$/.test(key), 'view turn keys must be numeric')
    assertState(isRecord(turn), `view.turns.${key} must be an object`)
    assertState(isPico(turn.pico), `view.turns.${key}.pico must be a non-negative integer string`)
    assertState(isPico(turn.peakPico), `view.turns.${key}.peakPico must be a non-negative integer string`)
    assertState(isPico(turn.offPeakPico), `view.turns.${key}.offPeakPico must be a non-negative integer string`)
    assertState(isCount(turn.unpriced), `view.turns.${key}.unpriced must be a non-negative integer`)
    assertState(isCount(turn.calls), `view.turns.${key}.calls must be a non-negative integer`)
    validateBuckets(turn.tokens, `view.turns.${key}.tokens`)
  }
  return value
}

/**
 * Build the Session projection definition. Exported separately from apply so
 * the pure fold can be tested without the DSH runtime.
 * @param {unknown} rawConfig
 */
export function createCostProjection(rawConfig) {
  const config = resolvePricingConfig(rawConfig)
  const views = new WeakMap()
  return {
    key: COST_PROJECTION_KEY,
    stateVersion: STATE_VERSION,
    stateSchema: {
      parse(value) {
        return parseState(value, config.signature)
      },
    },
    init() {
      return initialState(config.signature)
    },
    apply(state, event) {
      return applyCostEvent(state, event, config)
    },
    wire: {
      viewSchema: {
        parse(value) {
          return parseView(value)
        },
      },
      view(state) {
        let value = views.get(state)
        if (value === undefined) {
          value = Object.freeze({
            currency: CURRENCY,
            precision: DISPLAY_PRECISION,
            customRates: config.customRates === true,
            totalPico: state.totalPico,
            peakPico: state.peakPico,
            offPeakPico: state.offPeakPico,
            unpriced: state.unpriced,
            tokens: state.tokens,
            turns: state.turns,
            messageTurns: state.messageTurns,
            mode: config.mode,
            pricingVersion: config.pricingVersion,
          })
          views.set(state, value)
        }
        return value
      },
      summary: false,
    },
  }
}

/**
 * Register the cost projection as an effect on this plugin's fiber.
 * @param {any} ctx Host plugin context carrying sessionProjections.
 * @param {unknown} config Optional row config.
 */
export async function apply(ctx, config) {
  await ctx.sessionProjections.register(createCostProjection(config))
}
