# Conversation cost (CNY)

English | [简体中文](README.md)

A DeepSeek Harness plugin that shows the current conversation's estimated running cost in real time below the composer, and each completed turn's cost **to the right of the reply time**. All amounts are in Chinese yuan (CNY) and always show **exactly 7 decimal places**.

- **Session total**: `conversation.composer.dock` shows `本会话预估花费 ¥0.1234567` in Chinese and `Session est. cost ¥0.1234567` in English. It updates whenever a persisted model usage sample lands.
- **Per-turn cost**: `conversation.chat.assistant-actions` shows `本轮预估 ¥0.0123456` (`Turn est. ¥0.0123456` in English), summing every model step and retry attempt in that turn. It uses the host-provided slot and layout order to sit immediately to the right of the reply time. It shares the reply time's visibility rules: the latest reply that ends with an answer is normally always visible, while the tail row of older replies (time, cost, and action buttons) appears on hover or keyboard focus.
- **Period breakdown**: click an amount (or focus it and press Enter / Space) to expand the details. The panel shows the session's or turn's **actual spend during peak hours** and **actual spend during off-peak hours**, plus token counts and an unpriced-call notice. Click again to collapse. The session breakdown expands in the reading area below the composer. The per-turn breakdown is a top-level overlay anchored to the amount (mounted on `document.body` as a non-modal dialog), so the conversation scroller cannot clip it; when there is not enough room below, it flips above the amount. Opening a per-turn breakdown moves focus to the panel. Click outside or press Esc to close; Esc returns focus to the amount button.
- **Hover for pricing rules**: hovering over an amount shows the pricing rules (official or custom rates and the snapshot date) and pricing period in the native tooltip. These explanations no longer appear in the click-to-expand panel. UI text follows DSH's language setting (Simplified Chinese / English).
- On narrow screens or with larger fonts, text labels may ellipsize, but the amount and its `≥` lower-bound marker always remain visible. An unknown model is never treated as free: it is flagged, and only priced usage is included in the amount.

## How the cost is calculated

`Cost (CNY) = Σ token count × applicable rate (CNY per million tokens) / 1,000,000`

The Host prices each **provider-reported usage** sample in the Session log. Uncached input, cache-hit input, cache-write input, and output use their respective rates. `reasoningTokens` are already included in `outputTokens` and are not billed twice. For a final reply, the Host prefers the `assistant/message` event's `usage` field and falls back to the last usage sample in its stream, as it always does for `assistant/attempt`. Multiple model steps caused by tool calls inside one reply are priced separately and summed into that turn.

Within a turn, the latest usage sample for the same turn/step replaces the previous sample, and accumulation restarts after a retry begins. A failed or retried request is therefore included in actual spend whenever it reports usage. Every sample is assigned to the peak or off-peak bucket by its pricing period; replacing a sample also removes its amount from the old bucket. The two period amounts therefore sum to the total cost of the priced portion. Session switches, refreshes, and restarts replay cost from the persisted log; no in-memory state is required.

All amounts are stored and accumulated on the Host as integer **picoyuan** (1 CNY = 10¹² picoyuan), then rounded to 7 decimal places for display. This avoids cumulative floating-point error and keeps both per-turn and session totals at 7-place precision.

## Built-in rates (snapshot 2027-01-02)

Source: [DeepSeek API Docs — Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing/). The table lists **peak** prices in CNY per million tokens.

> Re-checked against the official pricing page on 2027-01-02: every CNY rate below is unchanged from the 2026-12-24 snapshot. Only the snapshot date and the billing-checkpoint configuration fingerprint were refreshed.

| Model | Cache-hit input | Cache-miss input | Output |
|---|---:|---:|---:|
| `deepseek-flash` (includes legacy names `deepseek-v4-flash`, `deepseek-v4-flash-vision-exp`) | 0.04 | 2.00 | 8.00 |
| `deepseek-v4-pro` | 0.30 | 9.00 | 27.00 |

The built-in rates apply to the official DeepSeek routes `deepseek-account/*` and `deepseek-official/*`.

