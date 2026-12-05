# dj-vj — Design

Automatic, music-reactive visuals for home DJ sessions, projected on the wall while playing rekordbox on a DDJ-FLX4.

*Agreed 30 September 2026. Supersedes an earlier brainstorm brief, which was written without knowledge of how the sessions actually run.*

---

## 1. Purpose

The projector currently shows pre-recorded YouTube loops that ignore the music. This project replaces them with visuals that follow what is playing — pulsing with the beat, calming in breakdowns, opening up at drops — without anyone touching the laptop during a set.

The longer-term aim is creative: start with a curated look, then grow into visual scenes of my own, written as code, in the direction of Max Cooper's work.

### Where it runs

| Situation | What it demands |
|---|---|
| Solo sessions at home | Can tolerate tinkering; this is also where new scenes get tried |
| Back-to-back with another DJ at home | Always on my Mac, rekordbox and FLX4 — so one capture point covers every DJ |
| A house party at home | Fully hands-off; must never show the desktop, flash dangerously or need rescuing |

Portability to other venues is **out of scope**.

### Hardware and software (inventoried 2026-09-30)

| Item | Detail | Design consequence |
|---|---|---|
| Laptop | MacBook Air M4, 10-core, 16 GB, macOS 27.0 | **Fanless** — sustained GPU load throttles. Rendering must be light and self-governing |
| DJ software | rekordbox 7.2.16 | Stays untouched; visuals only listen to a copy of its master output |
| Controller | Pioneer DDJ-FLX4 | Remains rekordbox's audio device for master and headphone cue |
| Projector | 1080p, HDMI via adapter, ~55-inch image on a wall | 1080p is the ceiling; 720p upscaled is acceptable |
| Music | Spotify inside rekordbox, or downloaded files — **every set so far is streamed** (2026-10-03) | Must work fully offline with downloaded files. A real set cannot be recorded (§8) or analysed per track in advance: there is no local file |
| Installed | Google Chrome, Node 24, Python 3.14, uv, ffmpeg, BlackHole 2ch (2026-10-01) | — |

### Musical context

Progressive, hypnotic and driving techno, plus house. Long blends, controlled energy shifts, restraint, narrative sets, minimal vocals. Tempo typically 120–135 BPM, four-on-the-floor — which is what makes audio-only beat and energy detection viable in V1.

---

## 2. Requirements

### Behaviour

| # | Requirement | Version |
|---|---|---|
| R1 | Visuals pulse with the beat (kicks, bass, hats) | V1 |
| R2 | Visuals track the energy arc: breakdowns calm and sparse, drives tighter, peaks open up | V1 |
| R3 | The scene pool is chosen by what the audio can show (§5) — peak for sustained heavy peaks, dark for a held fast tempo, breakdown, interlude, main for everything else — and each pool's scenes are the user's picks (§6, 2026-10-10). Until then a visual family per moment: psychedelic liquid for peaks, organic/mathematical for breakdowns, geometric light otherwise | V1 |
| R4 | Within a pool, the scene changes every 64 bars (~2 minutes), on a bar boundary, with a crossfade | V1 |
| R5 | Silence shows a slow ambient drift scene, never a frozen frame or the desktop | V1 |
| R6 | Fully automatic — no controls during a set; the only key is quit | V1 |
| R7 | One icon starts a session: checks, audio routing, fullscreen on the projector | V1 |
| R8 | Full-screen flashes capped at about 3 per second; no sustained strobe | V1 |
| R9 | Sets can be recorded and rendered to video afterwards | V1.1 |
| R10 | A newly loaded track brings a new scene once it becomes audible — once per track, so a long blend does not fire twice | V2 |
| R11 | Scene changes land on true bars and phrases | V3 |

### Constraints

- **£0 software, no new hardware.**
- **The DJ workflow is sacrosanct.** Master output, headphone cue, cue/master mix and every controller function must behave exactly as they do today. The visual system only ever listens to a *copy* of the master mix. If it crashes, the music continues.
- **Offline-capable** with downloaded tracks. Spotify is supported where capture works, not required.
- The drum machine and DJ Set Architect are **out of scope** — neither is a dependency, and the drum machine's audio not appearing in the visuals is acceptable.

### V1 definition of done

