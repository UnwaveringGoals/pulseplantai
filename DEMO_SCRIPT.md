# PulsePlant AI — Team Demo Script (one page)

**Pitch (30 sec):** "Factories don't break suddenly — machines get sick slowly weeks before failure. PulsePlant watches machines like a doctor watches a patient, explains the problem like a senior engineer, shows it in 3D, and only declares recovery when the data proves it. That is predictive maintenance judges can trust."

## Before judges arrive (2 min)
1. Open the deployed Render URL. **Never demo on live mode** — the plant stays healthy and nothing happens.
2. Wake the instance: the free tier sleeps, so open the URL 1–2 minutes early and wait for the dashboard to load.
3. Sidebar → **Demo Mode** → **Start main demonstration** (presenter bar should show `1/11`, asset `PMP-02`).
4. Press `F11` fullscreen, browser zoom 100%, playback speed = `1 simulated hour / 1.25 s`.
5. Fallback deep link: `/?demo=pump_bearing#diagnostics/PMP-02` lands straight on the 3D fault.

## The 6 tabs — what each proves

| Tab | Judges see | Say this |
|---|---|---|
| **1. Overview** | Plant condition, health scores /100, "Maintenance priorities" ranked list, next window, recent alerts | "All five machines in one view. This is where the pump problem first appears." |
| **2. Equipment Monitoring** | Per-signal chart: **observed vs expected**; click a signal to inspect it | "The AI learns what normal looks like for this machine at this load. Drift away from expected = first sign of trouble, long before any alarm." |
| **3. AI Insights** | Two inner tabs. `Diagnosis & root cause`: what / why / origin / affected machines / evidence. `Predictive intelligence`: risk window dates | "It doesn't just say 'fault' — it names the component, downstream effects, evidence, and a forecast window. No black box." |
| **4. 3D Diagnostics & Solutions** | Interactive 3D plant room. Amber = suspected deterioration, red = critical origin, green = verified recovered. **Start guided solution** = 5 visual repair steps | "The fault is a glowing part in 3D. We walk the technician through the fix step by step." |
| **5. Maintenance & Scheduling** | Priority queue (why this job first), proposed windows, approve plan, work order, findings, recovery check (needs 6 recent healthy readings over ≥1 h) | "We schedule around the shared cooling circuit so fixes don't clash, and recovery is proven by matched data — not claimed." |
| **6. Impact & Sustainability** | Recovery evaluation (matched-condition comparison), energy saved, honest "unproven" labels where evidence is missing | "Proof after the fix — and we openly label estimates we can't measure yet." |

Story arc: **Overview (healthy) → Monitoring (drift) → Insights (why + forecast) → 3D (where + how to fix) → Maintenance (when + verify) → Impact (did it work?).**

## The 11 guided stages — click "Next demo stage" between each

| # | Screen (hour) | Say | Do |
|---|---|---|---|
| 1 | Overview · H7 Healthy operation | "Hour 7. Five machines healthy, 52 signals monitored against learned baselines." | Nothing — show all-green health table, "No active warnings." |
| 2 | Equipment · H19 Hot weather | "A heatwave hits — temperature rises everywhere, but the AI knows it's weather, not a fault. Context matters." | Show the expected line moving *with* the heat. |
| 3 | Equipment · H28 Pump deterioration | "Now pump vibration creeps up at the same load. That's not weather — that's the machine getting sick." | Observed line crossing expected; point at PMP-02. |
| 4 | AI Insights · H30 Early warning | "First diagnosis: fault named, suspected bearing, evidence table — observed vs expected. No black box." | Diagnosis tab; point to Diagnostic evidence table. |
| 5 | 3D · H30 Suspected fault in 3D | "Same fault, visible. Amber pulse = deteriorating bearing. Drag to orbit — this is the real asset map." | Drag to rotate; click the pump; toggle walls. |
| 6 | AI Insights · H30 Forecast | "The AI forecasts the danger window if we do nothing. That window is our deadline to act." | Switch to **Predictive intelligence** tab; **read the risk window dates aloud, slowly.** |

| 7 | 3D · H30 Guided solution | "Pick the intervention, Start guided solution — five visual steps using the diagnosed fault, not a generic video." | Next through the guided stages. |
| 8 | Maintenance · H30 Approve window | "AI proposes the lowest-load window that doesn't clash with the cooling loop. We approve and save it." | Pick proposed window → **Approve & save plan**. |
| 9 | Maintenance · H53 Re-prioritisation | "Condition accelerates — watch the priority queue reshuffle itself automatically." | Priority-changes view: old urgency vs new. |
| 10 | Maintenance · H60 Completion + recovery | "Findings recorded after the fix. Recovery is *proven* by six recent healthy readings — the system won't claim it early." | Complete + verify; note the green recovery outline in 3D. |
| 11 | Impact · H70 Recovery + sustainability | "Matched-condition proof: same load, same weather — energy back to baseline. Where we can't prove savings, we say so." | Recovery evaluation card + energy saved. **End here.** |

**2-minute short version:** stages 1 → 3 → 5 → 6 → 8 → 11. Skip narration on the rest.

## Rules while presenting
- Always say the tab name + "so what": "Monitoring proves early detection; Insights proves explainable AI; 3D proves usability."
- **Say the timeline out loud** (presenter bar shows stage + simulated time). A labeled simulation builds trust; pretending to be live kills it.
- Slow down on **stage 6** — the risk-window forecast is the differentiator vs dumb threshold alarms.
- End humble: "We don't claim savings we can't measure" scores better than inflated numbers.

## If something goes wrong
- **Page slow/blank (Render asleep):** wait for "Loading plant operations…" to clear, then Demo Mode → Start. Never refresh-loop.
- **Wrong screen/hour:** use the presenter bar — hour slider + Previous/Next stage buttons jump anywhere, no restart needed.
- **Instant wow fallback:** open `/?demo=pump_bearing#diagnostics/PMP-02`.
- **3D won't drag:** click once on the canvas first (focus), then drag. The preset view buttons (0°/90°/180°/270°/top) also work.

## Likely judge questions — honest answers
- **Real sensors?** "Hackathon data is a seeded simulator (5 assets, 52 signals, deterministic replays). The same API accepts real telemetry via `POST /api/v1/telemetry` — nothing in the AI assumes synthetic data."
- **How does the AI work?** "Regularized regression learns normal behaviour per machine from load, weather and operating mode; sustained residuals beyond calibrated bands trigger diagnosis with evidence and a trend-based risk window."
- **Is 5G live?** "5G-ready, not verified. The transmitter exists; the verified network type is honestly shown as unverified in Settings."
- **Savings proven?** "Energy is compared condition-to-condition. False-alarm reduction / avoided downtime are labelled unestablished until labelled field data exists."
- **Deployment?** "Single Render web service: FastAPI serves API + built frontend; SQLite at `work/pulseplant.sqlite3`. Free tier is ephemeral — a paid persistent disk makes data survive restarts."

**Closing line:** "PulsePlant watches like a patient monitor, explains like a senior engineer, guides the fix in 3D, and verifies recovery with data. That's how factories fix machines weeks before they break."

