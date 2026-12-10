# PulsePlant AI — Recording Script (video demo, ~5–7 min)

One-take recording plan for the hackathon submission video. Written for the current UI:
evidence table now has a **Deviation** column, timeline is chronological; Equipment has live
reading tiles; 3D has a live-status badge (stale = motion paused).

**The smart way (read this first):**
1. **Record the screen silently first, narrate after.** Do the full 11-stage click-through
   once with no voice (OBS/QuickTime, window-only). Then play it back and read this script
   into a phone/QuickTime audio track, pausing where the clicks happen. Bad voice take =
   re-read, no re-clicking. This alone removes 90% of re-takes.
2. **Record locally** (`http://127.0.0.1:8000/`), never on the free Render tier — no
   cold-start spinner ruining a take. Render stays the judges' live link in the form.
3. **One silent dry run, then two takes. Pick the better one.** Keep the presenter bar
   visible the whole time — it proves this is a labelled simulation, which builds trust.
4. **Slow down on stage 6.** Pause, read the risk-window dates digit-by-digit. It's the
   moment judges write down.
5. **Hard-stop rule:** if anything breaks mid-take, don't apologise on mic — keep rolling,
   fix with presenter Previous/Next stage, and cut the blemish in edit. Restarting from
   stage 1 wastes the good minutes you already banked.

## Before you press record (10 min prep)
1. **Smart choice: record locally, not on Render.** Run the app on your Mac
   (`uvicorn pulseplant.api:create_app --factory`, Python 3.12 venv) and record
   `http://127.0.0.1:8000/`. Zero cold-start risk, instant loads, and the presenter demo is
   deterministic (seed 27). Use the Render URL only as the *live* link judges click after
   the video — mention it in the submission form, don't depend on it mid-take.
   (Local boot seeds 720 h × 5 assets on first start — let it finish before recording.)
2. Open the local URL in Chrome, **1440×900 or larger**, zoom 100%, fullscreen (`F11`).
   Hide bookmarks bar, close other tabs. Notifications off, DND on.
3. Sidebar → **Demo Mode** → **Start main demonstration**. Confirm presenter bar:
   `1/11 · Healthy equipment operation`, stage asset `PMP-02`, speed `1 simulated hour / 1.25 s`.
4. Do **one full dry run** without recording. Note where you hesitate (usually stage 5→6
   tab switch and stage 10 completion form). Fix those spots before the real take.
5. **Record voice separately from screen** if possible (phone mic near you, screen capture
   silent) so you can re-record narration without re-clicking. If single-take: speak
   slowly, pause between clicks, and count to 2 before each "Next demo stage".

## Recording settings
- OBS / QuickTime / Loom: record **only the browser window**, 1080p, mouse visible.
- Move the mouse in slow paths; never teleport. Hover 1–2 s on anything you name.
- Keyboard: `F11` for fullscreen. Use the presenter bar's hour slider only to recover.
- File name: `pulseplant-demo-YYYYMMDD.mp4`. Keep a clean take + one backup take.

## Timed narration (read verbatim; click cues in [brackets])

**[0:00 · Overview, Stage 1 · H7]**
"This is PulsePlant AI — predictive maintenance for a whole industrial utilities plant: a
passenger lift, an electrical panel, an HVAC chiller, the chiller pump and its cooling loop.
Hour 7: every machine is healthy. The AI is monitoring 52 signals against learned baselines —
what normal looks like for each machine, at this load, in this weather. [hover the health table]"

**[0:45 · Equipment, Stage 2 · H19]**
"[Click Next demo stage] Hour 19 — a heatwave. Temperatures rise everywhere, but watch the
*expected* line: [hover chart] it moves with the heat. The AI knows this is weather, not a
fault. Context is everything."

**[1:20 · Equipment, Stage 3 · H28]**
"[Next demo stage] Hour 28. The pump's vibration creeps up — at the *same* load, so it's
not weather. [click the signal row / reading tile] The red 'Abnormal symptom' tile is the
first objective sign the machine is getting sick, and its health score has already slid
from 100 to 65 — weeks before a breakdown."

