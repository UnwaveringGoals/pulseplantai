# Development progress

## Section 1 — Equipment Ecosystem and Data Foundation

- Defined all five equipment units and stable component and signal IDs for later 3D mapping.
- Modelled the shared upstream electrical supply and closed chilled-water circulation. Demo records identify fault origins and consequential equipment.
- Implemented seeded, context-aware simulation with 30 days of hourly history, automatically collected live frames, and 14 isolated demo scenarios.
- Added a shared FastAPI ingestion path and persistent SQLite equipment, telemetry, incident, and maintenance records.
- Verified the equipment catalog, measurement relationships, all scenario replays, ingestion, live updates, restart persistence, and demo isolation. All five tests passed.
- Started Uvicorn on a temporary loopback port and checked OpenAPI, the equipment catalog, and demo fault records.
- Section 1 scope ends at the data foundation.

## Section 2 — Context-Aware AI and Predictive Intelligence

- Added regularized contextual regression, held-out baseline calibration, and validation for missing, stale, flatlined and implausible measurements.
- Added sustained multi-signal diagnosis and dependency-based incident grouping with supporting and contradictory evidence, possible alternatives, and chronological symptom timelines.
- Added health stages and scores, deterioration rates, threshold forecasts with uncertainty, intervention deadlines, and structured data for later 3D integration.
- Added continuous analysis for all five assets and persistent alert updates for deterioration, new symptoms, rising risk and unsuitable maintenance dates.
- Kept demo outcomes and scenario labels out of diagnostic inputs. Incoming reported telemetry is isolated from synthetic observations and uses a provisional synthetic baseline.
- Passed all 12 tests across Sections 1 and 2. A loopback smoke test verified Uvicorn startup, live analysis, the documented historical forecast, and replay notifications.

## Section 3 — Premium Website and User Experience

- Added a responsive React/TypeScript dashboard with six workspaces, a notification centre, data-source settings, and an isolated, repeatable demo.
- Connected charts, equipment summaries, diagnoses, forecasts and incident timelines to the existing backend.
- Added low-demand maintenance windows, persistent maintenance records, matched-condition recovery checks and tariff-based impact estimates.
- Prepared 3D Diagnostics & Solutions with equipment and incident selection and an illustrated viewport. Interactive geometry is reserved for Section 4.
- Built the dashboard with a WebAssembly bundler to support the Windows Application Control policy.
- Passed all 15 backend tests and the production frontend build. Browser checks covered desktop and mobile layout, demo controls, live charts, notifications, diagnosis, the 3D workspace preview, recovery and impact calculations.

## Section 4 — Interactive 3D Equipment Intelligence

- Replaced the diagnostic illustration with one Three.js scene containing the five equipment units, mapped components, structural walls, railings and walkway.
- Added orbit, zoom, pan, four isometric presets, orthographic top view, camera reset, selection focus, slow rotation and wall visibility.
- Connected outlines, sensor warnings, stale telemetry indicators, recovery status and inspection text to analytical outputs. Added directional dependency flow markers.
- Production build passed. Browser demonstration exercised all five presets, slow rotation, direct lift selection and the pump bearing deterioration replay with consequential cooling highlights.
- Browser checks also confirmed the sensor warning, green matched-condition recovery indication, critical lift motor indication, wall toggle and absence of console errors. WebGL-unavailable and context-loss messages are implemented, with diagnostic panels retained.

## Section 5 — Interactive Solutions and Preventive Maintenance

- Added evidence-selected intervention comparisons and five-stage guidance for pump, chiller, hydraulic, lift, electrical, sensor and connectivity investigations.
- Linked stage controls to camera focus, educational inspection markers, proposed work areas and recovery annotations in the existing scene.
- Added explainable cross-equipment task ranking, shared-circuit schedule conflict avoidance and explicit schedule approval.
- Added persistent equipment work orders, inspection findings, confirmed faults and approved completion records.
- Strengthened recovery verification with sustained recent measurements and exposed observed screening lead time and finding-based prevention measures. Unsupported savings and counterfactual metrics remain unavailable.
- Production frontend build and all 18 backend tests passed. Browser demonstrations exercised pump bearing, chiller compressor and hydraulic restriction guides through all five stages, plus Previous, Replay and Reset. No browser console errors were reported.

