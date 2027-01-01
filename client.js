window.__ModuleLoader__.load({
  id: 'dsh-cost-meter-rmb',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const createPortal = typeof ReactDOM.createPortal === 'function'
      ? ReactDOM.createPortal
      : ReactDOM.default.createPortal
    const h = React.createElement

    const NS = 'dsh-cost-meter-rmb'
    const COST_KEY = 'dshCostMeter'
    const PICO_PER_DISPLAY_UNIT = 100000n
    const DISPLAY_UNITS_PER_YUAN = 10000000n

    const zh = {
      'session.label': '本会话预估花费',
      'session.aria': '本会话预估花费 {cost}',
      'turn.label': '本轮预估',
      'turn.aria': '本轮预估花费 {cost}',
      'aria.partialSuffix': '，含未计价调用',
      'partial.badge': '含未计价调用',
      'detail.priceNote': '按 DeepSeek 官方 API 人民币价目估算（快照 {version}）',
      'detail.priceNoteCustom': '按已配置人民币价目估算，其余沿用 DeepSeek 官方价目快照 {version}',
      'detail.mode.auto': '计价时段：按北京时间自动判定高峰/空闲',
      'detail.mode.peak': '计价时段：固定按高峰价',
      'detail.mode.off-peak': '计价时段：固定按空闲价',
      'detail.usage': '用量：{usage}',
      'detail.peak': '高峰时段',
      'detail.offPeak': '非高峰时段',
      'detail.noUsage': '尚无计费用量',
      'detail.cacheMiss': '缓存未命中输入 {tokens} tokens',
      'detail.cacheRead': '缓存命中输入 {tokens} tokens',
      'detail.cacheWrite': '缓存写入 {tokens} tokens',
      'detail.output': '输出 {tokens} tokens',
      'detail.unpriced': '{count} 次调用有用量但未配置单价，金额仅含已定价部分。',
    }

    const en = {
      'session.label': 'Session est. cost',
      'session.aria': 'Estimated cost of this session: {cost}',
      'turn.label': 'Turn est.',
      'turn.aria': 'Estimated cost of this turn: {cost}',
      'aria.partialSuffix': ', includes unpriced calls',
      'partial.badge': 'Includes unpriced calls',
      'detail.priceNote': "Estimated from DeepSeek's published CNY API list prices (snapshot {version})",
      'detail.priceNoteCustom': "Estimated from configured CNY rates; other rates use DeepSeek's published list-price snapshot {version}",
      'detail.mode.auto': 'Pricing period: peak or off-peak, determined automatically in Beijing time',
      'detail.mode.peak': 'Pricing period: peak rates',
      'detail.mode.off-peak': 'Pricing period: off-peak rates',
      'detail.usage': 'Usage: {usage}',
      'detail.peak': 'Peak hours',
      'detail.offPeak': 'Off-peak hours',
      'detail.noUsage': 'No billable usage yet',
      'detail.cacheMiss': 'Uncached input {tokens} tokens',
      'detail.cacheRead': 'Cache-hit input {tokens} tokens',
      'detail.cacheWrite': 'Cache-write input {tokens} tokens',
      'detail.output': 'Output {tokens} tokens',
      'detail.unpriced': '{count} call(s) reported usage without a configured price; the amount covers only priced calls.',
    }

    const COLORS = {
      primary: 'var(--dsw-alias-label-primary)',
      secondary: 'var(--dsw-alias-label-secondary)',
      panel: 'var(--dsw-alias-bg-layer-1)',
      border: 'var(--dsw-alias-border-l1)',
    }

    const TEXT_STYLE = {
      fontSize: 'calc(var(--dsh-content-font-size-secondary, 13px) - 1px)',
      lineHeight: 'calc(20px + var(--dsh-content-font-delta-secondary, 0px))',
      fontVariantNumeric: 'tabular-nums',
    }

    // Component-local interaction styles live on the plugin's own fiber and
    // are removed on unload. Colors come only from the host theme tokens.
    const STYLES = [
      '[data-dsh-cost-meter-rmb] > details > summary, [data-dsh-cost-meter-rmb] > button[data-dsh-cost-trigger] { list-style: none; border-radius: var(--dsw-radius-sm, 6px); color: var(--dsw-alias-label-secondary); }',
      '[data-dsh-cost-meter-rmb] > details > summary::-webkit-details-marker { display: none; }',
      '[data-dsh-cost-meter-rmb] > button[data-dsh-cost-trigger] { border: 0; background: transparent; }',
      '[data-dsh-cost-meter-rmb] > details > summary:hover, [data-dsh-cost-meter-rmb] > button[data-dsh-cost-trigger]:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-primary); }',
      '[data-dsh-cost-meter-rmb] > details > summary:focus-visible, [data-dsh-cost-meter-rmb] > button[data-dsh-cost-trigger]:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }',
      '[data-dsh-cost-details][role="dialog"]:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }',
      '[data-dsh-cost-meter-rmb] [data-dsh-cost-chevron] { transition: transform 120ms ease; }',
      '[data-dsh-cost-meter-rmb] > details[open] > summary [data-dsh-cost-chevron], [data-dsh-cost-meter-rmb] > button[data-dsh-cost-trigger][aria-expanded="true"] [data-dsh-cost-chevron] { transform: rotate(180deg); }',
      '@media (prefers-reduced-motion: reduce) { [data-dsh-cost-meter-rmb] [data-dsh-cost-chevron] { transition: none; } }',
    ].join('\n')

    /** Format host-computed integer picoyuan as yuan with exactly seven decimals. */
    function formatYuan(picoText) {
      let pico
      try {
        pico = BigInt(picoText)
      } catch {
        return '¥—'
      }
      if (pico < 0n) return '¥—'
      const displayUnits = (pico + PICO_PER_DISPLAY_UNIT / 2n) / PICO_PER_DISPLAY_UNIT
      const whole = displayUnits / DISPLAY_UNITS_PER_YUAN
      const fraction = (displayUnits % DISPLAY_UNITS_PER_YUAN).toString().padStart(7, '0')
      return '¥' + whole.toString() + '.' + fraction
    }

    function formatCount(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
      return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    function tokenSummary(tokens, t) {
      const value = tokens !== null && typeof tokens === 'object' ? tokens : {}
      const parts = []
      if ((value.uncachedInput || 0) > 0) parts.push(t('detail.cacheMiss', { tokens: formatCount(value.uncachedInput) }))
      if ((value.cacheRead || 0) > 0) parts.push(t('detail.cacheRead', { tokens: formatCount(value.cacheRead) }))
      if ((value.cacheWrite || 0) > 0) parts.push(t('detail.cacheWrite', { tokens: formatCount(value.cacheWrite) }))
      if ((value.output || 0) > 0) parts.push(t('detail.output', { tokens: formatCount(value.output) }))
      return parts.length === 0 ? t('detail.noUsage') : parts.join(' · ')
    }

    function priceNote(t, cost) {
      return t(cost.customRates === true ? 'detail.priceNoteCustom' : 'detail.priceNote', { version: cost.pricingVersion })
    }

    function detailsTitle(t, cost, entry, tokens) {
      const lines = [
        priceNote(t, cost),
        t('detail.mode.' + cost.mode),
        t('detail.usage', { usage: tokenSummary(tokens, t) }),
      ]
      if (entry.unpriced > 0) lines.push(t('detail.unpriced', { count: entry.unpriced }))
      return lines.join('\n')
    }

    function CostIcon({ size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block', flex: 'none' },
      },
        h('circle', { cx: 8, cy: 8, r: 6.25, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', {
          d: 'M5.3 4.9 8 7.9l2.7-3M8 7.9v4M5.4 8.4h5.2M5.4 10.3h5.2',
          stroke: 'currentColor',
          strokeWidth: 1.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function ChevronIcon() {
      return h('svg', {
        width: 12,
        height: 12,
        viewBox: '0 0 12 12',
        fill: 'none',
        'aria-hidden': true,
        'data-dsh-cost-chevron': '',
        style: { display: 'block', flex: 'none', opacity: 0.75 },
      }, h('path', {
        d: 'M2.5 4.25 6 7.75l3.5-3.5',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    const ELLIPSIS_STYLE = {
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    }

    function SummaryContent({ label, display, partial, t }) {
      return [
        h(CostIcon, { key: 'icon', size: 14 }),
        // The label and optional badge may ellipsize on narrow composers; the
        // icon, amount, and its "≥" lower-bound marker never shrink away.
        h('span', { key: 'label', style: ELLIPSIS_STYLE }, label),
        h('span', {
          key: 'amount',
          style: { flex: 'none', color: COLORS.primary, fontWeight: 500, whiteSpace: 'nowrap' },
        }, display),
        partial
          ? h('span', { key: 'badge', style: { ...ELLIPSIS_STYLE, color: COLORS.secondary, fontWeight: 500 } }, t('partial.badge'))
          : null,
        h('span', { key: 'chevron', style: { display: 'inline-flex', flex: 'none' } }, h(ChevronIcon)),
      ]
    }

    const TRIGGER_LAYOUT_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '5px',
      minWidth: 0,
      maxWidth: '100%',
      boxSizing: 'border-box',
      cursor: 'pointer',
      fontFamily: 'inherit',
      fontSize: TEXT_STYLE.fontSize,
      lineHeight: TEXT_STYLE.lineHeight,
      fontVariantNumeric: 'tabular-nums',
      fontWeight: 'inherit',
      textAlign: 'left',
    }

    function PeriodRow({ label, pico, period, partial, t }) {
      return h('div', {
        'data-dsh-cost-period': period,
        'data-cost-pico': pico,
        style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px' },
      },
        h('span', null, t(label)),
        h('span', { style: { color: COLORS.primary, fontWeight: 500, whiteSpace: 'nowrap' } },
          (partial ? '≥ ' : '') + formatYuan(pico)),
      )
    }

    function DetailsPanel({ t, entry, tokens, floating, position, panelRef, panelId, dialogLabel }) {
      const partial = entry.unpriced > 0
      const placement = floating === true
        ? {
            position: 'fixed',
            top: position === null || position === undefined ? 0 : position.top,
            left: position === null || position === undefined ? 0 : position.left,
            width: 'min(320px, calc(100vw - 32px))',
            maxWidth: 'none',
            marginTop: 0,
            zIndex: 10000,
            maxHeight: 'calc(100vh - 32px)',
            overflowY: 'auto',
            visibility: position === null || position === undefined ? 'hidden' : 'visible',
          }
        : { width: '320px', maxWidth: '100%', marginTop: '6px' }
      return h('div', {
        ref: panelRef,
        'data-dsh-cost-details': '',
        'data-cost-floating': floating === true ? '' : undefined,
        ...(floating === true ? { id: panelId, role: 'dialog', 'aria-label': dialogLabel, tabIndex: -1 } : {}),
        style: {
          ...placement,
          boxSizing: 'border-box',
          padding: '8px 10px',
          borderRadius: '8px',
          border: '1px solid ' + COLORS.border,
          background: COLORS.panel,
          color: COLORS.secondary,
          fontSize: '12px',
          lineHeight: '18px',
          fontWeight: 400,
          fontVariantNumeric: 'normal',
          whiteSpace: 'normal',
          overflowWrap: 'anywhere',
          textAlign: 'left',
          cursor: 'default',
        },
      },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h(PeriodRow, { label: 'detail.peak', pico: entry.peakPico ?? '0', period: 'peak', partial, t }),
          h(PeriodRow, { label: 'detail.offPeak', pico: entry.offPeakPico ?? '0', period: 'off-peak', partial, t }),
        ),
        h('div', { style: { marginTop: '6px' } }, t('detail.usage', { usage: tokenSummary(tokens, t) })),
        partial ? h('div', { style: { marginTop: '2px' } }, t('detail.unpriced', { count: entry.unpriced })) : null,
      )
    }

    function SessionCost({ useProjection, t }) {
      const cost = useProjection(COST_KEY)
      if (cost === undefined || cost === null) return null
      const amount = formatYuan(cost.totalPico)
      const partial = cost.unpriced > 0
      const display = (partial ? '≥ ' : '') + amount
      const title = detailsTitle(t, cost, cost, cost.tokens)
      const ariaLabel = t('session.aria', { cost: display }) + (partial ? t('aria.partialSuffix') : '')
      return h('div', {
        'data-dsh-cost-meter-rmb': 'session',
        'data-cost-pico': cost.totalPico,
        style: {
          ...TEXT_STYLE,
          display: 'inline-flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          flex: '0 1 auto',
          minWidth: 0,
          maxWidth: '100%',
        },
      },
        h('details', { style: { display: 'block', width: 'fit-content', minWidth: 0, maxWidth: '100%' } },
          h('summary', {
            title,
            'aria-label': ariaLabel,
            style: {
              ...TRIGGER_LAYOUT_STYLE,
              padding: '1px 8px',
            },
          }, h(SummaryContent, { label: t('session.label'), display, partial, t })),
          h(DetailsPanel, { t, entry: cost, tokens: cost.tokens }),
        ),
      )
    }

    function TurnCost({ messageId, useProjection, t }) {
      const cost = useProjection(COST_KEY)
      const [open, setOpen] = React.useState(false)
      const [position, setPosition] = React.useState(null)
      const triggerRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const focusedForOpen = React.useRef(false)
      const generatedId = React.useId()
      const panelId = 'dsh-cost-meter-rmb-turn-' + String(generatedId).replace(/[^a-zA-Z0-9_-]/g, '')

      // The floating panel is portaled to document.body so ChatView's
      // overflow-y: clip and the hover-faded actions row cannot hide it.
      // Viewport coordinates keep it attached to the trigger while open and
      // flip it above the trigger when there is not enough space below.
      React.useLayoutEffect(() => {
        if (!open) return undefined
        const update = () => {
          const trigger = triggerRef.current
          const panel = panelRef.current
          if (trigger === null || panel === null) return
          const rect = trigger.getBoundingClientRect()
          const viewportWidth = window.innerWidth
          const viewportHeight = window.innerHeight
          const margin = 16
          const gap = 6
          const width = panel.offsetWidth || Math.min(320, viewportWidth - 32)
          const height = panel.offsetHeight || 0
          let left = rect.right - width
          left = Math.max(margin, Math.min(left, viewportWidth - width - margin))
          let top = rect.bottom + gap
          if (top + height > viewportHeight - margin) {
            const above = rect.top - gap - height
            top = above >= margin
              ? above
              : Math.max(margin, Math.min(top, viewportHeight - height - margin))
          }
          setPosition(current => current !== null
            && Math.abs(current.top - top) < 0.5
            && Math.abs(current.left - left) < 0.5
            ? current
            : { top, left })
        }
        update()
        window.addEventListener('resize', update)
        window.addEventListener('scroll', update, true)
        return () => {
          window.removeEventListener('resize', update)
          window.removeEventListener('scroll', update, true)
        }
      }, [open])

      React.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          const trigger = triggerRef.current
          const panel = panelRef.current
          if (trigger !== null && trigger.contains(event.target)) return
          if (panel !== null && panel.contains(event.target)) return
          setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          setOpen(false)
          if (triggerRef.current !== null && typeof triggerRef.current.focus === 'function') {
            triggerRef.current.focus()
          }
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [open])

      React.useEffect(() => {
        if (!open) {
          focusedForOpen.current = false
          return
        }
        if (position === null || focusedForOpen.current) return
        const panel = panelRef.current
        if (panel === null || typeof panel.focus !== 'function') return
        focusedForOpen.current = true
        panel.focus({ preventScroll: true })
      }, [open, position])

      if (cost === undefined || cost === null
        || cost.turns === null || typeof cost.turns !== 'object'
        || cost.messageTurns === null || typeof cost.messageTurns !== 'object') return null
      const turnNumber = cost.messageTurns[String(messageId)]
      if (typeof turnNumber !== 'number' || !Number.isFinite(turnNumber)) return null
      const entry = cost.turns[String(turnNumber)]
      if (entry === undefined) return null
      const amount = formatYuan(entry.pico)
      const partial = entry.unpriced > 0
      const display = (partial ? '≥ ' : '') + amount
      const title = detailsTitle(t, cost, entry, entry.tokens)
      const ariaLabel = t('turn.aria', { cost: display }) + (partial ? t('aria.partialSuffix') : '')
      return h('div', {
        'data-dsh-cost-meter-rmb': 'turn',
        'data-turn': String(turnNumber),
        'data-message-id': String(messageId),
        'data-cost-pico': entry.pico,
        style: {
          ...TEXT_STYLE,
          // The slot renders inside the reply's flex actions row. Host
          // anchors use display:contents, so order:1 places this reading after
          // the sibling clock instead of between the copy and branch buttons.
          order: 1,
          display: 'inline-flex',
          alignItems: 'center',
          flex: '0 1 auto',
          minWidth: 0,
          maxWidth: '100%',
        },
      },
        h('button', {
          type: 'button',
          ref: triggerRef,
          'data-dsh-cost-trigger': '',
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          'aria-controls': open ? panelId : undefined,
          'aria-label': ariaLabel,
          title,
          onClick: () => { setOpen(value => !value) },
          style: { ...TRIGGER_LAYOUT_STYLE, padding: '1px 4px', flex: '0 1 auto' },
        }, h(SummaryContent, { label: t('turn.label'), display, partial, t })),
        open
          ? createPortal(
              h(DetailsPanel, { t, entry, tokens: entry.tokens, floating: true, position, panelRef, panelId, dialogLabel: ariaLabel }),
              document.body,
            )
          : null,
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-dsh-cost-meter-rmb-style', '')
          style.textContent = STYLES
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'dsh-cost-meter-rmb: styles')
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-cost-meter-rmb: dictionaries')
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'dsh-cost-meter-rmb',
          order: 2,
          locale: NS,
        }, SessionCost))
        ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
          name: 'conversation.chat.assistant-actions',
          id: 'dsh-cost-meter-rmb',
          order: 100,
          locale: NS,
        }, TurnCost))
      },
    }
  },
})
