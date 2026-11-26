# BreatheWise — Urban Air Quality Assistant

A GenAI-powered assistant that helps families and communities get through **severe winter smog and urban air pollution**. It combines **live air-quality data** with a **transparent rule engine** and **Google Gemini** to suggest low-emission daily routines, indoor air hacks and sustainable alternatives tailored to each person's location and lifestyle, and it explains the direct impact of every choice.

> **Chosen vertical:** [Challenge 6] Urban Air Quality Assistant (PromptWars Virtual)

---

## What it does

1. **Takes your context:** city (or device location), age group, health conditions, commute mode and distance, exercise habit, cooking fuel, heating and whether you own an air purifier.
2. **Fetches live data:** current US AQI, PM2.5, PM10, NO₂, O₃, SO₂ and CO, plus a 48-hour hourly forecast, from Open-Meteo (Copernicus CAMS). No API key is needed for this data.
3. **Decides with a rule engine** (`src/services/recommendations.js`):
   - **Personal risk:** the AQI band, raised one level for sensitive groups (children, seniors, asthma/COPD, heart disease, pregnancy, allergies).
   - **Cleanest outdoor windows:** a sliding window over the next 24 h of forecast. It only looks at daytime hours (06:00–22:00) and picks the lowest-AQI blocks that don't overlap.
   - **Low-emission daily routine:** moves workouts indoors or into cleaner hours, gives commute protection matched to your transport mode, suggests when to ventilate and when to run errands, and adds condition-specific advice.
   - **Indoor air hacks:** purifier placement or a DIY box-fan filter, sealing the home, cooking and heating fuel fixes, and cutting indoor smoke sources.
   - **Sustainable swaps with quantified impact:** weekly and yearly CO₂ and exhaust PM2.5 saved by changing transport mode, carpooling or working from home, plus clean cooking fuel and no open burning.
4. **Explains it with Gemini** (`src/services/assistant.js`): Gemini gets the live facts and the rule engine's candidate actions. It returns a structured JSON brief with a summary, the top 3–4 priorities for this person and why each one matters. A follow-up **"Ask BreatheWise"** chat answers free-form questions using the same context.
5. **Degrades gracefully:** if Gemini is not configured, rate-limited or returns invalid output, a deterministic rule-based brief is shown instead, so the app always works.

```
Browser (vanilla JS, accessible UI)
   │  POST /api/plan  { location, profile }
   ▼
Express API ── validation ──► AirQualityService ──► Open-Meteo geocoding + air-quality (cached)
   │                                    │
   │                          Rule engine (buildPlan) ── risk, clean windows, routine, hacks, swaps + CO₂ maths
   │                                    │
   └──────────────────────► Assistant (Gemini, JSON schema) ──► fallback narrative on any failure
```

## Approach and logic

- **The LLM explains, the code decides.** All safety-relevant decisions (risk levels, when to go outside, mask and medical prompts) come from deterministic, unit-tested rules. Gemini only ranks and explains actions the rule engine has already produced, using facts it is given. This prevents hallucinated AQI numbers or unsafe advice and keeps behaviour testable.
- **Context-aware decisions.** The same AQI produces different plans for a healthy adult cyclist, a car commuter, a child with asthma or a family cooking on biomass.
- **Impact is explicit.** Every recommendation has a plain-language `impact` line, and transport swaps are quantified in kg CO₂ and g PM2.5 per week (plus a tree-equivalent).

### Emission factors (assumptions)

| Mode | kg CO₂ / passenger-km | g exhaust PM2.5 / passenger-km |
|------|----|----|
| Car | 0.17 | 0.030 |
| Motorbike / scooter | 0.08 | 0.020 |
| Auto-rickshaw / taxi | 0.10 | 0.025 |
| Bus | 0.05 | 0.008 |
| Metro / rail | 0.03 | 0.001 |
| Bicycle / walk / WFH | 0 | 0 |

These are rounded mid-range figures for typical South Asian urban fleets, taken from commonly published transport emission factors. They are meant for comparing options, not for exact accounting. Other assumptions: 5 commuting days a week, 48 working weeks a year, a round trip of 2 × the one-way distance, and one tree absorbing about 21 kg CO₂ a year.

### Other assumptions

- AQI uses the **US EPA scale** (0–500) as returned by Open-Meteo's `us_aqi`.
- "Sensitive group" follows EPA/WHO guidance: children, older adults, people with lung or heart disease, and pregnant people.
- Forecast times are in the **location's local timezone** (`timezone=auto`).
- Advice is general wellbeing guidance, **not medical advice**. Users with serious symptoms are told to seek care.

## Google services used