## Section 6 — 5G-Enabled Telemetry and Data Exports

- Added a standard-library transmitter that reuses the existing seeded simulator and ingestion contract, with environment credentials, configurable HTTPS destinations and application-level latency measurement.
- Added Bearer credential checks for configured ingestion and loopback-only ingestion when a token is absent. Receipt metadata records simulation labels and operator-reported network type outside diagnostic inputs.
- Added source-specific freshness indicators and durable last-known analytical conditions during connectivity loss.
- Added CSV/JSON exports for all nine requested operational categories, including units, timestamps, provenance and assumptions. Exports redact the configured credential.
- All 22 tests passed. Actual mobile hotspot transmission remains unverified. The implementation is 5G-ready.

## Section 7 — Functional Testing and Hackathon Demo Readiness

- Added an isolated presenter session and an eleven-step main demonstration using shared simulation conditions, adjustable playback speed, play/pause, reset and stage navigation.
- Added explicit approval of simulated schedules and recorded simulated completion, with subsequent recovery observations kept separate from live records.
- Verified the full backend suite, including the presenter schedule, escalation and recovery path. All 23 tests passed. The production frontend build passed.
- Measured held-out performance with seeds 101, 202 and 303. Both methods detected all 18 fault runs. Contextual detection averaged 9.61 hours after injected onset versus 13.44 hours for fixed thresholds, an average advantage of 3.83 simulated hours. Contextual detection had 0 false-positive equipment-time samples out of 3,105 normal samples. Fixed thresholds had 11 out of 3,105.
- Saved the reproducible evaluation and corrected user-flow and architecture diagrams in outputs. Individual runs show cases where fixed thresholds detected chiller symptoms earlier, so the improvement is an aggregate result.
- Earlier browser demonstrations covered all five camera presets, rotation, equipment selection, AI highlights and three intervention families. New presenter UI passed type checking and production build. The complete new eleven-step UI has not been manually replayed in the browser.
- Local authenticated HTTP transmission passed. Real 5G, field generalisation, manufacturer limits, external deployment, avoided downtime and validated failure probabilities remain unverified.
- Known implementation limits include a single in-process collector, synthetic reference calibration, provisional service durations, and a roughly 1.3 MB uncompressed frontend bundle.

## Improvement Section 1 — Structural and Functional Corrections

- Corrected same-page scroll resets, equipment-view remounting and loading-state collapse. Preserved selected equipment and incident context in shared routes and browser history.
- Corrected historical-to-live gap detection and retained actual chart extrema and missing-data boundaries. Interval totals use explicitly labelled hourly rates in charts.
- Audited all 52 signals across five assets. Added baseline-availability reasons, maintenance history, health explanations, affected assets and recovery residuals.
- Made equipment and schedule rows, solution surfaces, notification cards and summary metrics selectable across their surfaces, with native keyboard controls and visible states.
- Connected Maintenance to the same backend intervention alternatives used by Diagnostics.
- Production build, all 26 backend tests and two routing tests passed. Browser checks verified a stable 180 px scroll position and 458 px chart-card height across equipment selection, shared incident context, schedule-row clicks, solution-card clicks, and desktop/mobile layouts.
- Saved the root causes, data-coverage audit and remaining limitations in outputs/structural-audit.md. Referenced screenshots were absent, so comparison against those images remains unavailable.

<details>
<summary>Plant illustration source</summary>

Built-in ImageGen generated `frontend/src/assets/plant-illustration.webp`. Prompt:

