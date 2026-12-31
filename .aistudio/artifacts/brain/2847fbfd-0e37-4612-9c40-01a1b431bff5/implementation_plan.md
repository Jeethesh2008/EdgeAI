# Realistic Acoustic Physics, Scenario Controls & Live Mic Test

Upgrade the dashboard simulation engine so readings glide naturally with strict acoustic class correlation, add 4 lockable quick-select presentation scenarios, and introduce a 3rd **Live Mic Test** mode that measures real laptop microphone volume via the Web Audio API with an interactive calibration slider.

## User Review & Critical Decisions

> [!IMPORTANT]
> All three workflow preferences from your clarification answers are locked into this plan. Review the summary below and approve to begin implementation.

- **Confirmed Decision 1 — Scenario Locking**: Clicking any of the 4 demo scenario buttons (**Quiet Ambient**, **Steady Traffic**, **Trigger Horn Spike (>85 dB)**, or **Construction Zone (>85 dB)**) locks the simulator onto that scenario until you manually choose another scenario.
- **Confirmed Decision 2 — DHT11 Values in Live Mic Test**: Because a laptop has no physical DHT11 sensor, **Temperature** and **Humidity** continue gentle simulated drift around **29.0°C** (±0.1°C) and **62% RH** (±0.5% RH) while sound level and classification come live from your microphone.
- **Confirmed Decision 3 — Microphone Calibration**: **Live Mic Test** uses balanced default sensitivity paired with an inline **Calibration Offset slider** (plus a live peak/RMS meter preview) so you can tune clap or music playback levels to comfortably cross 85 dB on any laptop microphone.

## 1. Overview & Core Concept

- **What It Does**:
  1. Replaces abrupt random jumps in Demo Simulator mode with smooth physical drift tied strictly to each sound class's decibel band, realistic dominant confidence scores (75%–92%), and slow environmental micro-climate drift.
  2. Adds 4 one-click scenario controls in the simulator toolbar so you can hold the room quiet, show moderate traffic, or trigger distinct >85 dB alerts on command.
  3. Adds a **Live Mic Test** mode alongside **Demo Simulator** and **Live Backend** that captures real-time audio from `navigator.mediaDevices.getUserMedia`, computes smoothed RMS and peak dB SPL approximations, classifies sound classes dynamically from measured dB and transient energy, and drives the exact same gauge, confidence bars, alert banner, trend chart, and 1-minute saved log.
- **Target Audience / Persona**: Engineering presenter running a live project demonstration on a laptop who needs realistic baseline behavior, deterministic alert demos on command, and live physical verification via clapping or speaker playback.
- **Key Value**: Eliminates erratic fake telemetry, guarantees repeatable demo moments during Q&A, and proves the entire alerting and analytics pipeline reacts instantly to real-world sound.

## 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Demo Simulator Mode (Default)**:
     - The dashboard boots into a smooth **Steady Traffic** baseline (62–78 dB) with calm 1-minute seeded history so no alert pops on arrival.
     - Selecting any of the 4 scenario buttons highlights it as active and smoothly ramps the gauge needle, probability bars, and dB line toward that scenario's physical range (±1.5 to 3.0 dB per update):
       - **Quiet Ambient** → 40–55 dB (`Ambient` dominant)
       - **Steady Traffic** → 62–78 dB (`Traffic` dominant)
       - **Trigger Horn Spike (>85 dB)** → 82–95 dB (`Horns` dominant, ramps immediately above 85 dB so alerts fire right away on command)
       - **Construction Zone (>85 dB)** → 84–98 dB (`Construction` dominant, sustained elevated/critical impulses)
     - A presenter can also pause/resume the stream or toggle alert audio at any time.
  2. **Live Mic Test Mode**:
     - Clicking **Live Mic Test** in the top-bar segmented mode switcher displays a compact inline control strip directly beneath the context bar showing **Microphone Status**, **Start / Stop Mic**, an **Input Calibration Slider** (e.g., `-20 dB` to `+25 dB` offset, default balanced `+0 dB`), and a **Peak / RMS readout** bar so the user immediately sees microphone responsiveness.
     - Requesting microphone access updates status cleanly (`Requesting permission` → `Listening` or a clear inline permission-denied / no-device error banner with a one-click return to Demo Simulator).
     - Live audio is sampled rapidly (~10–15 fps internally for peak clap capture so brief claps are never missed), emitting smooth gauge/meter updates and triggering the >85 dB banner and chime immediately on threshold crossings while still collapsing saved history, trend chart points, and CSV rows to **1-minute timestamp buckets**.
  3. **Live Backend Mode (Preserved)**:
     - Continues polling `http://localhost:8000/api/latest` and `/api/history` or connecting over WebSocket with zero regression.
- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Existing precision dark engineering instrumentation style — deep slate/navy surfaces, crisp hairline borders, single calibrated cyan telemetry accent, and semantic status colors paired with explicit text labels.
  - *Color Palette & Mood*: Dominant `#070B14` canvas, `#0E1525` panels with `#1C2740` 1px borders, `#06B6D4` cyan active indicators, Emerald `<65 dB` (`Normal`), Amber `65–85 dB` (`Elevated`), Crimson `>85 dB` (`Critical`).
  - *Typography & Hierarchy*: Existing `Plus Jakarta Sans` UI display face paired with `IBM Plex Mono` (`tabular-nums`) for all fluctuating dB, probability, latency, temperature, humidity, and calibration offset numbers.
  - *Component Styling & Layout*: Flat single-elevation control strips directly below the context bar matching the existing Live Backend bar; scenario buttons use a tight segmented dark group with clear active highlight and single-line `whitespace-nowrap` labels (`Quiet Ambient`, `Steady Traffic`, `Horn Spike`, `Construction` — with crisp tooltip/aria titles and explicit `>85 dB` cue on the two alert buttons).
- **Interactive Feedback & Motion**:
  - Smooth needle easing (`transform`) and probability bar scaling (`scaleX`) match the calmer ±1.5–3 dB physics so transitions look like a calibrated physical meter instead of flickering.
  - Active scenario buttons transition cleanly within 150ms.
  - Live Mic Test includes a compact real-time input level rail so even quiet rooms give clear visual feedback before clapping.
  - Clean empty/error/permission states if mic access is blocked or unavailable in the browser iframe.

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Smooth Physics Engine with Bounded Velocity**:
  - *Chosen Approach*: Each tick steers dB toward a drifting target inside the active class's exact band (`40–55`, `62–78`, `82–95`, `84–98`), clamping step delta to `1.5–3.0 dB` per tick (with an immediate initial jump on explicit >85 dB scenario triggers so a presenter never waits multiple ticks for the alert demo).
  - *Why*: Eliminates jarring synthetic jumps while guaranteeing that clicking Horn Spike or Construction Zone feels responsive and immediately demonstrates the >85 dB alert banner.
  - *Alternatives Considered*: Pure unconstrained Gaussian noise (feels jittery and can drift out of the labeled sound class range).