**[1:55 · AI Insights, Stage 4 · H30]**
"[Next demo stage] The AI now gives its diagnosis. [AI Insights → Diagnosis & root cause tab]
Fault category: mechanical deterioration. Its exact words: 'Pump bearing or drive wear is
suspected.' Origin: PMP-02, the chiller pump — part of the cooling circuit, with the chiller
and cooling loop linked to it in the dependency map. Here is the evidence — [hover the]
Diagnostic evidence table
vibration 2.62 versus an expected 1.69 millimetres per second, a **Deviation** of plus 0.93.
Pump efficiency is also down: 66.7 against 73 expected. First abnormal vibration was flagged
at midnight — six scenario-hours ago. Health score has fallen from 100 to 54. No black box:
every claim has numbers."

Note for recording: this evidence table was just refined — the Deviation column and the
"Evidence level ⓘ" tooltip are new. Mention the tooltip exists; don't read the full text.
Exact values above are from the deterministic presenter run (seed 27) — read the screen if
tiny rounding differs.

**[2:40 · 3D Diagnostics, Stage 5 · H30]**
"[Next demo stage] Same fault, in 3D. The amber pulse is the deteriorating bearing; red
means critical origin; green would mean verified recovery. [drag slowly to orbit; click the
pump] Notice the live-status badge: 'PMP-02 · Synthetic replay' — during a live feed it
changes to real telemetry state, and if data goes stale the motion pauses and the last known
condition is retained. The legend bottom-left explains every colour."

**[3:25 · AI Insights → Predictive, Stage 6 · H30]**
"[Next demo stage — back to AI Insights, Predictive intelligence tab] Now the forecast. If we
do nothing, the AI projects the pump crossing its screening threshold in this window:
[pause, read slowly] '8 Jul, 15:23, to 9 Jul, 22:24, Malaysia Time.' And the intervention
deadline on screen is even earlier — 8 Jul at 13:02. That's roughly seven scenario-hours from
now. Vibration is deteriorating at about 3.4 bands per day. A normal alarm tells you *today*;
this tells you your budget to act."

**[4:05 · 3D, Stage 7 · H30]**
"[Next demo stage] Time to fix. Applicable interventions — [select the bearing-related
intervention] Start guided solution. [Next through 2–3 steps] Five visual stages driven by
the *diagnosed* fault and evidence, so a junior technician follows the same correct
procedure as a senior one. [Do not walk all five — 2 steps is enough for video.]"

**[4:45 · Maintenance, Stage 8 · H30]**
"[Next demo stage] Scheduling. The AI proposes the lowest-load window that doesn't clash
with other jobs on the shared cooling circuit. [Pick the proposed window] Approve & save
plan — the plan is now recorded with its evidence."

**[5:20 · Maintenance, Stage 9 · H53]**
"[Next demo stage] Hour 53: the condition accelerates. Watch the priority queue — [hover
priority-changes] the system re-triages automatically: previous urgency kept visible, new
date proposed. The plan adapts faster than any manual planner."

**[5:55 · Maintenance, Stage 10 · H60]**
"[Next demo stage → Recovery verification tab] Repair complete. [Type findings e.g. 'Simulated
bearing inspection and approved service', tick 'Approve simulated maintenance completion',
click Record simulated completion] Recovery is NOT claimed by a human — the system only marks
it recovered after comparing later readings against the pre-service baseline under matched
conditions. If abnormalities persist, it sends you back to diagnosis instead."

**[6:35 · Impact, Stage 11 · H70]**
"[Next demo stage] The proof. Matched-condition comparison — same load, same weather —
energy back to baseline, with the recovery evaluation card. And where savings can't be
proven from labelled data, the UI says so honestly. [pause] PulsePlant watches like a patient
monitor, explains like a senior engineer, guides the fix in 3D, and verifies recovery with
data. That's how factories fix machines weeks before they break."

## Edit checklist (after recording)
- [ ] Trim dead air >2 s; keep presenter bar visible (it proves it's a labeled simulation).
- [ ] Captions on key lines: risk-window dates, "Deviation = observed − expected", recovery rule.
- [ ] Loudness-normalize voice; screen audio off if voice was separate.
- [ ] Export 1080p, test-play on phone (small text? zoom the evidence table segment in edit).
- [ ] Upload unlisted; put the URL + `DEMO_SCRIPT.md` link in the submission form.

## If a take goes wrong
- Wrong hour/screen → presenter hour slider + Previous/Next stage; cut the jump in edit.
- Render slow → keep recording silence out; the loading spinner can be trimmed to 1 s.
- 3D drag unresponsive → click canvas once to focus, then drag; or use preset view buttons.
- Blown stage 10 form → stop, Reset replay from the presenter bar, re-record only stage 10–11
  with the same speed setting; splice in edit.