- **Off-peak prices are half of the rates above.**
- Peak hours are **Monday through Friday, 09:00–12:00 and 14:00–18:00 Beijing time (Asia/Shanghai)**. All other hours, weekends, and Chinese public holidays are off-peak.
- The plugin bundles Chinese public holidays for 2026 and 2027 from the State Council General Office notices [国办发明电〔2025〕7号](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm) and [国办发明电〔2026〕10号](https://www.gov.cn/zhengce/content/202611/content_7085101.htm). A weekend made into a working day by the holiday adjustment schedule is still treated as a weekend and is therefore off-peak, because peak pricing applies only to Monday through Friday.
- In auto mode, the Host uses the timestamp of the logged usage event (usually when that reply/attempt ended) to decide the period. A request that crosses a period boundary may differ from the final bill.

## Important limitations

- **This is an estimate, not a bill.** It uses provider-reported token counts in the DSH persisted log and is intended only for budgeting, comparison, and trend observation. Final charges are determined by DeepSeek's billing and balance. This plugin does not query account balance or official invoices.
- **Only token charges for model inference are included.** Search/Fetch API charges, document parsing/OCR, speech, and other billed items are excluded, as are coupons, promotional credit, taxes, third-party gateway markups, or discounts.
- **Only official DeepSeek model prices are bundled.** Other providers/models, or new prices after a price change that have not been configured, show `≥` and "includes unpriced calls"; the amount covers only priced usage. An unknown model is never treated as free. Events with no reported usage cannot be estimated and are not guessed.
- **Summed per turn.** `Turn est.` sums every model call in a turn, including retry attempts; it does not price each tool call separately. Sub-sessions/subagents show their own cost in their own conversation and are not added again to the parent session total.
- **Turns without a final text reply.** Failed, interrupted, or tool-only turns with no final text reply still contribute to the session total, but they have no reply-time action row and therefore no per-turn estimate.
- **Keyboard focus order is limited by the host slot.** To place the per-turn reading immediately to the right of the reply time, the plugin uses CSS flex `order` inside the host-provided `assistant-actions` slot. DOM/keyboard Tab order is still determined by that slot (copy → cost → branch/actions) and differs slightly from the visual order. Moving focus order fully to the right of the time would require a new host slot positioned after the time.
- The plugin registers one pure fold projection and two UI slots. It makes no network requests, does not modify the Session log, uploads no data, and reads no credentials. Disabling or uninstalling the plugin removes the two cost displays; saved cost checkpoints do not affect other features.

## Optional configuration

The built-in rates and automatic period detection work with no configuration. To customize them, add `config` to the `dsh-cost-meter-rmb` row in your profile's `cordis.patch.yml` (this plugin does not register a settings form; edit the YAML directly):

```yaml
- id: dsh-cost-meter-rmb
  name: 'dsh-cost-meter-rmb'
  config:
    # auto: peak/off-peak by Beijing time; peak: always peak rates; off-peak: always off-peak rates
    mode: auto
    # Override or add model rates. Keys are "provider/model"; values are CNY per million tokens (peak rates).
    rates:
      'deepseek-account/deepseek-flash':
        cacheRead: 0.04
        cacheMiss: 2
        cacheWrite: 2
        output: 8
      # For a new provider route, cacheRead, cacheMiss, and output are required; cacheWrite defaults to cacheMiss.
      # some-provider/some-model: { cacheRead: 0.1, cacheMiss: 1, output: 4 }
    # Optional: replace the built-in public-holiday list completely (YYYY-MM-DD, used only in auto mode).
    # Include the built-in holidays here if you want to keep them alongside your own dates.
    # holidays: ['2026-12-25']
```

- `rates` merges into the built-in rate table. For an existing route, specify only the fields you want to override. A new route must provide `cacheRead`, `cacheMiss`, and `output`. If omitted, `cacheWrite` defaults to `cacheMiss`.
- Rates must be finite, non-negative numbers with at most 6 decimal places (precision: 1 picoyuan per token).
- After changing configuration or plugin code, reload/re-enable the row (or restart DSH) for the new rates to take effect. Old cost checkpoints are automatically replayed under the new configuration because the pricing fingerprint changed.
- If DeepSeek changes its prices, either override them through `rates` or update the built-in rates in `pricing.js` and update the snapshot date.

## Installation and location

The source lives in `dsh-cost-meter-rmb/` in the current workspace and is installed into the current `desktop` profile as `dsh-cost-meter-rmb` through DSH's plugin installation flow. Disable or uninstall it from the **Plugins** page.

## Development verification

- `node --test ../tests/cost-meter.test.mjs` (run from this directory) covers official rates, peak/off-peak boundaries and holidays, the actual peak/off-peak split, 7-decimal rounding, replacement and accumulation across retries, `messageId → Turn` mapping, placement next to the reply time, hover explanations, top-level panel positioning and bottom-edge flipping, Esc and outside-click closing, unpriced markers, checkpoint fingerprints, Host-to-Client rendering, and locale resources.
- `node --check index.js`, `node --check pricing.js`, and `node --check client.js` check syntax.
- Runtime dependencies are DSH `0.3.0-rc.5`'s `sessionProjections`, `slots`, and `locale` contracts. No additional npm dependencies or build step are required.