- **Decision 2 — Web Audio RMS + Transient Crest Classification for Live Mic Test**:
  - *Chosen Approach*: Combine smoothed RMS energy (converted from dBFS to an intuitive 30–120 dB display scale plus the user's calibration slider) with a short peak-hold detector to catch fast hand claps, and map measured level + sudden energy spike ratio into realistic probabilities across `Ambient`, `Traffic`, `Horns`, and `Construction`:
    - `<58 dB` → `Ambient` dominant
    - `58–80 dB` → `Traffic` dominant
    - `>80 dB` with sharp transient peak (clap/horn) → `Horns` dominant
    - `>80 dB` sustained high energy (music/drilling/continuous noise) → `Construction` dominant
  - *Why*: Feels remarkably accurate and intuitive during live laptop demos without requiring heavy ML model downloads or server round-trips.
  - *Alternatives Considered*: Pure RMS polling every 1.5s (frequently misses short <150ms hand claps completely).
- **Decision 3 — Preserving 1-Minute Saved Timestamps Across All 3 Modes**:
  - *Chosen Approach*: Every mode feeds the existing dashboard ingestion pipeline, which updates live cards instantly while persisting strictly one peak/latest entry per 1-minute bucket (`HH:MM`) in the chart, event table, alert history, and CSV export.
  - *Why*: Keeps the previous requirement intact across Simulator, Live Backend, and Live Mic Test modes.
- **Decision 4 — Frame Permissions & Safe Teardown**:
  - *Chosen Approach*: Declare microphone frame permission in applet metadata and explicitly stop all `MediaStream` tracks and close the `AudioContext` whenever leaving Live Mic Test mode, stopping the mic, or unmounting.
  - *Why*: Releases the laptop's microphone indicator light immediately and prevents leaked audio contexts.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architecture & Component Diagram**:
```text
┌──────────────────────────────────────────────────────────────────────┐
│                         Top Status Bar                               │
│  Title · Node Status  │  [Demo Simulator | Live Backend | Live Mic]  │
│                       │  [Alert Sound]  [Export CSV]                 │
└───────────────────────┴──────────────────────────────────────────────┘
          │                          │                         │
          ▼                          ▼                         ▼
┌───────────────────┐    ┌───────────────────────┐   ┌──────────────────┐
│  Scenario Strip   │    │  Live Backend Strip   │   │  Live Mic Strip  │
│  · Quiet Ambient  │    │  · URL (localhost)    │   │  · Start / Stop  │
│  · Steady Traffic │    │  · HTTP / WebSocket   │   │  · RMS/Peak Bar  │
│  · Horn Spike     │    │  · Reconnect          │   │  · Calibration   │
│  · Construction   │    │                       │   │    Slider (-20/+25)
└─────────┬─────────┘    └───────────┬───────────┘   └────────┬─────────┘
          │                          │                        │
          ▼                          ▼                        ▼
┌───────────────────┐    ┌───────────────────────┐   ┌──────────────────┐
│ Smooth Physics    │    │ Fetch / WebSocket     │   │ Web Audio API    │
│ Simulator Engine  │    │ Payload Normalizer    │   │ Analyser + Crest │
│ (±1.5-3 dB drift, │    │                       │   │ Detector + Slow  │
│ 75-92% conf, slow │    │                       │   │ DHT11 Drift      │
│ DHT11 drift)      │    │                       │   │                  │
└─────────┬─────────┘    └───────────┬───────────┘   └────────┬─────────┘
          └──────────────────────────┼────────────────────────┘
                                     ▼
             ┌──────────────────────────────────────────────┐
             │        Unified Telemetry Ingestion           │
             │  · Live Cards (immediate: gauge, probs, DHT) │
             │  · 1-Min Buckets (chart, table, CSV, alerts) │
             │  · >85 dB Banner + Audio Chime               │
             └──────────────────────────────────────────────┘
```

- **Data Model & State**:
  - **Scenario Type**: `Ambient | Traffic | Horns | Construction`, locked via state until the user clicks another button.
  - **Physics State**: Current smoothed `db`, moving target inside the active class's range, slow `temp` (`29.0°C ± 0.1°C` per step, gently bounded around `27.8–30.4°C`), slow `humidity` (`62% ± 0.5% RH` per step, rounded cleanly for display while tracking fractional drift internally so it doesn't freeze at integer steps!).
  - **Probabilities**: Active dominant class sampled between `0.75` and `0.92`, adjacent realistic classes sharing the remaining `0.08–0.25` weighted by proximity in dB intensity, guaranteed to sum to `1.00`.
  - **Live Mic State**: `micStatus` (`idle | requesting | active | error`), `micError`, `calibrationOffsetDb` (default `0`, range `-20` to `+25`), instantaneous RMS preview level, and peak-hold value for clap capture.
- **Interactive Component & State Mapping**:
  - **Mode Switcher**: Switching away from **Live Mic Test** cleanly stops mic tracks and resets `micStatus`; switching into **Live Mic Test** shows the calibration bar and provides a clear **Start Microphone** trigger (avoiding unexpected permission prompts until the user clicks or explicitly enters the mode).
  - **Scenario Buttons**: Clicking any scenario updates `activeScenario`, logs an immediate transition step (jumping directly into `87–93 dB` when activating either `>85 dB` alert scenario so the alert banner and chime fire immediately), and keeps the simulator smoothly oscillating inside that band on every subsequent 1.5s tick.
  - **Calibration Slider**: Adjusts the dB mapping offset live without restarting the microphone stream, immediately updating the RMS/peak indicator and gauge output.
  - **Pause / Resume**: Available in Demo Simulator mode (and mirrored by Start / Stop Mic in Live Mic Test mode).
- **Key Sequences & Integrations**:
  - Uses standard browser `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })` (with fallback to `{ audio: true }` if constraints are rejected) so laptop OS auto-gain doesn't squash claps and loud sounds.
  - Requests the `microphone` permission capability in applet metadata so embedded preview frames permit audio capture cleanly.
