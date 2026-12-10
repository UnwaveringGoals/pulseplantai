# PulsePlant AI

PulsePlant AI is a local predictive maintenance dashboard for AI NXT Challenge 4. It combines a React operator interface, FastAPI, SQLite, and a seeded plant simulator.

## Run locally

Use Python 3.12 and Node.js 22 or newer. Run these commands from the project directory in PowerShell.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm ci --prefix frontend
npm run build --prefix frontend
.\.venv\Scripts\python.exe -m uvicorn pulseplant.api:create_app --factory
```

Open [the dashboard](http://127.0.0.1:8000/) or the [pump-bearing demo](http://127.0.0.1:8000/?demo=pump_bearing). The [API console](http://127.0.0.1:8000/docs) remains available for development.

On the first start, the service seeds 720 hourly frames per asset and simulated maintenance history. It adds a live frame every 15 seconds while running. Timestamps use Asia/Kuala_Lumpur. Energy consumption, cycle counts, and operating hours describe the sample interval and can be summed over non-overlapping observations. A null efficiency during an outage means the calculation is undefined.

## Review Section 3

- Start in **Overview** and open equipment measurements or an AI finding. **AI Insights** includes separate diagnosis and forecast tabs, with technical evidence available on demand.
- Use **3D Diagnostics & Solutions** to select equipment and an incident, inspect the suspected location, and open the recommendation.

## Review Section 4

Open the [3D pump-bearing demo](http://127.0.0.1:8000/?demo=pump_bearing#diagnostics/PMP-02). Drag to orbit, scroll to zoom, and right-drag to pan. The 0°, 90°, 180°, 270° and top presets use one orthographic scene. Click equipment or use the selector to focus it. Show walls, reset the view, or use the slow rotation control.

Amber pulses mark suspected deterioration, red pulses mark critical originating faults, and solid amber marks consequential abnormalities. Sensor and stale-feed diamonds avoid mechanical outlines. A green recovery outline requires the backend's matched-condition recovery check. Demo Mode controls the existing synthetic telemetry replay. Geometry and dimensions are illustrative.

## Review Section 5

In **3D Diagnostics & Solutions**, choose an intervention under **Applicable interventions** and select **Start guided solution**. Previous, Next, Replay and Reset update the same scene through five educational stages. Try the pump-bearing, chiller-deterioration and cooling-loop-blockage replays. Guidance uses the diagnosed fault category and evidence.

The priority queue explains severity, rate, risk, deadlines, criticality, downstream impact, missing redundancy and consequential effects. Scheduling proposes non-overlapping windows on the shared cooling circuit. **Approve & save plan** records an approved date. The priority-changes tab retains previous urgency and risk evidence while proposing updated dates.

Live operations can generate equipment work orders, save inspection findings and confirmed faults, and record completion after engineering approval. Recovery needs six recent readings over at least an hour, sufficient matched observations and a healthy current diagnosis. Persistent abnormalities require further diagnosis. Impact estimates use matched power differences and observed hours. Lead time measures detection to observed analytical threshold crossing. False-alarm reduction and avoided downtime remain unestablished where labelled or counterfactual evidence is absent.

## Review Section 6

The application is **5G-ready**. Actual hotspot transmission has not been verified. A sender's `5g_hotspot` label is operator-reported. The backend reports the verified network type as unavailable until independent network evidence exists.

Use **Settings → Live data source → Reported · unverified** to view incoming packets. The dashboard polls every 15 seconds on every page, while the shared backend engine continuously updates diagnoses, maintenance priorities and notifications. Clicking the connectivity badge opens last received and per-equipment freshness information. A stale stream retains its last known condition and measurements, alongside a stale-data marker in 3D.

Use **Export** in the header for JSON or CSV downloads of telemetry, AI findings, incident timelines, predictions, recommendations, approved schedules, work orders, recovery and sustainability. The selected source and replay time determine scope. CSV uses section, record index and field path to preserve nested data, and includes a signal-unit table. The API supports `since` for telemetry ranges up to 90 days, `kind` to choose a section, and optional `tariff` in RM/kWh. Other sections are as-of snapshots.

### Transmit through a personal 5G hotspot

Section 3 / port 8002: the viewport polls through the existing 15-second updates and shows per-equipment freshness, measurement/receipt time, source and unverified network status. Failed or overdue requests pause associated motion while preserving cached readings; fresh measurements resume it without resetting the camera or housing selection. Missing fan/compressor RPM remains a labelled illustrative load proxy.

For Render, configure the ingestion token in the service environment, run one backend worker with persistent SQLite storage, and use the deployed HTTPS URL as `PULSEPLANT_BACKEND_URL` on the hotspot-connected laptop. Keep the same token in its environment; do not put it in the URL. The command below uses the existing transmitter. Select Settings → Reported · unverified in the deployed dashboard. Sender request latency is printed by the script; it is not radio-network latency. Render/hotspot transmission is untested until verified against the user's actual deployment.

1. On the backend host, set `PULSEPLANT_INGEST_TOKEN` to a securely generated random credential of at least 32 characters. Keep it in the host's environment or secret store. Start the existing FastAPI app with the same database. Without a token, ingestion accepts local loopback clients only.
2. Make `/api/v1/telemetry` reachable through a trusted HTTPS endpoint. Configure your hosting or reverse proxy to preserve the Authorization header. Keep dashboard, export and maintenance routes behind your own operator access controls when exposing them remotely.
3. On the transmitting laptop, connect to your phone's personal hotspot and confirm the phone's active cellular connection shows 5G. Record the carrier, device, test time and network evidence separately if claiming a verified test. The application cannot identify the cellular radio technology from HTTP traffic.
4. In the transmitting laptop's environment, set `PULSEPLANT_BACKEND_URL` to the HTTPS origin (or base path) and `PULSEPLANT_INGEST_TOKEN` to the server credential. From the same checkout, run the following command. The transmitter uses the existing simulator and Python standard-library HTTP client. On Windows, install `tzdata` if needed.

```powershell
python -m pulseplant.transmit --network 5g_hotspot --scenario pump_bearing --start-step 24 --step-seconds 60 --interval 15
```

5. Open the backend dashboard and select the reported source. Confirm new receipt times, analytical findings and 3D updates. Stop the transmitter with Ctrl+C and check the stale indication after three reporting intervals plus the next analysis/poll cycle.

Use `--count 1` for a single batch. Each batch contains actual current timestamps and synthetic equipment measurements. `--step-seconds` controls how quickly the existing 72-hour scenario advances in a presentation. Scenario names remain receipt metadata and do not enter the AI model. A network error stops transmission without buffering or retries. Latency printed by the script is the HTTP request/response duration, including server work.

Credentials are sent as a Bearer header, excluded from exports, and never included in URLs. The transmitter requires HTTPS for remote destinations and refuses redirects. No externally accessible deployment or actual 5G test is included in this local workspace.

## Hackathon presentation

Open Demo Mode and choose **Start main demonstration**. Use **Next demo stage** to walk through healthy operation, hot weather, pump deterioration, evidence, 3D guidance, forecasts, scheduling, accelerated deterioration, completion and impact. Playback speed is adjustable. Equipment time is explicitly simulated.

At the scheduling stage, choose a proposed window and approve the simulated plan. At the completion stage, enter simulated findings and approve completion, then advance to the final stage for comparable recovery observations. Reset creates a fresh isolated session. Individual electrical-interruption, sensor-fault and loop-blockage scenarios remain available in Demo Mode.

Run `python -m pulseplant.evaluate` to reproduce the held-out comparison. Results and implementation diagrams are saved in `outputs/evaluation.md`, `outputs/evaluation.json` and `outputs/implementation-diagrams.md`.

For deployment, build the frontend, install the pinned Python requirements, and run Uvicorn behind your hosting provider's HTTPS reverse proxy with persistent SQLite storage. Set the ingestion token in the host's secret environment. Apply operator authentication to dashboard and maintenance routes at the proxy. Run a single app worker because the collector is in-process. The local preview uses loopback. External hosting and actual 5G transmission remain unverified.
- Use **Maintenance & Scheduling** to compare interventions, save a maintenance window, review priority changes, or record completed work. Demo playback keeps the live records separate.
- For an end-to-end maintenance example, open the [successful recovery replay](http://127.0.0.1:8000/?demo=recovery_success#maintenance/PMP-02), select **Recovery verification**, then open **Impact & Sustainability**. Cost estimates use the tariff you enter and energy differences across matched observation intervals.

## Review Section 1

| Request | What it returns |
| --- | --- |
| `GET /api/v1/equipment` | Five assets, stable component and signal IDs, units, design baselines, and electrical and hydraulic connections |
| `GET /api/v1/telemetry?equipment_id=PMP-02&limit=5` | Latest pump readings, operating context, interval, and provenance |
| `GET /api/v1/records` | Persistent incident and maintenance history for the live dataset |
| `POST /api/v1/telemetry` | Shared ingestion contract for future transmitters. Accepts a batch of up to 500 packets |
| `GET /api/v1/demo/scenarios` | Available demonstration scenarios |
| `POST /api/v1/demo/runs` | Creates or reopens a deterministic 72-hour demo. Try `{"scenario":"pump_bearing","seed":42}` |
| `GET /api/v1/demo/runs/{run_id}/telemetry` | Demo observations in descending timestamp order. Each run is isolated from live data |
| `GET /api/v1/demo/runs/{run_id}/ground-truth` | Simulated originating fault, consequential assets, and maintenance outcome, when applicable |

For ingestion, each packet carries an equipment ID, an offset-aware timestamp, interval duration in seconds, and measurements keyed by signal ID. Operating context is optional for external packets. Identical retries are idempotent and a conflicting packet rolls back the entire batch. External readings carry `reported_unverified` provenance. Generated measurements carry `synthetic` provenance. Keep the API on loopback for local development.

Demo runs include healthy operation, hot weather, startup surge, pump bearing wear, chiller deterioration, a loop blockage, lift motor and door deterioration, upstream power loss, a flatlined sensor, a connectivity gap, accelerated deterioration, and both maintenance outcomes. The seed and baselines reproduce the observations. The ground-truth endpoint is for reviewing scenarios and evaluating future models. The simulated maintenance outcomes are demonstration evidence.

## Review Section 2

| Request | What it returns |
| --- | --- |
| `GET /api/v1/analysis` | Latest analysis of all five assets, quality checks, health, severity, current and predicted symptoms, suspect components, timelines, dependency evidence and suggested interventions |
| `GET /api/v1/notifications?after=0` | Persistent plant alerts and their reasons. Pass the last `notification_id` as `after` to read new events |
| `PUT /api/v1/maintenance-plans/{equipment_id}` | Saves an equipment maintenance date from `{"planned_at":"<offset-aware timestamp>"}` and checks the date against the current intervention deadline |
| `GET /api/v1/demo/runs/{run_id}/analysis?at=<timestamp>` | Analysis using observations available at that point in the replay. Omit `at` for the final snapshot |
| `GET /api/v1/demo/runs/{run_id}/notifications` | Alerts generated during the isolated replay, including evidence changes and risk increases |

For a replay with a forecast, create a pump-bearing demo with seed 27, then query its analysis at `2026-07-07T22:00:00+08:00`. Try `2026-07-09T12:00:00+08:00` on the same run to see the progressed symptoms and affected cooling equipment.

The engine fits regularized regression models to 30 days of healthy reference observations. It uses load, ambient conditions, operating mode, seasonal variation where observed, and pump speed where relevant. Held-out residuals calibrate the expected bands. Diagnosis uses sustained deviations and corroborating signals, plus direct escalation for equipment trips, leaks and prototype safety limits. Maintenance timestamps restart corrective trend windows. Predicted windows describe when a screening threshold may be reached, with a range where the trend supports one.

The live endpoints accept `source=reported_unverified` for separately analysed incoming packets. They use the synthetic plant baseline provisionally. Scenario metadata and simulated outcomes are absent from model inputs. Stable equipment and component IDs in the analysis response are available for 3D mapping. Notifications are available through the internal API.

## Configure and test

| Environment variable | Default or expected value |
| --- | --- |
| `PULSEPLANT_DB` | `work/pulseplant.sqlite3` |
| `PULSEPLANT_SEED` | `42` |
| `PULSEPLANT_LIVE_SECONDS` | `15` |
| `PULSEPLANT_BASELINES` | Optional path to a JSON file containing overrides such as `{"pump_flow_m3_h":120}` |
| `PULSEPLANT_RISK_THRESHOLD` | `5.5` residual bands. Accepts values from 2 to 30 |

Use a fresh database path to regenerate the initial 30-day history with different baselines or a different seed. Preserve the existing database to retain its ingested records.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```


