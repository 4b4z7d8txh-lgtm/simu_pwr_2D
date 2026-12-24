# PWR Startup Simulator — 2D

A browser game where you are the main control room operator of a 1100 MWe
pressurized water reactor, and your job is to take the unit from an **open,
defueled reactor vessel all the way to 100% power on the grid** — refueling,
water-solid pressurization, heatup, drawing the pressurizer steam bubble,
approach to criticality, turbine synchronization and the power ramp.

No build step, no dependencies, and the layout adapts to phones, tablets and
desktops. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000      # then open http://localhost:8000
```

It is also an installable web app: from the published site, use Install in
Chrome or Edge, or Share → Add to Home Screen in Safari. It then opens in its
own window and works offline.

## The game

Six phases, each with a live checklist in the procedure panel. Time
acceleration up to 900x for slow evolutions (a realistic ~27 °C/h heatup takes
hours of plant time); the game automatically slows down when the startup rate
gets high. Reactor trips cost points; clean operation earns them. Open the
**Operations manual** from the header for the full written procedure (per-stage
goals plus a "what drives what" cheat sheet), **space** to pause, **SCRAM** when
it all goes wrong.

### The control room

- **Plant view** (centre): a live cutaway of the unit. Water and pipes are
  coloured by temperature, flow markers move with the actual flow, and rods,
  levels, valves, pumps and the turbine follow the model. Click a component to
  jump to its controls.
- **Annunciator** (top): one window per alarm. New alarms flash until you press
  **Acknowledge**. After a trip, a red plate on the plant view names the cause.
- **Procedure** (left): phase, brief, objectives and the sequence of events.
- **P-T "chaussette" diagram** and **trend recorder** (right): switch the
  recorder to **Data** for every value as a table, and point at a trend to read
  any moment.
- **Control bench** (bottom): six control groups. Click a header to fold a
  group you don't need in the current phase.

On tablets the plant and controls scroll while alarms, the P-T diagram and the
trends stay in view. Phones get four sections (Plant, Procedure, Controls,
Trends) with the key values pinned to the top.

### Operating modes

The **Manual / Semi-auto / Auto** switch in the header sets how much the
computer does for you. Control groups the computer is driving are locked and
badged **Auto** — you watch their sliders and switches move as it adapts the
plant:

- **Manual** — the full real simulation: you operate everything, tight real
  acceptance bands (155 bar ±3, Tavg ±5 °C), every protective trip armed, the
  full 5-minute steady-state hold.
- **Semi-auto** (forgiving bands) — *you* run the **primary circuit**
  (reactivity, pressurizer, CVCS, reactor coolant pumps) while the **computer
  runs the secondary side**: steam dump, feedwater and the entire
  turbine-generator (latch, roll, sync, load). A gentle way to learn the
  reactor side without juggling the balance of plant. Replaces the old beginner
  level: wider bands, a softer pressurizer, relaxed trips and shorter holds.
- **Auto** — the computer takes the plant from an open vessel all the way to
  1100 MWe on its own, on the real plant. Accelerate time and watch; take over
  any time by switching back to Semi-auto or Manual.

The autonomous operator uses the same proven control sequence as the
regression test, so a full hands-off startup reaches full power without
tripping (`node test/autopilot_test.js`).

| Phase | What you do |
|---|---|
| 1. Refueling | Load the core, install the head, fill & vent the RCS |
| 2. Heatup | Pressurize water-solid, start RCPs, draw the bubble, heat to 155 bar / 291 °C along the P-T limit |
| 3. Criticality | Withdraw shutdown banks, dilute boron, go critical, stabilize at low power |
| 4. Power & turbine | Climb above 8%, control Tavg with steam dump, roll & sync the turbine, pick up 300 MWe |
| 5. Ramp | To 1100 MWe, keeping Tavg on program with rods and dilution |
| 6. Steady state | Hold full power within limits for 5 minutes |

### Controls

- **Reactivity**: control bank and shutdown banks (In/Hold/Out), CVCS
  boration/dilution, trip reset
- **Pressurizer**: proportional + backup heaters, spray, PORV indication
- **CVCS**: charging and letdown flows (inventory, solid-plant pressure, boron transport)
- **Coolant pumps**: 4 reactor coolant pumps (RCPs; they need ≥ 24 bar and trip on low pressure)
- **Steam and feed**: steam dump, feedwater
- **Turbine-generator**: latch & roll, sync breaker, load setpoint

## Physics model (simplified, but honest)

- Point kinetics with one delayed-neutron group (prompt-jump approximation)
  and a fixed source, so the subcritical 1/M count-rate behaviour, startup
  rate in dpm, and trip on 5 dpm are all real consequences of the model.
- Constants tuned against *La Chaudière des REP* (Framatome ANP, 2004):
  boron worth ~−10 pcm/ppm, Doppler ~−3 pcm/K, GMPP shaft power ~5.9 MW/pump
  (deposited into the primary as the heatup source — running 1–4 pumps sets a
  9–52 °C/h heatup rate under the 56 °C/h fatigue limit), Tavg programme rising
  from the no-load value to 306.5 °C by 60% load, trips on 118% flux / 169 bar /
  330 °C core outlet, saturation at 155 bar ≈ 345 °C.
- Reactivity = excess + boron worth + S-curve rod worth + moderator and
  Doppler feedback. The negative moderator coefficient makes the reactor
  naturally follow turbine steam demand, just like the real thing.
- Lumped thermal nodes: fuel, RCS coolant, SG secondary, pressurizer water,
  with saturation-curve water properties (Antoine equation).
- A live P-T "chaussette" diagram (after the French CPP temperature-pressure
  diagram) with the APR / AN-RIS-RA / AN-GV / RP operating domains, the
  plant's trail and operating point. Leaving the envelope raises the
  P-T envelope high/low alarms and bleeds score.
- Pressurizer with two regimes: **water-solid** (pressure stiff against net
  volume/expansion changes — manage with charging and letdown) and **steam
  bubble** (pressure = saturation pressure of the pressurizer water —
  manage with heaters and spray). Level comes from inventory and thermal
  swell of the loops.
- Decay heat lag, P-T (brittle fracture) limit, subcooling margin, SG safety
  valves, PORV, RCP minimum-pressure interlocks, and a full annunciator with
  reactor trip logic.

What's deliberately left out (future ideas): xenon/samarium transients,
multi-loop asymmetry, RHR system, grid events, random malfunctions.

## Tests

A headless harness drives a scripted "operator" through the entire startup
(refueling → 1100 MWe, no trips) against the same physics code the game runs.
A second harness drives the same startup with the autonomous operator
(`js/autopilot.js`) in full-auto and semi-auto scope:

```
node test/sim_test.js
node test/autopilot_test.js
node test/webapp_test.js       # offline file list matches the page
```

When you change a file, raise `VERSION` in `sw.js` and the `?v=` numbers in
`index.html` together, so installed copies pick up the new release.

## Code layout

```
index.html             layout + operations manual
css/style.css          control-room design system and responsive layouts
assets/                self-hosted B612 cockpit typeface (SIL OFL) and icons
js/water.js            saturation curve, density, latent heat
js/simulation.js       the plant model (DOM-free, used by game and tests)
js/phases.js           phase objectives and progression
js/autopilot.js        autonomous operator (drives any subset of the controls)
js/theme.js            shared canvas helpers: colours, type, temperature scale
js/diagram.js          2D canvas rendering of the plant
js/ptdiagram.js        live P-T "chaussette" diagram
js/instruments.js      trend recorder and end-of-run chart
js/panels.js           control bench, procedure, annunciator, plant data
manifest.webmanifest   name, icons and window style of the installed app
sw.js                  offline copy of the current release
js/main.js             game loop, time acceleration, mode selection
test/sim_test.js       full-startup regression test (scripted operator)
test/webapp_test.js    offline file list check
test/autopilot_test.js full-startup test driven by the autopilot
```