> Productivity visual for PulsePlant AI dashboard header, wide landscape 3:2 source. Original highly polished isometric 3D miniature mechanical plant room on a shallow architectural plinth: large horizontal industrial chilled-water cylinder, paired teal motor pumps connected by clean thick teal and silver pipes, silver upright electrical switchgear cabinets toward the back, understated dark metal grating. Three-quarter above camera, compact machinery arrangement entirely visible at center-right, abundant clear space left, beautiful precise CAD-like edges and lighting. Navy backdrop near #102137, dark blue steel with mint-teal highlights, softly lit equipment silhouette with cool reflections, dark navy floor, simplified clean design, professional industrial asset-management product, no humans, no typography, no labels, no watermark, no UI overlays. Leave the top and bottom breathable to allow a wide crop. This is an original generic illustration and should not reproduce any supplied references.

</details>


## Improvement Section 2 — Industrial UI/UX Redesign (10 December 2026)

- Added a reusable warm-white (#F7F5F1), charcoal (#292929) and orange (#E8A568) interface theme with compact metrics, restrained surfaces, keyboard focus states and responsive layouts. Health badges retain separate green, amber, red and grey meanings.
- Overview now combines the primary incident, grouped equipment health, engine-ranked maintenance tasks, proposed/approved window context and recent meaningful notifications. Monitoring prioritises abnormal signals and contextual baselines without removing any measurements.
- AI Insights presents an ordered incident narrative with expandable supporting/contradictory evidence, chronology, alternatives, forecast uncertainty and direct 3D navigation. Predictive symptoms use an observed/projected progression treatment.
- The existing 3D scene occupies 70% of the desktop workspace. Added adjacent guided solution controls, equipment selection, wall transparency and fullscreen with an embedded-browser expanded-view fallback. Retained geometry for the next reconstruction section.
- Maintenance includes a cross-equipment priority queue, distinct intervention comparisons, explicit prerequisites/cost availability, selectable candidate-window timeline, approved/proposed schedule context and work-order status. Independent verification is the recommended first step before corrective work. Approval is still required to save a plan.
- Impact shows recovery status, matched before/after comparisons (including efficiency where measured), positive or negative energy/cost changes, and expandable calculation assumptions. Unsupported false-alarm reduction and avoided downtime remain explicitly unavailable in this operational view.
- Validation: TypeScript/production build passed; all 26 backend regression tests passed in 18.989 seconds; both route-context tests passed. Browser checks covered all six workspaces, 1920×1080 layout, 390×844 impact layout without horizontal page overflow, five camera presets, wall opacity, expanded-view entry/exit, shared equipment/incident selection, guide progression, and timeline selection populating the proposed start without saving automatically. Browser error log was empty at inspection.
- An isolated recovery replay recorded simulated completion at hour 48 and compared at hour 71. The interface displayed 23 matched pairs and recovery within expected bands. It correctly reported a 0.838 kWh consumption increase and RM 0.42 increase with a test tariff of RM 0.50/kWh; it did not fabricate savings. This tariff was a UI test input, not a site tariff.
- Limits: native fullscreen is blocked by the embedded browser, so the working expanded-view fallback is used there. Only the palette reference was supplied; the separate Poly reference mentioned in the brief was unavailable. Real-world benefit validation remains outside this UI section. No dependencies or 3D reconstruction added. Stop here for user review.


## Improvement Section 3 — Engineering CAD reconstruction (10 December 2026)

### Section 3 live twin — port 8002 only

- Saved the preceding diagnostic version's nine source files and a consistent SQLite backup under `work/checkpoint-8002-diagnostic-baseline`. This is the user's explicit “revert back” target. No checkpoint commit/push was made.
- Reused the 15-second shared poll and existing five monitoring calls. Added successful-response timestamps and a compact viewport status displaying selected-equipment freshness, last measurement or external receipt, synthetic/reported source and independently verified network type only (currently unavailable). Browser fetch errors or more than 45 seconds without a successful response freeze associated mechanics even if cached analysis has not yet classified a stale stream.
- Kept scene/controller instances and user camera, zoom, selection and housing state across updates. Applied per-equipment stale guards to RPM/flow/lift/thermal inputs and fault markers; retained cached measurements without converting missing values to zero. New readings resume animation. Existing RPM damping and newly damped flow-arrow speed smooth updates. Fans/compressors remain documented power/demand proxies where no RPM exists.
- Reused authenticated HTTP ingestion and the standard-library transmitter; no new communication service or dependency. Render and actual 5G deployment testing await a provided backend URL and user-side network evidence. Source labels never enter diagnostic inputs. README includes Render/hotspot setup.
- Validation: 12 frontend tests passed, including cadence/delay/staleness, request-failure recovery and replay time handling; four isolated backend transmission/export tests passed, including the added stale-to-reconnected measurement assertion. Production build/type checking passed. Browser checked live status returning from Delayed to Receiving telemetry, preserved top view (preset 4) and 18% housing transparency; interruption replay hour 35 showed unavailable RPM and identical rotor angle across checks; hour 71 resumed RPM 802.35512 and rotation while top view/transparency persisted. Browser error logs were empty. No actual 5G claim or radio-latency claim.
- Stop for review. Ports 8000 and 8001 were not edited; no commit or push performed.

### Diagnostic refinement — port 8002

- Created a separate source copy from the current port 8001 worktree, including its compact camera controls and chart Refresh button, plus an independent SQLite backup. Preserved a ZIP snapshot of the port 8001 changed source under `work/port8001-source-snapshot.zip`. No port 8001 files were edited, and no commit/push was performed.
- Added signed absolute deviations in existing signal units (percentage points for percent-valued signals), symptom-specific chronology titles, elapsed time from first abnormality, suspected-origin/potential-downstream labels and evidence/band tooltips. Existing evidence, alternatives and predictions remain intact. Removed nested summary/timeline/diagnostic-sidebar scroll limits while retaining expandable evidence.
- Severe/Critical stages now receive a slow red outline; developing findings retain amber pulses and affected equipment retains solid amber. Existing component IDs select the outline target, otherwise the equipment envelope is used. Inspection restores housing reveal; manual component selection is still explicitly distinct from fault confirmation. Reduced-motion logic disables pulsing as before. No engine, geometry, animation or maintenance changes.
- Validation: production build/type checking and nine frontend tests passed (three new diagnostic formatting tests plus six existing mechanics/geometry/navigation tests). Browser replay at pump hour 71 showed signed deviations, symptom-specific titles, 5h/6h/18h progression and potential chiller/loop downstream effects. 3D showed Severe suspected origin, housing opacity 18%, selectable bearing and no browser error logs. Final percentage-point wording and scroll-limit cleanup rebuilt successfully after this check.
- Limits: findings remain suspected analytical conclusions, not confirmed physical causes. Absolute deviations are displayed instead of relative percentages, avoiding invalid zero-baseline and temperature percentage interpretations. Temporal order alone never establishes causation. Stop for user review.

### Camera controls and manual trend refresh — review copy

- Restored port 8001 source to 4055015, preserving the prior navigation/work-list/calendar work in Git stash. The original port 8000 repository remains clean.
- Replaced the large camera-controls panel with retained equipment/component selectors, collapsed inspection settings and circular in-viewport controls. Arrow clicks request 90-degree eased camera turns; holding for 250 ms starts continuous frame-time rotation, stopping on release/cancel/blur. Top view, reset, focus, transparency and fullscreen remain available. Geometry and telemetry mechanics are unchanged.
- Added a chart-only Refresh button. It reissues the existing monitoring request while retaining the equipment, signal, range and previous chart during loading; pending requests disable repeat refresh.
- Validation: production build/type checking, six existing geometry/kinematics/route tests and whitespace check passed. Port 8001 served the new build with HTTP 200. Embedded-browser local preview navigation failed, so pointer interaction and visual checks remain unverified for this increment.
- The attached Live/Historical/Comparison monitoring-mode brief remains a separate pending review increment. No commit or push performed.

- Replaced the placeholder room with a 16 × 16 square platform, grounded equipment bases, structural frame, raised grated walkway, railings, walls, vent details and a continuous closed hydraulic circuit. Cross-room pipes run below the raised walkway. Preserved all five equipment IDs and all 13 component IDs.
- Added composite lift cabin/doors/rails/traction sheave/ropes/counterweight; five switchgear cabinets with beveled doors, breaker banks and busbars; one schematic packaged air-cooled chiller with condenser coils, twin fans, hermetic compressor and water evaporator; centrifugal pump motor/fins/shaft/coupling/bearing races/impeller/casing/flanges; cooling-loop elbows/valves/filter/gauges/flow meter/supports. Grey exterior/interior materials, CAD edges and directional contact shadows replace category-coloured blocks.
- Added frame-independent RPM conversion, shared pump-axis rotation, acceleration/deceleration, bounded eased lift/door motion, local amplified vibration, sensor-based thermal indicators, pressure-linked gauge needles, demand-linked valves, water-flow arrows and symbolic electrical pulses. Missing/stale inputs freeze relevant mechanics rather than becoming zero-valued fault evidence. Fan/compressor speed remains a labelled illustrative load proxy because no RPM sensor exists for them.
- Added bounding-box camera fitting with eased spherical transitions, exact plan-view alignment, orbit-interruption cancellation, local housing inspection, transparent-housing hit testing, manual component selection and guide play/pause. Evidence-supported service inspection can displace bearing races, impellers, compressor internals or a filter core along their assembly axes. Resetting/completing guidance restores assembly without writing maintenance or recovery records. Existing fullscreen fallback remains supported.
- Preserved root/affected distinctions, local sensor/stale markers and evidence-supported component highlights. A shared electrical originating fault highlights the supply junction itself. Updated backend educational stage descriptions to match reveal/inspect/intervention/restore-and-verify visuals; reused the existing engine and scenario generator.
- Validation: production build/type checking passed. All 26 backend tests passed in 16.215 seconds. Four new frontend tests verify conversion units, frame-independent damping, bounded lift/door motion, square floor geometry, all component mappings, no overlapping equipment envelopes, hydraulic endpoint continuity, four electrical branches and no lift hydraulic path. Both existing routing tests passed (six frontend tests total).
- Browser verification: all five camera presets reported complete platform framing after transitions; orthographic plan alignment visually inspected. Manual canvas orbit, transparent bearing selection by raycast, opaque restoration, mechanics pause and guide play/pause passed. Pump, chiller and cooling-loop service guides were each traversed through all five stages using actual scenario telemetry and engine outputs.
- Interruption checks: electrical interruption yielded reported pump RPM 0 and flow velocity 0; connected units remained consequentially affected. A sensor replay showed a sensor warning without corroborated mechanical fault. Connectivity replay retained last readings, labelled stale data, and exposed unavailable RPM/flow rather than zeros. At 390 × 844 the plan preset fitted the room with a 325 px canvas and no horizontal page overflow.
- Limits: schematic dimensions/ventilation, compressed lift travel, 1:120 rotor speed display, 0.4 flow display scale, amplified vibration and qualitative thermal indicators are illustrative. This is not an installation design, fluid/thermal solver or manufacturer repair procedure. Instanced fixtures and cached geometry are used; observed rendering ranged approximately 280–700 draw calls depending on view. No certified frame-rate claim or real-world physics validation. Native fullscreen remains dependent on browser permission, with the in-app expansion fallback available.
- Stop here for user review. No additional product sections or external publication performed.