### CAD inspection

Port 8002 is the diagnostic review copy with a separate database. AI Insights includes absolute measurement deviations, symptom-specific event titles and elapsed times. Severe/critical suspected faults use slow red outlines; affected units use solid amber. Diagnostic component IDs determine localisation, with an equipment-level fallback. Evidence and alternative explanations remain expandable.

Port 8001 review: use circular viewport arrows to turn 90 degrees, or hold to orbit continuously. The up arrow opens top view. Equipment and component selectors remain visible; housing, walls and mechanical pause controls are under Inspection settings. Measurement trend includes a chart-only Refresh button that retains the current selections.

Open **3D Diagnostics & Solutions** for the square engineering plant room. Use the five presets or drag/wheel/right-drag for orbit/zoom/pan. **Housing inspection** reveals only the selected equipment; **Inspect internal component** and direct mesh clicks select the existing backend component IDs. **Restore opaque housing** returns the assembled view. Mechanical motion and guided-stage playback have separate pause controls.

Demo scenarios still generate telemetry for the shared AI engine. Select pump, chiller or cooling-loop deterioration and advance the replay to inspect their evidence-based solution stages. Completing a visual guide never records maintenance or verifies recovery. Expand **Mechanical motion & inspection assumptions** for speed scaling, geometry and telemetry limits.

Run the frontend kinematics/geometry and route regressions with `node --test frontend/mechanics.test.mjs frontend/navigation.test.mjs`.