- **Gemini API** (`gemini-3.5-flash-lite` for fast, low-cost responses, falling back to `gemini-3.8-flash`): structured JSON output (`responseSchema`) for the personalised brief, plain text for the chat. If a model is overloaded (503), rate-limited (429), retired (404) or returns invalid output, the next model is tried automatically. Configure the list with `GEMINI_MODEL` (comma-separated).

## Security

- The Gemini API key is read **only on the server** from environment variables and sent in the `x-goog-api-key` header, never in URLs or to the browser. `.env` is git-ignored.
- **Strict input validation** with allow-listed enums, numeric bounds, a city name pattern, control-character stripping and length limits. The JSON body is capped at 10 KB.
- **Prompt-injection hardening:** user text is wrapped in `<user_notes>`/`<user_question>` tags with `<`/`>` removed. The system prompt says to treat that text as data, and the model's output is schema-validated and length-capped.
- **XSS-safe rendering:** the front-end never uses `innerHTML`, and all content goes through `textContent`/DOM nodes. Helmet sets a strict **Content-Security-Policy** (`'self'` only, no inline scripts, `frame-ancestors 'none'`), `nosniff`, HSTS and related headers. `x-powered-by` is disabled.
- **Rate limiting** on `/api/*` (30 requests per minute per IP) protects the free Gemini quota.
- Errors shown to users are always safe messages, and internal details are only logged.
- **Privacy:** coordinates are rounded to about 100 m, the profile is stored only in the browser's `localStorage`, nothing is persisted server-side, and coordinates are not echoed back.
- The Docker image runs as the non-root `node` user. `npm audit --omit=dev` reports 0 vulnerabilities.

## Efficiency

- An **in-memory TTL + LRU cache** caches geocoding for 24 h and air quality for 10 min per ~1 km grid cell. **In-flight de-duplication** means concurrent identical requests hit the upstream API only once.
- Upstream calls have timeouts (`AbortSignal.timeout`).
- Only 4 runtime dependencies (express, helmet, express-rate-limit, compression). The front-end uses no framework or build step, responses are gzip-compressed and static assets are cached.
- Only the next 24 forecast hours are sent to the browser.

## Accessibility

- Semantic HTML landmarks, a skip link, a single `h1` and a logical heading order.
- Every input has a `<label>`, and related controls are grouped in `<fieldset>`/`<legend>`.
- Status and errors are announced via `role="status"`/`role="alert"` live regions. Focus moves to the results heading once the plan loads.
- AQI category is shown as **text**, not colour alone, and badge colours meet WCAG AA contrast. The forecast is a real data table with a caption.
- Visible `:focus-visible` outlines, 44 px minimum touch targets, dark mode via `prefers-color-scheme`, and smooth scrolling only when the user hasn't asked for reduced motion.
- The whole app works with a keyboard alone.

## Testing

```bash
npm test            # 69 tests (node:test, no extra test deps)
npm run test:coverage
npm run lint        # ESLint
```

The tests cover AQI banding, validation (including injection-style input), the cache (TTL, LRU, de-duplication, failure handling), the rule engine (risk escalation, clean-window search, routine, hacks, CO₂ maths), the Open-Meteo client (mocked `fetch`, caching, 404/502 mapping), the Gemini assistant (header-based key, schema parsing, fallbacks, prompt isolation) and the HTTP API end to end (security headers, 400/404/413/429/500 handling, response shape). All tests run offline.

## Run locally

Requires Node.js 20+.

```bash
npm install
cp .env.example .env        # optional: add your GEMINI_API_KEY (free at https://aistudio.google.com/app/apikey)
npm run dev                 # http://localhost:8080
```

Without a key the app still works and uses the rule-based brief.

## Deploy

**Render (free):** New → Blueprint → select this repo (uses `render.yaml`) → set `GEMINI_API_KEY`.

**Google Cloud Run:**

```bash
gcloud run deploy breathewise --source . --region asia-south1 --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=YOUR_KEY
```

## Project structure

```
src/
  index.js                 # bootstrap + graceful shutdown
  app.js                   # Express app: security headers, rate limit, static files, error handling
  config.js                # env configuration
  routes/api.js            # POST /api/plan, POST /api/chat
  lib/                     # aqi bands, validation, TTL cache, typed errors
  services/
    airQuality.js          # Open-Meteo client (geocoding + air quality)
    recommendations.js     # rule engine: risk, clean windows, routine, hacks, swaps
    assistant.js           # Gemini integration + fallback narrative
public/                    # accessible vanilla HTML/CSS/JS front-end
test/                      # node:test suites
```

## Data sources

- Air quality and forecast: [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) (Copernicus Atmosphere Monitoring Service), CC BY 4.0.
- Geocoding: [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api).