A one-hour set (the user's real set length — changed from two hours on 2026-10-02) in which nobody touches the laptop after clicking the icon; breakdowns are clearly calmer than peaks; nothing crashes or shows the desktop; the Air never stutters from thermal throttling; at least three scenes per family; master and headphone cue unaffected throughout; and quitting leaves the Mac's audio exactly as it was before launch.

---

## 3. Approach and rejected alternatives

**Chosen: a browser engine.** A local web app running fullscreen in a dedicated Chrome window on the projector, analysing BlackHole audio with the Web Audio API and drawing scenes with WebGL2 shaders. Every scene is original code; the psychedelic family was provided by Butterchurn (MIT-licensed WebGL port of MilkDrop) until 2026-10-09.

Why: fastest loop for writing scenes (save a file, see it on the wall), all three visual families available from day one, and the same scene code serves both live playback and after-set video rendering.

**Butterchurn was dropped 2026-10-09.** It was unmaintained (last stable release March 2019), not deterministic (§8), and after the first live set on the swarm build the user judged its presets low quality next to the swarms and wanted them gone. Nine presets the user kept were rebuilt as swarms (§6); the rest were cut. Phase-out had been agreed 2026-10-08 on a rule of four kept originals each for peaks and interludes; the user chose to drop all presets at once instead.

| Alternative | Why not |
|---|---|
| **Native Python** (aubio + moderngl) | Better beat tracking and an easy Ableton Link path, but no Butterchurn (the deciding factor in 2026-09, moot since 2026-10-09) and slower visual iteration. Held in reserve: if browser analysis proves too crude, analysis alone moves into a Python helper and the rest of the design stands |
| **projectM with a wrapper** | Fails the "own scenes as code" goal — MilkDrop preset language is obscure — and energy-based preset choice would mean driving the library API, not the app. The packaged macOS build also cannot capture local application audio (projectMSDL 2.0 pre-release notes), so BlackHole is needed regardless |

---

## 4. Architecture

```
rekordbox ──► DDJ-FLX4 (speakers + headphones, unchanged)
    └─ PC MASTER OUT ──► BlackHole 2ch
                              │
          Chrome, fullscreen on projector (localhost page)
          ┌───────────────────┴────────────────────────┐
          │ capture ──► analysis ──► clock              │
          │                 │          │                │
          │                 ▼          ▼                │
          │              director ──► compositor ──► canvas
          │                 │          ▲                │
          │                 │       scenes/             │
          │                 ▼                           │
          │              recorder (audio + scene log)   │
          └─────────────────────────────────────────────┘
launcher (one icon): pre-flight checks → local server → Chrome on projector
```

### Units

| Unit | Responsibility | Interface |
|---|---|---|
| **capture** | Find the BlackHole input by device label and open it | Emits one `MediaStream` / `AudioNode` |
| **analysis** | Per-frame features, the character and breakdown events (§5) | `Features` object each frame |
| **clock** | Beat, bar and 64-bar counters. V1 derives them from kicks; V3 swaps in Ableton Link behind the same interface | `{bpm, beat, bar, beatPhase}` |
| **director** | Chooses which scene is shown and when to change (§6); logs every decision | "Show scene X, crossfade over N beats" |
| **scenes/** | One module per scene (§6) | `init`, `render`, `dispose` |
| **compositor** | Renders outgoing and incoming scenes, crossfades, applies the flash limiter and render scale | Final frame to canvas |
| **recorder** | Streams mix audio and the scene log to the server (V1.1) | Files under `recordings/` |
| **server** | Python standard-library HTTP server: serves the built page, receives log and recording chunks, exposes `/quit` | Local HTTP |
| **launcher** | Shell script wrapped as a macOS app icon (§7) | One click |

### Stack

- TypeScript, Vite for development (hot reload onto the wall), built static files for sessions.
- WebGL2 with a small shared helper; **no 3D library in V1**. Tunnels and wireframes are achievable in shaders; a library is added only when a scene genuinely needs one.
- Vitest for automated tests.
- A local server is required because Chrome only allows microphone/audio-input capture on secure origins; `localhost` counts, `file://` does not.

---

## 5. Audio analysis and the character model

*Revised 2026-10-01 after spike 2 (`spike-findings.md` §2): a single energy score could not separate deep / driving / peak. Everything below was tuned on one 29-minute set of my own (`spike/analyse.py` is the reference implementation to port).*

### Fast features (every frame)

- **Bands** from the analyser's FFT: sub (~20–60 Hz), bass (~60–150 Hz), mids (~150 Hz–2 kHz), highs (~2 kHz+). Sub and bass must stay separate — peak detection is their ratio.
- **Automatic gain:** each band is normalised against its own rolling range over ~30 seconds. Visuals then behave the same for loud and quiet masters (spike 1: the copy is taken after the channel faders but before the master knob). It feeds the visuals only — the character model uses band *ratios*, which read the same at any playing level.
- **Kick onset:** a spike in **sub-band** flux above an adaptive threshold (trailing 2 s), kept only if the sub level is at least its median over the last 60 s. The sub band alone, because a rolling bassline in 60–150 Hz hid real kicks; the 60 s gate, because a 2 s threshold sinks with the bass in a breakdown and leftover low end kept counting as kicks.
- **Motion features** (`analysis/motion.ts`, 2026-11-12), what the swarms dance with: **groove** (0..1) eases over ~2 s toward the character's level — main 0.6, dark 0.85, peak 1.0 — while the kick plays (two kicks within 2 beats, so a lone kick in a breakdown does not start it), and toward 0 once it stops — *since 2026-11-16* it jumps to its level on the second kick of a drop and falls over 0.5 s once the kick has been out a whole bar (both eased over 2 s, and drops and breakdowns read as late in the 2026-11-15 set); **tension** (0..1) grows from 1 bar after the kick stops to full at 16 bars, scaled 0.6–1.0 by the smoothed highs (a riser), and falls to 0 within 0.5 s of the kick's return; **tensionTurn** is the angle tension has turned so far, which only grows, so a form never spins back at the drop; **sinceDrop** counts from the first kick 4+ bars after the kick last *playing* (two kicks within 2 beats), so a lone fill kick in a breakdown cannot take the real drop's burst — it gets one of its own, bursts at least 2 bars apart. No build before the first kick, in silence or an interlude, or past 32 bars out (2026-11-12 review: idle and interludes spun and brightened as if building). Without a tempo, beats are counted at 128 BPM. *The build-up rule is a first guess, untested against a real build until a live set.*

### Beat clock (V1)

- Tempo from inter-kick intervals: **each interval is folded by octaves into 115–150 BPM before taking the median**, and intervals that will not fold into range are dropped. Folding the median instead fails on missed kicks — alternating one- and two-beat gaps give a 1.5-beat median (85 BPM at 128) that no octave fold reaches.
- Phase follows each detected kick with a small correction (a simple phase-locked loop).
- **Known limitation:** V1 counts four-beat groups from wherever it locked on, not from the true downbeat. Its "bar lines" can be one to three beats off, so a change may land mid-phrase. Crossfades of four or more beats mask most of this. V3 fixes it with Ableton Link.

### Second hearing (2026-11-16, listening only)

The kick detector and beat clock above read six band levels once per drawn frame and know a beat only as a kick in the sub-bass, inside 115–150 BPM. A second hearing now runs beside them — **nothing on the wall follows it yet**:

- **Onsets on the audio thread** (`analysis/onsets.ts` in `audio/onsets.worklet.ts`): every sample, 172 hops a second, how far each band rose since the last hop — low, mid and high for the pulse, and the sub-bass (25–65 Hz, from a 2048-sample window) for the kick.
- **Tempo by how well the pulse repeats** (`analysis/tempo.ts`): the autocorrelation of the last 8 s at every tempo from 60 to 200 BPM, counting a tempo's repeats at 2, 3 and 4 beats too — a true beat has them, a 3/4-beat off-beat figure does not. A mild lean toward 120 chooses between a tempo and its double; a tempo is left only for a rival that scores 15% better for 2 s.
- **The beat's position** from the sub-bass alone, and only while a beat train gathers 1.5× the average — with no kick it runs free at the tempo.
- **The kick**: the sub-bass rising past its last 1.5 s and, one hop later, reaching within 12 dB of its recent peak. **Kick presence** is the share of the last 8 beats with a kick on the beat.
- **Logged every session**: its reading per frame (`e` in `features.jsonl`) and its raw hops, a row a second (`hops.jsonl`, ~20 MB an hour) — the only way to tune it on a streamed set, which cannot be recorded.

Measured on synthetic loops and one recording (spike-findings §12). **Do NOT switch the wall over on that evidence.** On a hard-techno set in the user's style its tempo is far steadier (96.5% of seconds against 85.8%), but its kick is no better than the old detector's, it reads 2/3 of the tempo for spells where the beat is weak, and in rumble its beat sits ~70 ms early. The character model, breakdown flag and dark rule are also all tuned to the old detector's kicks. The likely first step is to take **tempo alone** from it; decide after a set of the user's own, compared from the logs (§11).

### Character

My levels are characters, not points on one scale: **driving** is a continuous kick with bright tops, **peak** is weight — a heavy low end and tension-and-release — and **dark** is where my sets turn harder and faster later on. *Revised 2026-10-10:* "deep" was first pictured as sparse and spacious, but asked what "deeper/darker" means in my sets, the answer was harder and faster, and my rekordbox history shows the tempo climbing through a set (spike-findings §9). The model outputs three characters plus events; each shows its own pool of scenes (§6):

| Output | Signature | Pool |
|---|---|---|
| **peak** | Sub dominates bass (20–60 Hz over 60–150 Hz) while the kick plays | peak |
| **dark** | Played tempo held at 136 BPM or more, or 7 BPM above the set's opening tempo if that is lower (never under 130); it ends 7 BPM under the fastest it held: median over the last 120 kick-playing seconds | dark |
| **main** | Everything else with a kick | main |
| **breakdown** (event) | Kicks absent for 8 bars | breakdown |
| **surge** (event) | Over the last 4 s against the median of the 26 s before, loudness up 4 dB **or** highs (2–16 kHz) up 6 dB, with a kick in the last 2 s — the only decision that hears above the bass | **None since 2026-10-09** — detected and shown on the overlay only. It lifted main to a preset, which was the main route into psychedelic in the 2026-10-09 set (12 surges an hour): presets early in the set, on slow tracks, and swarms cut off 2–26 s after arriving |
| **idle** (event) | Near-silence for 3 seconds | Idle drift |
| **interlude** (event) | Smooth sound: 30 s busyness under 0.9 and the last 8 s too, held 15 s; ends when the last 8 s go above 1.3. Busyness is the mean dB rise per frame over bass, mids and highs (silent seconds left out) | interlude |

| Rule | Detail | Why |
|---|---|---|
| Measured only while the kick plays | Sub-dominance is the mean of sub/bass (dB) over the last 60 kick-playing seconds; it holds its value through breakdowns | Peak has breakdowns of its own (22:00–23:30 in the tuning set); averaging them in made the character flicker with every breakdown |
| Fixed threshold | 3.2 dB in the tuning set; stored in a config file | A consistently heavy set should stay peak, not be re-labelled relative to itself |
| **Slow in, fast out** | Peak only after sub-dominance has held above threshold for 60 kick-playing seconds, and never in the set's opening (the 600 kick-playing seconds dark learns its opening tempo in — 2026-11-19: a false peak 3 minutes into a 123 BPM opening); back to main as soon as it drops | A low-pass filter sweep cuts 60–150 Hz but not the sub, faking sub-dominance for as long as the sweep lasts — and I ride the filter regularly in builds and blends. No static spectral check told a filtered stretch from a dark peak track |
| **Breakdown** | Kicks absent for 8 bars (15 s without a tempo) → the breakdown pool at the next bar line | Breakdowns are the moment people notice. 2 bars (until 2026-10-02) caught transition gaps, fills and soft kicks: a live set flipped scenes every few seconds (spike-findings §6) |
| **Drop** | Kicks return after a breakdown → back to the music's own pool (main, dark or peak) immediately (§6 director rules) | So is the drop. Until 2026-10-10 every drop landed on peak, which put psychedelic scenes on screen for 22 of 66 minutes of a relaxed set (spike-findings §10) |
| Idle | Near-silence for 3 seconds | Stops, pauses and B2B handovers |
| **Dark by played tempo** | Added 2026-10-10 (spike-findings §9). The median of the clock's tempo over the last 120 kick-playing seconds, once 60 are in (`CONFIG.dark`); dark at ≥ 136, or sooner at 7 BPM above the set's opening tempo (the median of its first 600 kick-playing seconds, fixed once known). **The same step back down** (user, 2026-11-16: "if we drop 7 bpm, the set of visuals changes again"): dark ends once the tempo is 7 under the fastest it held while dark, and starts again 7 above the slowest since — from then on 136 no longer counts by itself, or a set easing from 145 to 138 would turn straight back. **Never under 130** (a first guess, no set tests it): a slow opener, or a slow track after a dark spell, would otherwise start dark in the 120s. Seconds without a kick or without a tempo add nothing, so dark holds through breakdowns and stretches the clock loses | A 60 s window let one 30 s tempo misread drop dark for 45 s on the 10-02 replay. **Absolute first** (user, 2026-10-10): a set that is fast from the first track is dark from the start, as a consistently heavy set stays peak. **Relative as well since 2026-11-16:** the 2026-11-15 set climbed 126 → 135 and felt harder and darker to the user for its last 30 minutes, yet 136 gave it 3 minutes of dark and main's 15 scenes went round twice. Replayed over the tempo logged in seven sets, +7 turns that set dark at 36:50, the 10-12 set (opened at 118) at 29:29 instead of 40:14, leaves the three sets that pass 136 starting within a minute of where they did, and leaves the relaxed 10-10 and 10-17 sets main; the step down holds dark through dips of a few BPM that used to break it (10-27: 32:35–54:13 unbroken) — on 10-30 a slow track at 51:41 gives two dark flickers of 21 s and 2 minutes on the way back up, the first shorter than the director's 60 s stay; +6 would turn 10-10 dark for 14 minutes. Not a clock either — on 10-02 dj-vj was launched 75 minutes into the set |
| **Interlude by busyness, not by kicks or tempo** | Added 2026-10-03 (spike-findings §7). Precedence: idle, interlude, breakdown, peak, dark, main | Ambient music fakes kicks (drone swells, ripples in an empty sub band) and the clock folds any gaps into a plausible tempo, so "no kick" and "< 115 BPM" never fire; rumbling techno hides its kick from every sub-band beat test tried. Busyness never fell below 1.03 over 30 s in the user's sets and sat under 0.9 for ~90% of an ambient mix |

**Known limitations (accepted 2026-10-01):**

- **Sparse and driving are indistinguishable** — loudness, kick continuity, brightness, mids and sub all overlap. *Since 2026-10-10* the user's later, "deeper" stretches are told apart by tempo (dark, above); what stays invisible is a section that is sparse but fast, or dense but slow.
- **Dark is tuned on one set** (set 4, 10-02, dark minimal at 129–139: dark 17:39–52:38, with peak outranking it 35:05–36:34, and 54:27–end). A fast Max Cooper-style set reads dark too, by the user's rule. **In rumble the clock does not go silent** — once it has a tempo it keeps one, possibly a misread from mostly off-beat kick gaps (§7) — so a long misread stretch can push the median below 133 and drop dark. On set 4's heavy rumble (minutes 44–47) the clock read 134–139 and dark held; untested on heavier rumble.
- **About 2 minutes' lag into peak** (one minute to fill the window, one minute of entry hold), and **peaks shorter than ~2–3 minutes stay geometric** — the tuning set's 2-minute closing peak was never detected.
- **A bright peak reads as main** — e.g. an acid-heavy peak with a punchy mid-bass rather than a sub. My usual peaks are dark and sub-heavy, so this was accepted.
- **A filter sweep longer than ~1 minute can still fake peak**, and an EQ bass swap lowers sub-dominance during blends.
- **An interlude starts ~27 s into smooth music mid-set, ~25 s into a session that opens on it, and ends ~10–20 s after the music turns busy.** At a session's start the 30 s window is read from 10 s in (`interlude.minS`) — it used to wait to fill, 44 s on 2026-10-10. Mid-set entry was left slow by choice (2026-10-11): a 20 s window with a 10 s hold would cut it to ~20 s but let an 18 s smooth patch become an interlude, and no ambient recording is on hand to test the gain. A long smooth breakdown (≥ ~25 s) becomes an interlude, and one can start just as the kick returns if the hats have not (Waterworks 58:06–58:40). **The tuning set (10-01) reads interlude 25:42–28:14**, over a stretch the user labelled a mostly-breakdown deep closing and then peak — a false interlude, present since busyness was added. Busyness is frame-to-frame, so it assumes ~60 fps.
- **Broken-beat passages (DnB, patchy drums) read as main.** The user wants them muddy and messy (15 picks noted 2026-10-03), but no tested measure tells broken drums from a steady kick on the user's sets: kick-interval regularity, beat coverage and pulse clarity all failed on set 4 (spike-findings §7). Deferred.
- **Tempo stays folded into 115–150 BPM.** 75–150 was agreed, then dropped on data: ~20% of detected onsets in the user's sets sit 3/4 of a beat apart, which 75–150 reads as ~85 BPM (spike-findings §7).

### Hands — the FLX4's MIDI (Phase 2, agreed 2026-11-19)

The engine reads what the user's hands do on the FLX4 as **evidence about the music** — when a track comes in, when a build is made by hand, when it drops. **Nothing on the controller steers the wall directly** (user's pick, 2026-11-19): the user mixes as they always do and the wall stays fully automatic. Reading beside rekordbox leaves it untouched in either start order, and the messages are mapped (spike-findings §13).

- **Read in the wall page** (Web MIDI, `audio/midi.ts`; the model is `analysis/hands.ts`), not by a helper: one clock with the sound, and every message goes to the session log (`midi.jsonl`, raw bytes and session time), so a set replays with the hands in it — the tuning and after-set rendering (V1.1) need that. Read-only: never an output, no sysex. **Chrome keeps the Web MIDI grant under the `midi_sysex` content setting even for plain MIDI** — a `midi` exception was refused headless (2026-11-19) — so the launcher writes `midi_sysex` beside the mic grant; without it the page logs `midi-unavailable`. **No FLX4, or one lost mid-set, is exactly V1** — every rule below falls back to the sound alone.
- **A control's position is unknown until it moves** — the FLX4 sends only changes. A low EQ or filter that has not moved counts as centred. A blend starts only when a fader **known to be down** rises (its first message near 0) — touching the playing deck's fader at the top must not start one. A fader that has not moved counts as up only as the *other* deck of a blend, and only if sound was already playing a bar before the rising fader left the bottom (`hands.bottom`) — the set's first deck, opened from silence, passes the idle line while still under `upAt`, and would otherwise blend with the silent untouched deck (review, 2026-11-19) — the deck playing at launch was set before it, and the set's first blend would be missed — and as down for builds, so an untouched second deck does not turn every cut into a bass swap.
- **What is audible: the channel faders, EQs and filters** (user, 2026-11-19: the crossfader is not used). A deck is up when its fader is above `hands.upAt`; how much of it is heard — its **sound left** — is fader × EQ (each band's knob against centre, boosts as centre, weighted `eqWeights`: bass half) × filter (1 at centre, 0 fully turned). Faders alone failed at the first set with hands (2026-11-19): the user mixes with both faders full for minutes and takes the old track out on its EQs and filter, so a fader split held an even, unreadable mix for 2 and 4 minutes. Play, cue and load are logged only: a paused deck with its fader up is rare, and a load or a headphone cue must change nothing.

**Blends** (the user, 2026-11-19: an ambient overlay on a heavy track, two minimal tracks run together for minutes, and an outro under an intro — and "the visuals should represent that a new song is being faded in rather than just completely changing"):

| Moment | On the wall |
|---|---|
| A deck's fader rises past `upAt` and stays up `holdBars` (1) while the other deck plays throughout | **A blend starts**: a scene from the pool the music wants now joins the one showing — not the pool of a change still waiting out `minStayS` (2026-11-19: peak had ended, and the blend brought in a peak scene that held four minutes). The dots peel off one form and gather into the other (user's pick of three looks, 2026-11-19). A tease or fader chops shorter than the hold start nothing (2026-11-19: six chops in 3 s changed the scene three times) |
| While the old deck still sounds | The new form's share grows with the new deck's part of the sound left, `rel = new / (old + new)`: `minority` (0.3) at an even blend, rising to 1 as the old deck is taken out, eased over `blendEaseBeats`. **It only grows** (user, 2026-11-19: "the new song will only be the one playing in the future") — the old deck's knobs coming back up keep it where it got to. Replayed on that set: 0.07 → 0.16 as the new deck's EQ came in, 0.55 after the bass swap, ~0.7 for a minute, then the handover |
| Whichever comes first: the old deck's sound left under `goneAt` (0.2) for `holdBars` — its fader down, or EQ'd and filtered out with the fader still full; **the bass swapped** for `holdBars` — the new deck's low knob at or over `bassIn` (0.375), the old one's at or under `bassOut` (0.125); or **`maxBlendBars` (16) after the new deck was first heard** | **The new track has taken over** once the eased share reaches 1: the new scene owns every dot, and its 64 bars count from here (`track` in the scene log). The old deck's sound alone was the handover from 2026-11-19, the user's pick then; on 2026-12-04 blends held two forms for a median 65 s, 31 minutes of the set ("the visual in the back appearing for way too long", neither "taking centre place"), and the user took the bass swap or a 16-bar cap. Replayed, every blend of that set handed over in 18–43 s. The cap counts from the first frame the new deck has sound left — the user raises the fader with its EQs killed, and opens them later |
| The new deck's fader stays under `upAt` for `holdBars` first | **Abandoned**: the old scene keeps the wall — the very showing it left, palette, picks and life cycle as they stand (`blendedBack`), not a fresh one of the same seed. Only the fader abandons: until 2026-12-04 a share of 0 did too, so a fader raised with its EQs at zero ended five blends of that set on their first frame. A lost FLX4 ends a blend with whichever form holds most of the dots |
| After a handover | No rise from inside the blend carries over (a chop of the new fader then started a second blend at once, replay of 2026-12-04). The deck left on the wall starts no blend of its own — a dip of its fader is a chop — unless it stays down `wallOutBars` (4), a track pulled out, so the next brought in on that deck blends (2 s against 37 s on that set) |
| During a blend, or while a fader is rising (`HandsReading.rising`, the bar before a blend can start) | Rotation and character changes wait for its end; silence still goes to idle. The rising fader is 2026-12-04's: three rotations fell 1–2 s before a blend brought in yet another scene. The engine cannot hear the new track alone, so the incoming scene comes from the music's pool — an ambient overlay gets no interlude scene until the heavy track is out (mood per track could fix that) |

Each dot has its own threshold in the share, crossing within a narrow band of it, so a held share is two forms, not every dot stopped half-way between them. A held blend draws both swarms for every dot: headless, uncapped, 3 minutes at share 0.6 cost ~1 ms a frame (median 6.0 ms against 4.0–5.2 for one swarm, p95 8.3–9.1 against 7.5–8.1, worst 13.9), with no drift.

**Builds and drops by hand** (the user: bass cut, a high-pass filter, effects, or the track's own breakdown — 10–12 times a set; and a cut of a beat or a bar brought straight back, for impact, with no build at all):

- **A cut** counts only with sound, on the only deck up — a deck whose fader is known up, or untouched while the other is known down; with both untouched there is no telling the playing deck from one being readied in the headphones, so cuts then build nothing (review, 2026-11-19: a bass cut on the incoming deck built a full build and burst). It is the low EQ under `cutAt` or the filter turned past `hpfAt` toward high-pass (clockwise — at 101 of 127 on the old deck the user called it "barely playing", 2026-11-19). Its depth is how far.
- **Tension by hand** grows with depth and with how long the cut has lasted, full at `tensionBars` (16); the swarm's tension is the larger of this and the sound's (§5 *Motion features*). A cut of a beat or two builds nearly nothing.
- **The return is the drop**: the cut released within `snapBeats` of being at `snapFrom` (0.8) of its deepest is an impact at that moment — a return over 4 beats is slow — and counts as the kick returning, so the form is whole at the hand's moment — no wait for the kick detector, which is where drops have read late. Its size follows the cut: a bar or less a pulse (`pulse`), a few bars the small burst, 16 bars or more the full one — one curve with the kick's drops (`burstShare`; `Features.dropSize` is that share). A slow return only lets the tension go, over `motion.tensionReleaseS` like the sound's; a cut whose deck stops counting (a blend or swap begins, silence) is let go without a drop — only the knob coming back is the drop. A hand's drop and the kick's are the same drop — bursts stay at least 2 bars apart, whichever comes first.
- **A cut while both decks are up is a bass swap**, not a build: no tension, no drop. So is one while a fader has risen within `holdBars` — it may be a blend starting.
- **Short flicks drop too**: all six hand drops of the 2026-11-19 set were real returns — a bass knob back after 2–4 s, a filter swept up and back in ~4 s — each a pulse or small burst. Whether such flicks should drop is the next set's call.
- **Effects are logged only**, until a set shows how they are used.
- **Coloured seconds do not count toward peak**: while an up deck's filter is off centre or its low EQ is cut, or two decks are up, sub-dominance is not fed and peak's entry hold does not count — the §5 limits "a filter sweep longer than ~1 minute can still fake peak" and "an EQ bass swap lowers sub-dominance during blends".

Every number is a first guess, set before any set was logged with hands, and is to be tuned from the first one (`midi.jsonl` replayed). The overlay shows each deck's fader, low EQ, filter and the blend share. The curation page fakes them through the same model: `n` steps a blend (the new fader up: a bar later the minority; the old deck's bass and mids out: it grows; the old filter wound up: a bar later the handover), `N` abandons it, `h` cuts the bass and snaps it back. **Not tested on a live wall:** headless BlackHole is silent, so the wall's director sits in idle and never starts a blend there — the director is unit-tested, the blend's look checked on the curation page, and a headless session's `midi.jsonl` replayed (`REPLAY_MIDI`).

### Debug overlay

One key toggles an overlay showing bands, kicks, BPM, sub-dominance, the dark tempo median and character. It exists to tune thresholds; it is off by default and is not a performance control.

---

## 6. Scenes and the director

### Scene contract

```ts
interface Scene {
  id: string;
  source: string;      // "original" or where it came from
  licence: string;
  enabled: boolean;
  init(gl: WebGL2RenderingContext, seed: number): void;
  render(time: number, features: Features, size: RenderSize): void;
  dispose(): void;
  morphFrom?(from: Scene, time: number, seconds: number, colour: 'near' | 'own'): boolean; // swarms only (below)
  forms?(): Scene[];   // curation only: one scene per form of a multi-form swarm
}
```

- **`size`** is the compositor's scaled render target, added in V1 because scenes render below canvas size when the render scale steps down (§7).
- **Deterministic by rule.** `time` comes from the session clock and all randomness from `seed`. `Date.now()` and `Math.random()` are forbidden in scenes — this is what makes after-set rendering reproduce the night.
- **The scene file is the single source of truth for how a scene looks**; the registry discovers scene modules (any folder under `scenes/`) automatically. **Where it shows lives in `scenes/pools.ts`** (2026-10-10), one list for the whole set so the assignment reads on one screen — it replaced each scene's `family` and the interlude list. A scene may sit in several pools; one in none is `enabled: false` in its file, and a test fails if an enabled scene is in no pool or a pool names a missing one.
- **Every scene is a particle swarm** (`scenes/particleScene.ts`, since 2026-10-09): tens of thousands of glowing points drawn in one call, flowing between 3D shapes from a shared library (`SHAPES`). Each point's position is a pure function of its index, the seed and the clock — no state between frames, so swarms stay deterministic. A swarm clears its own target and blends additively; 24 000–40 000 points hold 60 fps at 1080p headless. All scenes became swarms because only swarm-to-swarm changes morph, and the user found solid scenes looked out of place next to the dots. The look is after particles.casberry.in, written fresh because that site states no licence.
- **Two exceptions, both solid by the user's choice after Max Cooper show visuals (2026-12-01).** **`geometric-stripes`** (main and dark, a first placement): yellow, black and white stroke fields — lens moiré, a diagonal sweep, a white bar wave breaking into dots at its tips, black spikes on yellow — each a row of strokes whose width or length rides a wave that flows on at the tempo (a notch each beat until 2026-12-02 — the user: "moving in beats one by one"); the kick thickens the strokes, a build tightens the wave; a slanted wipe brings the next form over the last of every 16 bars, so the screen never flips yellow↔black in one frame (headless: never flash-damped in 130 s, plasma 9% on the same kick). Frame p95 5 ms uncapped. Gotcha: a stroke of zero width still drew a one-pixel hairline from its anti-aliasing — coverage is scaled by the width itself. **`organic-turing`** (interlude, 2026-12-01, after Max Cooper show visuals the user saw — the user chose solid shapes over dots knowing it crossfades). Turing patterns grown for real: Gray–Scott on a 480×270 float grid (RGBA32F; without `EXT_color_buffer_float` its init throws and the scene is off for the session), 160 steps a second of session time, kept between frames. Per showing, by turns: four wobbly rings that break into fingers and grow a maze out over the screen while a hole widens in the middle (coral rates 0.0545/0.062, the pattern starved inside the hole by a higher kill rate), or seven blobs that divide and multiply (0.030/0.060); a fresh start every 90 s. Drawn as solid palette colour where the second chemical passes 0.2 — the bass fattens the shapes, the kick lifts their edges; **the music never touches the grid**, so a seed grows the same pattern every time (checked headless: two runs, identical frames). Frame p95 5 ms uncapped. **Gotchas:** the textbook mitosis rates (0.0367/0.0649) are for another scaling and die out on this grid within 250 steps — a CPU sweep (numpy, same step) found the spot rates; rings thinner than 55% of a 0.045 spacing die out with some wobbles; it renders to its own framebuffers, so it saves and restores the compositor's framebuffer and viewport. After a stall it catches up 20 steps a frame, so a stalled frame shifts it slightly in time — the one way frame timing reaches it.
- **Swarms morph into each other.** A swarm's settings are uniforms, not compiled constants, so one program draws two swarms: on a swarm-to-swarm change the incoming scene takes over the outgoing one's points (`Scene.morphFrom`) and flows each from its old position and colour to its new one — one draw, no crossfade. Points one swarm has and the other lacks fade in or out. A scene of one form never flows into itself (the morph arc would swing every point aside each hold). **Four morph styles** (2026-11-12): each dot on its own arc; pour (dots leave in order across the old form and stream round one shared bend); dissolve and condense (through a soft cloud); grow from inside (the old form collapses to its centre as the new grows out — dots bunched at the centre are dimmed, or their glow adds up to a white flash). The user liked all four on the curation page and asked for them at random, over **8 beats** (was 16). **The wall only morphs** (`Decision.transition`, its own random stream so scene picks are unchanged): one of the four styles, **never the one it used last time**. From 2026-11-13 a rotation or character change could also go **through nothing** (the old swarm comes apart in its own build style by 30% of the change, a breath of nothing, the new one builds itself from 38%; 24 beats) or **cut** on the bar line; on 2026-12-04 the user saw scenes "not morphing but just directly appearing" (3 cuts, 5 through nothing that set), so both are the curation page's only (`t`).
- **Colour drifts:** with `colour` `'near'`, the incoming swarm swaps its own palette for the one in its list closest to the palette showing (`nearestPalette`: stop-by-stop RGB distance at the best turn of the loop, never the same palette when there is another). Only a character change brings a scene's own palette — a deliberate jump. Asked for 2026-11-12: colour jumps made changes read as breaks.
- **All swarms share one compiled program**, built on first use and kept for the context's life; each swarm sets all its uniforms every frame, as another swarm may have left its own. Before this (2026-10-10), each switch waited ~42 ms on a blocking shader build (`getProgramParameter`) although every swarm's source is identical; switching every half-second now drops 0–2 frames in 24 switches.
- **Reaction is a ripple, not a bounce:** the kick sends a ripple out from the centre instead of scaling the whole form, and the bass swell follows `Features.swell`, bass smoothed over `CONFIG.swellS` (0.6 s) — raw bass made every swarm bounce on every hit (2026-10-09). The ripple rises in 0.03 s and reaches the edge in 0.35 s at 0.9 strength (`CONFIG.ripple`, 2026-11-12; was 0.12 s, 0.6 s and 0.5 — it read as late and faint, while the engine hears a kick only ~21 ms after it lands, `analysis/latency.test.ts`). Shapes hold 16 bars in main and peak swarms (4 and 8 were too quick).
- **Groove** (2026-11-12, the user: "more moving and dancing around"): while the kick plays, each form dips on each beat and rolls (tilts) either way over a bar, all scaled by `Features.groove`. **The dance path went 2026-12-02** — the form travelled the screen in a sway, figure of eight, circle or step; the user, on the curation page, wanted it gone. **Tilt, the beat dip and the arrangement's copies come in stretches** (2026-12-02, the user: not all the time — constant tilt made them feel sick): each eases in over 2 bars for 8 of every 40 (`CONFIG.groove.stretch`), a quarter of the cycle after the one before, so they take turns and never stack — **the echo takes the fourth turn** since 2026-12-04 (it was 32 bars for three); the copies grow out of the lead and back into it, which returns to full size at the centre. Counted on the session's bars, not per showing, so a scene change never cuts one off mid-swing. The backdrop dots stay. **A swarm can be marked never to get an effect** (`Swarm.never`, `scenes/effects.ts`): tilt, dip, ripple, swell, copies and backdrop, build, burst, coming apart or drop variety — the user's taste call per scene, marked on the curation page; a morph eases between the two swarms' marks for whole-picture effects. The first marks (2026-12-02) were set from a headless screenshot of every scene: no tilt on 15 swarms with a level — a horizon, a surface, gravity, a hanging apparatus (black hole, horizon, gravity, Galton board, pendulums, slits, sea, aurora, dome, terrain, fire, rain, jellyfish, organic-particles, interlude-particles); no copies or backdrop on 8 that are one composed picture or a calm landscape (black hole, horizon, gravity, Galton, pendulums, orbitals, dome, interlude-particles; jellyfish was marked too, and the user kept its copies). Each file's `never` line gives its reason. It is locked to the beat clock, which runs ~22 ms behind the true beat (a frame or so). A **build** (`tension`) tightens an object form, turns it faster and brightens it; the **drop** throws the whole picture outward in 0.1 s, 1.7× and 2.5× as bright, and lets it fall back over 1.5 s (`CONFIG.groove`, `build`, `burst`). The burst is sized by how long the kick was out (`Features.dropSize`, 2026-11-16): 35% of it after a 4-bar break, all of it after 16 bars — until then a fill's drop hit as hard as a long breakdown's. *Until 2026-11-16 the throw was 3.2×, which put most of a form off the screen: measured headless, the picture stayed under 2% of its brightness for 0.5 s after the drop kick.* Every scene grooves — the still/moving split and its bridges went (design history 2026-11-12). Roll, build and drop move the picture after any morph, so both swarms of a morph move as one; travel is per form, as copies take their own.
- **Forms that fill the screen** (`FILLS_SCREEN`: measured headless — 40+ of the 8 × 6 tiles lit — plus pearl fringe and sea) only roll a little and grow ~4% when they groove, so no edge or corner bares, and get no copies or backdrop. A swarm whose forms all fill the screen draws neither; one that only sometimes reaches such a form (the main swarm's twist and tunnel) fades them out per shape.
- **Fullness** (2026-11-12): a swarm's dots split by index into roles — a **backdrop** of 5 000 dim dots drifting in a wide layer behind the form, then the **lead form**, then its **copies** — so a morph pairs backdrop with backdrop and lead with lead. Shapes read the dot's index within its role (`vid`), never `gl_VertexID`, so a copy is a true copy. Each showing draws an **arrangement** from its seed (`choices`): **orbit** (three copies at 0.22 scale circling the lead, 15% of its dots each, shown only while it grooves), **troupe** (three forms in a line, each a beat behind the last; copies with half the lead's dots) or **mirror** (lead and its reflection side by side, the copy dancing mirror-wise; every dot of the lead, so a pair, not four). Headless, mirror on all 79 scenes and forms held 60 fps (frame p95 16.8 ms — rAF caps there, so this shows 60 fps held, not headroom). Screen tiles lit rose from 29 to 43 of 48 on average with orbit.
- **Life cycle** (2026-11-13, `scenes/lifeCycle.ts`; the user: forms that come in, fill the screen, go back to nothing and come again, not ones that arrive complete — **and not one pattern all set**). Each dot has its own moment to appear, set by the showing's **build style** (`choices`): drawn along the form's line (`r.x` runs along most forms), grown from the centre, gathered from dust, or falling into place bottom first; coming apart is the same reversed, with a bright edge where a line draws. `Swarm.life` (0 nothing .. 1 whole) drives it. **When the kick has been out 4 bars the form starts to come apart, and is gone at 8** — the breakdown flag's wait (spike-findings §6: shorter gaps catch fills and blends; the user, 2026-11-13: "2 bars without kick happen within the same song lot of times"), so a 4-bar break inside a track only dims it a little. Each breakdown picks **dust** (a quarter of the dots stay as drifting dust), **point** (4% gather into one glowing point) or **hold** (stays whole, as before); a breakdown within 16 bars of the last keeps its pick (a fill kick). **No breakdown leaves a bare screen (2026-11-16):** *vanish* was cut, and what is left **gathers** from 4 bars out to 12 (`LifeCycle.gather`) — the dust thickens to every dot at full size, the point takes 12% of the dots and swells to four times as wide. In the 2026-11-15 set build-ups were black until the drop; headless, the picture sat at ~1.5% of its brightness from 8 bars out whatever the pick (dust and point were too faint to see), and now ends a build at ~70% (dust) or ~17% (point). The kick's return builds it back over a bar, **a drop in 0.1 s**, so the burst has a form to throw; **the drop onto a form fully gone** picks **copies** (2, 3, 4, 6 or 9 on a grid over the screen, sharing every dot but the backdrop's, each a beat behind and turned its own way — not for a swarm with a screen-filling form), **larger** (one form at 1.3×, with all those dots) or **the same**. Each pick is never the last one at that moment, across showings. Nothing comes apart before the first kick, in silence or an interlude, or past 32 bars out. Dots left as dust or a point sit by their own index (`gl_VertexID`), so a form that returns as copies gathers from where they lie. The curation page fakes a breakdown and drop with `k` and changes scene with `t`'s pick.
- **Facing forms** (`facing`) skip the camera's turn and tilt, for forms that fill the screen (grain, vortex, spirograph tunnel, pearl fringe, sea) — a turned plane goes edge-on. A shape may set its own colour place (`hu`), e.g. one colour per vortex arm.
- **Shape noise takes the swarm's own seed** (`hash`, `noise` and `fbm` in `COMMON` take it as an argument): during a morph one program draws two swarms under one `u_seed`, so noise keyed on `u_seed` reshuffled the outgoing swarm the moment a morph began.
- **Do NOT drive a whole-screen field straight from `u_bass` (or another raw band).** Bands are scaled to their trailing 30 s range, so each bass note — and in a quiet stretch, any small move — swings the field fully, reshuffling every dot at once; plasma and liquid ran under the flash limiter most of a set that way. Use `u_swell`, the bass smoothed over ~0.6 s (spike-findings §10).
- **Halftones** — a grid of dots sized and coloured by a field (the `liquid` form, coral, Chladni plate, plasma tunnel and others) keep a solid shader's character while letting it morph; the user's preferred direction since 2026-10-09.
- **Tuning lessons:** reaction-diffusion needs state between frames, so Turing coral is single-scale noise cut at its middle; a golden-angle spiral needs few big seeds (4 000 — at 70 000 it smeared into moiré); a strict golden spiral (φ each quarter turn) reads as a hook, so the nautilus grows by φ each half turn; a value that sets a dot's launch time must not also set its launch speed, or the dots move in sheets (volcano); a drift offset keyed on a dot's radius alone moves whole rings and draws them (mitosis); dots hidden by size still glow as haze, so a pore must take them to zero (radiolarian); refracted rays fold into sheets, not a pool's web, unless each wave bends light just enough to focus near the floor (amplitude × wavenumber² × depth ≈ 1) and each ray starts at a random spot in its cell, or the lattice rows show (caustics); a disc that reaches past the camera's near side smears over the screen, so the black hole sits 1.2 units back. The muted palettes `sand`, `bone`, `steel` and `storm` break the saturated-stops rule on purpose and are drawn dim.
- **Every scene is warmed before the set.** `Compositor.warmUp` runs each scene through what a live switch does — `init`, one frame off-screen, `dispose`, because the GPU builds a pipeline at the first draw that uses it. Skipping the warm-up costs 33–200 ms at a scene's first showing (spike-findings §6, §8).

### V1 inventory

*Pools since 2026-11-13* (`scenes/pools.ts`): the user curated every scene and swarm form on the curation page — 2026-10-10 against tracks from their own set (first where each shows, then a dark pass), and again 2026-11-13 with the page's pool keys. Until 2026-10-10 a scene's family decided its moment.

| Pool | Shown for (§5) | Count | Scenes |
|---|---|---|---|
| Main | main | 19 | attractor, Chladni plate, lasers, the main swarm (sphere, cube, helix, donut, DNA, knot, saturn, twist, tunnel, octahedron, dodecahedron, icosahedron, and the tree from the interlude swarm; also peak), shards, tesseract, contour map, grain (also dark), cells and the breakdown swarm (also breakdown), the peak swarm (main only since 2026-11-13), bar terrain; since 2026-11-16, placed unseen (the user: "surprise me") so a relaxed hour is not two laps of the same scenes, and biological because the user wants that in relaxed music: ripples, radiolarian and sunflower (also dark), jellyfish and pinecone (also breakdown, interlude), romanesco (also interlude); since 2026-12-01 yellow stripes (a solid scene, below) |
| Dark | dark | 21 | ripples, spirograph tunnel, radiolarian, rings, shards, wire lattice, mitosis, black hole; since 2026-11-13 digital rain, grain, the interlude swarm, pearl fringe, sunflower, liquid, plasma tunnel, vortex (bar terrain left, now main only); and four `dark-` swarms carrying forms of the other swarms with those swarms' motion: power core (main swarm, on the dark palettes deepsea, nebula, ultraviolet and fire), rose nebula (interlude swarm), breathing field (breakdown swarm), filaments and tentacled orb (peak swarm); since 2026-12-01 yellow stripes |
| Peak | peak | 11 | fire bloom, liquid, plasma tunnel, vortex (volcano cut 2026-11-16); since 2026-11-13 the main swarm, wire lattice, the interlude swarm, sea, mitosis, sunflower, black hole (dark only 2026-10-10 → 2026-11-13) |
| Breakdown | breakdowns of 30 s+ only (since 2026-11-12) | 7 | cells, curves, jellyfish, the breakdown swarm (its field also in dark), pinecone; since 2026-11-13 rings, neon tube |
| Interlude | ambient interludes | 15 | curves, the interlude swarm (donut, galaxy, wave, saturn, field, stars, chronos ribbon), silk, neon tube, pearl fringe, sea, aurora, squiggle dome, digital rain, jellyfish; since 2026-11-13 rings, pinecone, romanesco (interlude only); since 2026-12-01 gravity (physics row) and Turing patterns (the one solid scene, above) |
| Physics (2026-11-13, placed for the user to move) | main, dark, peak, breakdown, interlude | 7 | gravity (interlude, the user's pick, 2026-12-01: white dots and fine lines after Max Cooper show visuals the user saw, redrawn from screen recordings — Kepler orbits whose bodies drop onto a horizon, a grid sheet dented by two circling masses into a funnel (simplified 2026-12-02 after the user found it busy and glitchy: no bodies down the throat, slower masses, a dent that eases into its depth rather than spiking under a passing mass), a dotted sphere folded into a chevron; wireframe bowls cut by the user; lines are dense rows of dots, so 120k dots, frame p95 9–13 ms uncapped against the black hole's 12); pendulum wave (main: 15 pendulums with lengths ∝ period², in step every 32 bars); hydrogen orbitals 2p, 3p, 3d z², 3d xz, 4f z³ (main, peak: dots placed by rejection sampling of \|ψ\|², lobes coloured by sign); two-slit interference (dark: a wave a beat through two slits, dots landing one by one into the bands over 16 bars); Galton board (breakdown: 12 rows of pegs into a bell curve over 32 bars); light through water (dark and interlude, the user's pick: refracted rays crowding into caustics); black hole (dark, peak: shadow, photon ring, Kepler disc lensed by the point-lens equation, Doppler beaming, infall that slows and reddens at the horizon, stars bunched round the Einstein ring). Plus **plotter** (main, breakdown): squares within squares, order sweeping into disorder and back over 32 bars, a build scrambling them — after plotter art the user shared, redrawn from their description |
| Idle | silence | 1 | A slow particle swarm that ignores the audio (2026-10-08) |

Off the wall: coral and fern / triangle (cut 2026-11-13), cell sheet (cut 2026-10-10) and hexgrid (long off); forms cut 2026-11-13 — flower, butterfly and rose from the interlude swarm, galaxy and flower from the breakdown swarm (rose lives on in the dark rose nebula). The forms of a multi-form swarm can be split across pools: a form moved to a pool that has a swarm joins it and takes its motion (ribbon, tree); a form moved to dark, which has no swarm of its own, rides in a `dark-` copy of its old swarm. Earlier inventories (families, Butterchurn presets) are in git history.

Scenes are written fresh rather than ported from Shadertoy, whose default licence restricts reuse: shaders without a stated licence are **CC BY-NC-SA 3.0 Unported** (confirmed 2026-10-01 from shadertoy.com/terms "What license will my Shaders have?", read via a search-engine copy because the page blocks direct fetches) — non-commercial only, attribution, and derivatives under the same licence. Keeping scene code clean preserves the option to publish the repo later. Anything borrowed records its source and licence in the scene file.

### Director rules

| Event | Action | Timing | Crossfade |
|---|---|---|---|
| Character changes (main ↔ dark ↔ peak) | Pick a scene from the new pool — only once `director.minStayS` (60 s) has passed since the last change on screen (an abandoned blend counts, though it restores the old scene's 64 bars), so a drop is not demoted seconds after it lands | Next bar line | 4 beats |
| Breakdown | **Keep the scene** — the swarm calms as the groove fades and builds with `tension` (2026-11-12: 71 breakdowns in five sets each swapped scene and cut back seconds later). Only once the flag has held `director.longBreakdownS` (30 s — none of the 71 did) the breakdown pool shows, if it has scenes. A character change waits for the drop. The flag falling in an interlude or silence is a stray kick, not a drop | Next bar line | 8 beats |
| Drop | After a held breakdown: logged on the same scene and seed (the compositor ignores a show of the scene showing); the swarm bursts on the drop kick. After a long one: the wanted pool (main, dark or peak), the scene shown before the breakdown if it is in that pool and its 64 bars are not up, else a new pick | Immediately — not the next bar line, since V1 bar lines can be 1–3 beats off (decided 2026-10-01) | None after a held breakdown; a morph back after a long one |
| 64 bars in one scene | Next scene in the same pool — not during a breakdown, nor within `director.afterDropBars` (8) of a drop, so a change never undoes a burst; nor within `director.minShowS` (30 s) of any change on screen, nor while a fader is rising (2026-12-04: a rotation 14 s after a drop brought back a scene whose 64 bars were nearly up, one 1.4 s after an abandoned blend restored its counts, three 1–2 s before a blend) | Next bar line | Pool default |
| Any change from one swarm to another | The points morph from one scene to the next (§6 particle swarms), in the morph style the incoming showing drew; colours near the last, except a character change | As the event's own row | At least `director.morphBeats` (8 beats) |
| Silence 3 s / audio returns | Enter / leave idle drift | Immediately | ~4 seconds (no beat clock in silence) |
| Interlude starts | A scene from the interlude pool — not within `director.interlude.afterDropS` (30 s) of a drop, when the smooth 30 s the detector heard was the breakdown (spike-findings §10) | Immediately | 15 s |
| 120 s in one interlude scene | Next scene in the pool, least recently shown | Immediately (no beat to wait for) | 15 s — slow on purpose: the user asked for slower than 60 s |
| Interlude ends | The wanted pool — once the interlude pool has shown `director.interlude.minS` (45 s): two on 2026-12-04 lasted 10 and 16 s | Immediately after that | A morph, like the drop's (4 beats, so at least `morphBeats`). A hard cut from 2026-10-03 (the user's then) until 2026-12-04, when it read as a scene appearing from nowhere |

**Motion continuity (2026-10-10 → 2026-11-12)** rated each scene still or moving and bridged a change through a moving interlude scene. Gone since every scene grooves: one kind of motion, scaled by the music. Its narrative is in git history.

Selection is seeded: scenes never shown come first, then any of the least recently shown half of the pool (`director.pickFromOldest`, 2026-11-16 — strictly the oldest sent main's 15 scenes round twice in the same order on 2026-11-15), counted across the whole set and never the current scene — so a scene in both main and dark is not picked again when main turns dark. A dark pool with no scenes left (none listed, or all failed) shows main's. That is the only repeat guard: a scene waits until half of its pool has shown since. Each shader scene draws its shape — counts, symmetry, size, palette — from its seed, so a repeat showing looks different, not only recoloured. Every decision is appended to the scene log: `{time, bar, event, sceneId, seed, level, crossfadeBeats, crossfadeS, colour, transition, echo}`.

**Echo trails (2026-11-13, an idea from raVe — github.com/ajm13/raVe, no licence, so written fresh).** Each swarm showing draws an echo from `CONFIG.echo.weights` — **drawn only in its stretch** (§6 *Groove*: 8 bars of every 40, its wake growing and shrinking with it) since 2026-12-04, when it was on 70% of the set and the user found it "constantly happening": off, *trail* (a fading wake where the dots were), *out* (the wake zoomed outward, a tunnel of what just happened) or *in* (zoomed inward). The compositor keeps, per pixel, the brighter of the new picture and the last echo zoomed about the centre and dimmed by a half-life — by time, not frames, so a slow frame does not change its length. It runs **before the flash limiter**, which judges the picture with its echo. Swarms only: a full-screen shader scene would only lift its whole picture. Drawn from its own random stream, so turning it on leaves scene and transition picks as they were. **On the wall since 2026-11-13 (`echo.live`)**: the user liked it on the curation page and switched it on before the 12–13 Nov changes had a live set, so the next set judges both — its numbers are first guesses, not yet played live. Every wall scene but the long-off hexgrid is a swarm, so the dense full-screen ones (plasma tunnel, liquid, sea, grain, digital rain) can draw an echo too; if one washes out, give it a no-echo flag. Headless (2026-11-13, 16 swarm entries, uncapped): frame p95 6–9 ms with each style, the same as without; *out* on a large form (the sphere) halos most of the screen. **Gotcha:** the echo is stored in 8 bits, so it takes `echo.floor` off each frame — without it a faint echo dimmed by a few percent rounds back to itself and never clears. Turning it on starts from black, not from what it last held. **Turning it off lets it go over `echo.releaseBeats` (2)** — the half-life, and with it the wake's reach, shrinks to nothing — because an *out* halo gone in one frame would read as a jump (the user's question, 2026-11-13). Headless, out → off on the sphere at 128 BPM: mean brightness 54 → 21 over 0.9 s, no 0.15 s step above 11; it had dropped the whole way in one frame. A change from one echo to another switches at once and keeps the wake.

### Flash limiter

Lives in the compositor so no scene — original or borrowed — can bypass it. Each frame is downscaled to an **8 × 6 grid of tiles** (~240 × 180 px each at 1080p). Per tile it measures relative luminance and whether the tile is saturated red. A **change** is a tile's luminance moving ≥ 0.10 back from its brightest or darkest point since its last change, while the darker side is below 0.80 — **however many frames it takes**. It also counts when the tile moves into or out of saturated red, far enough in chromaticity from its colour at its last red change. As in WCAG, a **flash** is a pair of opposing changes. Brightness and red share **one budget: once any tile has had three flashes (six changes) inside any one-second window, further changes are damped across the whole frame** (whole frame, so the damping leaves no seams). Changes are counted 0.01 early, because the wall's 8-bit output can sit about 0.005 from the limiter's own record of it. *Revised 2026-10-01 after the V1 review:* the first version counted only jumps between consecutive frames, so a smooth 4–6 Hz swing (a preset pulsing at hi-hat rate) passed untouched, at up to 13 changes a second. Counting every jump instead of pairs would also have damped an ordinary kick pulse — a rise and a fall per beat is 4.3 changes a second at 128 BPM — which breaks R1. So the limiter counts pairs, as WCAG does. It is stricter than the standard in two ways: tiles are smaller than WCAG's area threshold, and brightness and red share one budget where WCAG allows three of each. Tiles finer than the area threshold can only over-count, which is the safe direction for any reasonable wall size.

**Verified 2026-10-01 against WCAG 2.2 SC 2.3.1 "Three Flashes or Below Threshold" (Level A, [w3.org Understanding page](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html)):** content must not flash "more than three times in any one second period" unless below the thresholds. A general flash is "a pair of opposing changes in relative luminance of 10% or more of the maximum relative luminance (1.0) where the relative luminance of the darker image is below 0.80" — so the jump threshold is **0.10 relative luminance**, applied only when the darker frame is below 0.80. **Red flashes** count too: transitions involving saturated red (R/(R+G+B) ≥ 0.8, chromaticity change > 0.2 in CIE 1976 UCS) — the psychedelic scenes are the likely source. **Area:** flashes count when they cover more than 25% of any 10° visual field (WCAG's desktop stand-in: 341 × 256 px). On a wall, 10° is a fraction of the image (about 0.5 m across at 3 m), which is why the limiter measures tiles rather than the whole frame — a whole-frame mean barely moves for a large local flash.

### Curation page

A separate page that plays any scene against live audio or a saved audio file, with keys to step through scenes. This is how each new scene is signed off — by eye, on the wall. `?pair=<a>,<b>` instead swaps two scenes every 16 bars through a morph, as on the wall. `?seed=<n>` shows each scene with another seed — its palette, arrangement and morph style (1 orbit, 4 troupe, 2 mirror). `e` cycles the echo under every scene (off, trail, out, in), swarm or not — drawn only in its stretch, as on the wall; `?echo=<style>` starts with one. `2`–`0` switch each effect over the swarms off and on everywhere (`scenes/effects.ts`; the wall leaves them all on), Shift with one marks it never for the swarm showing (§6 *Groove*); `c` copies both. `engine/scripts/swarm-check.mjs` drives the page headless (frame times, screen coverage, sway, scene errors, screenshots). Its preset keys and flash sweep went with Butterchurn (2026-10-09).

---

## 7. Launch, unattended running and failure handling

### One-time manual setup

1. Install BlackHole 2ch from its official repository, then `sudo killall coreaudiod` — it does not appear as a device until Core Audio restarts.
2. In Audio MIDI Setup, set BlackHole 2ch to **44.1 kHz**, matching rekordbox's sample-rate preference. A mismatch makes **master itself play fast** (spike 1).
3. Set the projector display's wallpaper to solid black, so a Chrome crash shows black rather than the desktop.

PC MASTER OUT is **not** left on permanently: with it on, every rekordbox launch sends a copy of the mix to whatever the Mac output is — normally the laptop speakers, which then play a second copy (spike 1).

### The launcher

1. **Pre-flight.** The page runs a built copy (`engine/dist`): when any of its code is newer, or it is missing, the launcher rebuilds it first (under a second; `npm ci` too if the lockfile is newer than `node_modules`). A failed build plays the last copy with a dialog saying so, or stops if there is none. Until 2026-12-04 only `launcher/build-app.sh` rebuilt it, and that set ran a 15-day-old copy. Then, read-only: BlackHole present **at 44.1 kHz** and an external display connected, or a macOS dialog explains what is missing and the launch stops — the rate check protects master speed. rekordbox not running → warning only.
2. **Audio output.** Switch the Mac default output to BlackHole and **restore the previous device on exit**, then a dialog: *"Turn PC MASTER OUT on in rekordbox (off and on again if it already is)."* rekordbox picks its copy target only at launch or when PC MASTER OUT is switched on — not when the output changes (spike 1) — so the toggle must come after this step. The launcher never touches rekordbox itself (decided 2026-10-01: manual toggle every session, over launching or restarting rekordbox). rekordbox's own device (the FLX4) is never touched, so master and cue cannot be affected. While a session runs, other Mac sound (notifications, a browser tab) goes silently into BlackHole and into the analysis — accepted.
3. **`caffeinate -d`** for the session, so the display never sleeps.
4. **Start the local server.**
5. **Open Chrome** in ordinary fullscreen on the external display, using a **dedicated profile** that only ever loads localhost, with audio capture pre-granted. No permission prompt, extensions or restore-tabs dialog in front of guests. Ordinary fullscreen, not kiosk (decided 2026-10-01), so Cmd-Ctrl-F leaves and re-enters it; a watchdog relaunch still comes back fullscreen. Kiosk hid two bars that ordinary fullscreen shows, so the launcher sets the profile to hide the toolbar in fullscreen and grants the mic to the page there, instead of the `--use-fake-ui-for-media-stream` flag that raises a warning bar (spike-findings §5). Chromium's throttling of hidden windows is switched off, so the wall never freezes when the laptop screen is used for rekordbox — in spike 3 the page stopped drawing for 12–36 s when it lost the screen (flags to verify, §11).
6. **Watchdog:** if Chrome exits without `/quit` having been called, relaunch it. Also relaunch it if the page has posted no log for 30 s (the server's `/age`). A crashed renderer ("Aw, Snap!") or a hung page leaves the Chrome process alive, and a drawing page logs every 5 s.

### Runtime failures

| Failure | Response |
|---|---|
| Scene fails to compile or throws | Disabled for the session and logged; director picks another. A pool with no working scenes falls back to idle drift — dark falls back to main first |
| WebGL context lost | Reload the page, which rebuilds the context and every scene. Rebuilding in place was dropped in V1: Butterchurn's own context had no loss handling, and scenes set up while the context is lost fail and would be disabled for the session |
| BlackHole cannot be opened at start | Retry every 2 s; idle drift meanwhile |
| Stream silent > 10 s (including a stream that ended), or a `devicechange` event | Reopen the stream in place, and again every 5 s while the silence lasts. An open stream can go silent with no error: opened at a rate rekordbox then changes (spike 1), or across a PC MASTER OUT toggle at the same rate (spike-findings §5). Reopening is invisible on the wall, so a paused deck or a B2B handover costs nothing, and recovery never rests on a single attempt. Replaced V1's one page reload per silence on 2026-10-01: once that reload was spent, a later toggle left idle drift all night |
| Frame time > 20 ms for 10 s | Step render scale down 100% → 83% → 67%; never back up within a session, to avoid oscillation; logged. Gaps in the frame clock count as slow frames — a page that draws nothing writes no frame times, which hid the spike 3 freezes from its report |
| Still > 20 ms for 10 s at 67% | Disable the current scene for the session and log it; the director picks another, as for a scene that throws. Spike 3 never left 100%, so this is a floor, not an expected path |
| Chrome crashes, or its page crashes or hangs | Watchdog relaunches (process gone, or no page log for 30 s); black wallpaper covers the gap |
| No audio in first 60 s | Small on-wall note: "No audio from BlackHole — is PC MASTER OUT on?" Shown only in that window |

### Ending a session

The quit key calls `/quit`. The launcher closes Chrome, restores the audio output, and stops the server and `caffeinate`.

There is **no reminder to switch PC MASTER OUT off** (decided 2026-10-01). If it is left on, the next rekordbox launch plays a second copy of the mix through the laptop speakers; switching PC MASTER OUT off stops it.

---

## 8. Recording and after-set rendering (V1.1)

- A second icon, **"VJ (record)"**, enables recording. It is opt-in because saving Spotify streams to disk is barred by Spotify's terms — the User Guidelines prohibit "copying, reproducing, redistributing, "ripping," recording, transferring…" Spotify content (checked 2026-10-01, spotify.com/uk/legal/user-guidelines); recorded sets use downloaded tracks.
- **During the set:** the recorder taps the BlackHole stream with `MediaRecorder` and posts chunks every 10 s; the server appends them to `recordings/<session>/`. The scene log and a `session.json` (seeds, thresholds, code version) sit alongside. Negligible extra load.
- **`vj render <session>`:** runs the engine in render mode, stepping time at a fixed frame interval over the decoded audio, **replaying the logged director decisions** rather than re-deciding, so the video matches what the wall showed. Frames are encoded in-browser (WebCodecs) and ffmpeg muxes the audio.
- **Every scene is a pure function of time, seed and features** (`organic-turing` of time and seed, its grid stepped by session time) since Butterchurn was dropped (2026-10-09) — it called `Math.random()` in 29 places, so its segments could not have matched the night.

---

## 9. Testing

| Layer | What | How |
|---|---|---|
| Automated (Vitest), synthetic audio only | 128 BPM click track locks within ±0.5 BPM; removing kicks triggers breakdown after 8 bars, a shorter gap does not; bassline notes in a breakdown are not kicks; peak entry hold and immediate exit; director follows its table; flash limiter caps alternating black/white frames at ≤3/s, an equal-luminance red/blue strobe, and a strobe confined to one tile; same seed and time → identical director output | No copyrighted audio in the repo |
| Tuning | Thresholds against my own tracks | Local, gitignored audio |
| Thermal soak | 1 hour, a live set | Frame-time and render-scale logs — **passed 2026-10-02**, set 4: 58 min, no frame gaps, render scale 1 throughout, last-10-min p95 17.6 ms |
| Manual acceptance | V1 definition of done (§2) | Real session |

---

## 10. Phasing

| Phase | Contents | Exit |
|---|---|---|
| **0 — Spike (throwaway)** | (1) PC MASTER OUT → BlackHole with the FLX4, Spotify and local tracks: which device it targets, cue unaffected. (2) Browser energy detection on 30 min of my music, graphed: does it separate deep / driving / peak? (3) One shader plus the Butterchurn texture copy at 1080p for 30 min with rekordbox running: frame times and throttling. (4) Is Ableton Link available in rekordbox on this setup? (V3 input only) | Findings note and starting thresholds. **Any failure reopens this design** |
| **1 — V1** | Engine, 3 + 3 original scenes, Butterchurn presets, director, compositor and flash limiter, launcher, failure handling, curation page | V1 definition of done — **Done 2026-10-03** (spike-findings §8: a 3.5-hour house-party set) |
| **1.1** | Recording and after-set rendering | First rendered set video |
| **2** | Hands from FLX4 MIDI (§5 *Hands*, agreed 2026-11-19): blends follow the channel faders, builds and drops follow the bass EQ and filter. Reading it leaves rekordbox untouched (spike-findings §13). Then mood per track (asked for 2026-10-10: a happy, relaxed track turns biological), from tracks analysed before the set and rekordbox's phrase mood read offline (spike-findings §9) | A new track brings a new scene |
| **3** | Ableton Link bar clock; changes aligned to bars and phrases | Scene changes land on the true bar |
| Ongoing | New original scenes | — |

---

## 11. Open hypotheses

Each is unproven until its test runs.

| Hypothesis | Cheapest disproving test |
|---|---|
| PC MASTER OUT delivers a clean copy of master (without cue) to BlackHole while the FLX4 stays primary | **Confirmed 2026-10-01** — spike-findings §1 (copy is pre-master-knob) |
| rekordbox does not silence PC MASTER OUT for Spotify tracks | **Confirmed 2026-10-01** — spike-findings §1; local files not yet tested |
| ~~Browser analysis separates the three energy levels on this music~~ | **Disproved by spike 2** — only peak is separable; replaced by the character model (§5) |
| Sub-dominance marks my peaks on sets other than the tuning set, and filter sweeps rarely outlast the 60 s entry hold | **Open** — failed 2026-10-03 against 15-minute-grid labels on a Max Cooper recording (spike-findings §7), not a fair verdict. Next: re-label that recording to the half-minute, or label one of my own: DJ 15+ minutes live, ideally with a 3+ minute peak, noting the minutes heard as deep / driving / peak; write `logs/<session>/features.labels.csv` (`# heard levels, to the minute` then one `m:ss,level` row per change); score with `git show phase-0-spike:spike/analyse.py > logs/analyse.py` and `uv run logs/analyse.py <features.jsonl> <labels.csv>`. **Pass:** held out, main ≥ 80% and peak ≥ 60%, and no peak over 1 minute inside a section heard as deep or driving; a fail reopens §5. **Deferred past V1** (2026-10-04): the 3.5-hour house-party set read peak ~19 min with no complaint, but was unlabelled (spike-findings §8). **2026-10-10:** peak 18:32:17–18:33:31 while the user heard relaxed music at ~120 BPM — one live miss (spike-findings §10) |
| The fanless Air sustains 1080p plus the Butterchurn copy alongside rekordbox | **Confirmed 2026-10-01** — spike-findings §3 (31 min, median p95 17.5 ms, thermal Nominal; autumn room) — and for a 58-minute live set with presets on screen 86% of the time, 2026-10-02 (spike-findings §6), and a 3.5-hour house-party set at render scale 1 throughout, 2026-10-03 (spike-findings §8) |
| Chromium stops drawing a window macOS reports as hidden; launch flags such as `--disable-backgrounding-occluded-windows` and `--disable-renderer-backgrounding` prevent it (flag names unverified) | **Partly tested 2026-10-01** (spike-findings §5): with the launcher's flags, no gaps over 45 s of rekordbox use, Cmd-Tab and Spaces; one unexplained 10.4 s stall earlier in the session. No gaps over 3.5 hours of live rekordbox use, 2026-10-03 (spike-findings §8) |
| The picture's lag behind the sound is too small to notice on the projector | **Not noticeable at normal speed 2026-10-01** (spike-findings §5). **Engine side measured 2026-11-12:** a kick is heard ~21 ms after it lands and the beat clock runs ~22 ms behind (spike-findings §11); BlackHole, the browser's paint and the projector are not. The user found the visuals late in five sets — hypothesis: the old ripple's 0.12 s rise and 0.6 s travel, now 0.03 s and 0.35 s. Test: the next live set — still late? Then film a speaker cone and the wall together |
| The kick detector hears no false kicks inside a real breakdown | **Open** (2026-11-12): on synthetic audio it finds kicks ~10 s into a kick-free stretch — its 60 s sub median gate sinks and anything periodic in the sub band passes (noise, a hat's click). Real sets flagged 71 breakdowns, so it mostly holds; false kicks would keep the swarm grooving and stop the build. Test: a downloaded track with a breakdown through `audiofile.test.ts`, count kicks inside it |
| Groove, build and burst land with the music on a live set | **Open** — built 2026-11-12, checked headless on synthetic kicks only |
| rekordbox exposes Ableton Link on this plan and controller | **Confirmed 2026-10-01** — spike-findings §4 (no Ableton Live needed) |
| rekordbox's Link phase 0 falls on the track's beat-grid downbeat | **Confirmed by eye 2026-11-19** — spike-findings §14: `probes/link_probe.py`'s bar 1 on the waveform's downbeat lines, and exactly on the beat by ear on a bass-heavy track. Any lead is unmeasured; measure it against the audio before V3 relies on it to the millisecond |
| ~~A dj-vj Link peer that only reads never moves rekordbox's tempo, whichever side joins first~~ | **Disproved 2026-11-19** — spike-findings §14: a probe first in the session at 100 retimed a 128 deck when its LINK was pressed. Safe only joining after rekordbox has a deck linked; and a linked deck's tempo cannot be set from the FLX4 — Phase 3 needs the user's decision on that cost |
| ~~Toggling PC MASTER OUT while BlackHole is already at 44.1 kHz does not silence a stream that is already open~~ | **Disproved 2026-10-01** — spike-findings §5: the open stream stays silent until a reload |
| Reopening the stream in place recovers it after a same-rate PC MASTER OUT toggle | **Confirmed 2026-10-02** — two toggles on rekordbox, each recovered on the first reopen, sound back ~3 s after it (spike-findings §5) |
| A Chrome relaunched by the watchdog shows no "Restore pages?" bubble on the kiosk window | **Confirmed 2026-10-01** — spike-findings §5 |
| In ordinary fullscreen, `--hide-crash-restore-bubble` keeps the bubble off a relaunched window, and `--window-position` with `--start-fullscreen` lands on the projector | **Confirmed 2026-10-02** — fullscreen on the projector with no bar; `kill -9` relaunched in 1 s with no bubble (spike-findings §5) |
| Played tempo at ≥ 136 BPM, or 7 above the set's opening (held over 120 kick-playing seconds), marks when the user's sets turn harder and darker | **Open** — 136 set on one replay (10-02, spike-findings §9); +7 on one set the user called harder for its last 30 minutes (2026-11-15) and one they called relaxed (10-10), not yet played live. Next live set: `frames.jsonl` logs the clock's `bpm` every second (not the 120 s median, and it keeps its last value through breakdowns); `scene-log.jsonl` writes `level` only at decisions, which wait 60 s after a change. Replay the set's tempo through the dark rule, or read the overlay live, and compare with the user's sense of when the set turned |
| The second hearing reads the user's own sets better than the kick detector and clock | **Confirmed for tempo, not for kicks** — spike-findings §16 (the 2026-11-19 set, 1 h 42): 95.3% of seconds steady against the clock's 90.7%, 99.2% holding its last tempo while kick presence < 0.2 or confidence < 0.1; kicks on its beat 52% against 55%; 9 kicks in 340 s of breakdowns. Open: that hold was set on this set — check it on the two downloaded sets (§12) before the wall takes tempo from the hearing |
| A build-up can be heard in the sound before the drop | **Mostly disproved 2026-12-02** — spike-findings §16: of 20 breakdowns of 8 s or more, 5 showed any rise in loudness, highs or high onsets over their length; the earlier set, 6 of 13. Builds stay tension by time out and by hand |
| Other apps can read FLX4 MIDI while rekordbox runs | **Confirmed 2026-11-19** — spike-findings §13: `probes/midi_probe.py` read every control with rekordbox untouched, probe started before or after it |
| The kick detector finds the kick in rumbling techno | **Disproved 2026-10-03** on set 4's opening and minutes 44–47: ~100 onsets a minute at 138 BPM with only 9–20% of gaps one beat long, whichever band (sub, bass, both) it listens to (spike-findings §7). 115–150 hides it by discarding gaps; any wider tempo range exposes it. Next test needs raw audio of a set, not the 60 Hz six-band log |
| Busyness separates ambient interludes from the user's techno on live sets, not only on the logs it was set on | The next set with an interlude (every session logs features since 2026-11-16): `features.jsonl` replayed with `REPLAY=`, interlude spans against the user's notes. 2026-10-03: 10 interludes in 3.5 hours, no notes kept — the user played ambient once or twice, otherwise chill tracks after unmixed switches (spike-findings §8) |

---

## 12. Do NOT

- **Do NOT route rekordbox's primary output through a Multi-Output or aggregate device.** It is the one change that can break headphone cue; the visuals must listen to a copy only.
- **Do NOT use `Date.now()` or `Math.random()` inside a scene.** It silently breaks after-set rendering.
- **Do NOT enforce flash limits per scene.** The compositor owns it, so no scene can bypass it.
- **Do NOT make any scene or feature depend on the drum machine or DJ Set Architect.**
- **Do NOT modify, re-sign or memory-read rekordbox.** V3 uses Ableton Link, a supported interface.
- **Do NOT write to Ableton Link.** Every peer can set the shared tempo, and a rekordbox deck with LINK on follows it — a dj-vj that sets tempo, or wins the session at its own tempo, retimes the track playing (spike-findings §4).
- **Do NOT join a Link session rekordbox is not already leading.** A read-only peer first in the session sets its tempo, and the next deck LINK pressed jumps that track to it (spike-findings §14).
- **Do NOT commit audio files.** Tests use synthetic signals; tuning audio stays local.
- **Do NOT add live controls.** The session is fully automatic by decision; the only key is quit (plus the tuning overlay, off by default).
