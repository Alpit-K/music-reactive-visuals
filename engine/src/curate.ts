import { Analysis } from './analysis/analysis';
import { burstShare } from './analysis/hands';
import type { MidiMessage } from './audio/midi';
import { handsLine } from './overlay';
import { openBlackHole } from './audio/capture';
import { Ears } from './audio/ears';
import { CONFIG } from './config';
import { Compositor } from './render/compositor';
import { EFFECTS, effectOn } from './scenes/effects';
import { neverWith } from './scenes/particleScene';
import { poolsOf } from './scenes/pools';
import { loadShaderScenes } from './scenes/registry';
import { ECHO_STYLES, MORPH_STYLES, SILENT, type Echo, type Features, type Pool, type Scene, type Transition } from './scenes/types';

const $ = (id: string) => document.getElementById(id)!;

async function fromFile(file: File) {
  const ctx = new AudioContext();
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = CONFIG.fftSize;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);
  // Curation only: the file must be heard. Safe because this mode does not capture BlackHole —
  // keep the Mac output off BlackHole while curating from a file.
  source.connect(ctx.destination);
  source.start();
  return { ctx, source, analyser };
}

async function run(audio: { ctx: AudioContext; source: AudioNode; analyser: AnalyserNode }) {
  const ears = new Ears(audio.ctx);
  void ears.listen(audio.source);
  const gl = ($('wall') as HTMLCanvasElement).getContext('webgl2', { antialias: false, alpha: false })!;
  const errors: string[] = [];
  const compositor = new Compositor(gl, (id, err) => errors.push(`ERROR ${id}: ${err}`));
  // ?selected=1 lists only what the wall can show, for reviewing the current selection.
  const selected = new URLSearchParams(location.search).has('selected');
  // ?only=<text> narrows the list to scenes whose id contains it, e.g. ?selected=1&only=particles; commas for several.
  const only = (new URLSearchParams(location.search).get('only') ?? '').split(',');
  // Each form of a swarm of several forms is its own entry (idle's are not curated), so a form can be judged alone.
  const list = loadShaderScenes()
    .filter((s) => !selected || s.enabled)
    .flatMap((s) => (poolsOf(s.id).includes('idle') ? [s] : (s.forms?.() ?? [s])))
    .filter((s) => only.some((o) => s.id.includes(o)));
  const analysis = new Analysis();
  const freq = new Float32Array(CONFIG.fftSize / 2);
  const wave = new Float32Array(CONFIG.fftSize);
  const t0 = performance.now();
  let i = 0;
  let features: Features = SILENT;
  // ?seed=<n>: the seed each scene shows with — its palette, arrangement, dance path and build style (default 1).
  const seed = Number(new URLSearchParams(location.search).get('seed') ?? 1);
  // t cycles how ← → change scene: a quick morph in each style (as before, 0.5 s), through nothing at its length on
  // the wall, or a cut.
  const WAYS: Transition[] = [...MORPH_STYLES.map((_, style) => ({ kind: 'morph' as const, style })), { kind: 'nothing' }, { kind: 'cut' }];
  const wayName = (w: Transition) => (w.kind === 'morph' ? `morph: ${MORPH_STYLES[w.style]}` : w.kind === 'nothing' ? 'through nothing' : 'cut');
  let way = 0;
  // e cycles the echo under every scene from now on, swarm or not (the wall gives one only to swarms); ?echo=<style> starts
  // with one, e.g. for a headless frame-time check.
  const echoQuery = new URLSearchParams(location.search).get('echo');
  let echo: Echo = ECHO_STYLES.find((s) => s === echoQuery) ?? 'off';
  compositor.setEcho(echo);
  const show = () => {
    const w = WAYS[way];
    const seconds = w.kind === 'cut' ? 0 : w.kind === 'nothing' ? (CONFIG.director.transition.nothingBeats * 60) / (features.bpm ?? 128) : 0.5;
    compositor.show(list[i], seed, seconds, (performance.now() - t0) / 1000, 'near', w);
  };
  // k fakes a breakdown and its drop, so each scene's life cycle shows without waiting for one in the music: the kick
  // stops (out from then on) until k again, which is the drop if the kick was out 4 bars.
  const sim = { outAt: null as number | null, back: null as number | null, dropAt: -Infinity, size: 0 };
  // n fakes a blend into the next scene, N abandons it, h cuts the bass and snaps it back (design §5 *Hands*) — as FLX4
  // messages through the real hands model, so the page shows what the wall would: the new fader up (a bar later, the
  // minority), the old deck's bass and mids out (it grows), the old filter wound up (a bar later, the handover).
  const fake: { due: number; data: [number, number, number] }[] = [];
  const send = (t: number, ch: number, cc: number, v: number) => {
    fake.push({ due: t, data: [0xb0 + ch, cc, v] });
    fake.sort((a, b) => a.due - b.due);
  };
  // From the deck that is up (deck 1 before any) to the other one.
  const upDeck = () => ((features.hands?.decks[1].fader ?? 0) > CONFIG.hands.upAt && !((features.hands?.decks[0].fader ?? 0) > CONFIG.hands.upAt) ? 1 : 0);
  let old = 0;
  const blendSteps = [
    (t: number) => {
      old = upDeck();
      send(t, old, 19, 127);
      for (const cc of [7, 11, 15]) send(t, 1 - old, cc, 64); // the new deck's EQ and filter flat
      send(t, 6, 23 + 1 - old, 64);
      send(t, 1 - old, 19, 0);
      send(t + 0.05, 1 - old, 19, 127);                        // both decks alike: the minority
    },
    (t: number) => { send(t, old, 15, 0); send(t, old, 11, 20); }, // the old bass out, its mids down: three quarters of the sound new
    (t: number) => {
      send(t, 6, 23 + old, 110);                               // the old deck all but gone: the handover a bar on
      send(t + 4 * (240 / (features.bpm ?? 128)), old, 19, 0); // its fader down well after, so the next n starts from the new deck
    },
  ];
  let blendStep = 0;
  let cutting = false;
  let cutDeck = 0;

  // ?pair=<a>,<b>: the two scenes take turns every 16 bars, each change a morph as on the wall — to judge how one
  // scene flows into another (design §6).
  const byId = new Map(loadShaderScenes().map((s) => [s.id, s]));
  const pair = new URLSearchParams(location.search).get('pair')?.split(',').map((id) => byId.get(id)!);
  const turn = { end: 0, bars: 0, seed: 1 };
  const showPair = (t: number) => {
    compositor.show(pair![turn.end], turn.seed++, (CONFIG.director.morphBeats * 60) / (features.bpm ?? 128), t);
  };
  if (pair) showPair(0);
  else show();

  // Edits made on the page, nothing saved: c copies them, to apply to pools.ts and the scene files.
  // Pools belong to a scene, so a pool key on one form of a swarm changes the whole swarm; x turns off one form.
  const KEYS: Record<string, Pool> = { m: 'main', d: 'dark', p: 'peak', b: 'breakdown', i: 'interlude' };
  const sceneOf = (id: string) => id.split(' › ')[0];
  const poolEdits = new Map<string, Set<Pool>>();
  const offEdits = new Map<string, boolean>();
  const poolsNow = (id: string) => poolEdits.get(sceneOf(id)) ?? new Set(poolsOf(sceneOf(id)));
  const offNow = (s: Scene) => offEdits.get(s.id) ?? !s.enabled;
  // Effects marked never per swarm (Shift with an effect's key), as the files have them at the start.
  const neverText = (id: string) => [...(neverWith(id) ?? [])].sort().join(', ');
  const neverAtStart = new Map(list.filter((s) => neverWith(s.id)).map((s) => [sceneOf(s.id), neverText(s.id)]));
  const changes = () => {
    const lines: string[] = [];
    for (const [id, set] of poolEdits) {
      const now = [...set].sort().join(', ') || 'none';
      if (now !== ([...poolsOf(id)].sort().join(', ') || 'none')) lines.push(`${id}: ${now}`);
    }
    for (const s of list) if (offEdits.has(s.id) && offEdits.get(s.id) !== !s.enabled) lines.push(`${s.id}: ${offNow(s) ? 'off' : 'on'}`);
    for (const [id, was] of neverAtStart) if (neverText(id) !== was) lines.push(`${id}: never ${neverText(id) || 'none'}`);
    const fxOff = EFFECTS.filter((e) => !effectOn[e.id]).map((e) => e.name);
    if (fxOff.length) lines.push(`effects off: ${fxOff.join(', ')}`);
    return lines;
  };
  let note = '';

  window.addEventListener('keydown', async (e) => {
    if (pair) {
      if (e.key === 'f') await document.documentElement.requestFullscreen();
      return;
    }
    const pool = KEYS[e.key];
    if (pool) {
      const set = new Set(poolsNow(list[i].id));
      if (!set.delete(pool)) set.add(pool);
      poolEdits.set(sceneOf(list[i].id), set);
      return;
    }
    // 2–0 switch an effect laid over the swarms off and on everywhere (scenes/effects.ts), to judge a form with and
    // without it; with Shift, mark it never for this swarm (all its forms) and back. By key position, not character:
    // Shift turns 2 into " or @.
    const effect = EFFECTS.find((x) => e.code === `Digit${x.key}`);
    if (effect) {
      const never = neverWith(list[i].id);
      if (!e.shiftKey) effectOn[effect.id] = !effectOn[effect.id];
      else if (never && !never.delete(effect.id)) never.add(effect.id);
      return;
    }
    if (e.key === 'x') {
      offEdits.set(list[i].id, !offNow(list[i]));
      return;
    }
    if (e.key === 'k') {
      const t = (performance.now() - t0) / 1000;
      if (sim.outAt === null) sim.outAt = t;
      else {
        const outBars = (t - sim.outAt) / (240 / (features.bpm ?? CONFIG.motion.fallbackBpm));
        if (outBars >= CONFIG.motion.burstGapBars) {
          sim.dropAt = t;
          sim.size = burstShare(outBars);
        }
        sim.outAt = null;
        sim.back = t;
      }
      return;
    }
    if (e.key === 'n' || e.key === 'N' || e.key === 'h') {
      const t = (performance.now() - t0) / 1000;
      if (e.key === 'n') {
        blendSteps[blendStep](t);
        blendStep = (blendStep + 1) % blendSteps.length;
      } else if (e.key === 'N') {
        send(t, 1 - old, 19, 0);
        blendStep = 0;
      } else {
        if (!cutting) cutDeck = upDeck();
        if (features.hands?.decks[cutDeck].fader == null) send(t, cutDeck, 19, 127);
        send(t, cutDeck, 15, cutting ? 64 : 0);
        cutting = !cutting;
      }
      return;
    }
    if (e.key === 't') {
      way = (way + 1) % WAYS.length;
      return;
    }
    if (e.key === 'e') {
      echo = ECHO_STYLES[(ECHO_STYLES.indexOf(echo) + 1) % ECHO_STYLES.length];
      compositor.setEcho(echo);
      return;
    }
    if (e.key === 'c') {
      const lines = changes();
      await navigator.clipboard.writeText(lines.join('\n'));
      note = `copied ${lines.length} change${lines.length === 1 ? '' : 's'}`;
      return;
    }
    note = '';
    if (e.key === 'ArrowRight') i = (i + 1) % list.length;
    else if (e.key === 'ArrowLeft') i = (i - 1 + list.length) % list.length;
    else if (e.key === 'f') {
      await document.documentElement.requestFullscreen();
      return;
    } else return;
    show();
  });

  function frame(now: number) {
    const t = (now - t0) / 1000;
    audio.analyser.getFloatFrequencyData(freq);
    audio.analyser.getFloatTimeDomainData(wave);
    const midi: MidiMessage[] = [];
    while (fake.length && fake[0].due <= t) midi.push({ t, data: fake.shift()!.data });
    features = analysis.frame(t, freq, wave, audio.ctx.sampleRate, midi);
    if (features.blendEvent === 'blend-start') compositor.show(list[(i + 1) % list.length], seed, 1, t, 'near', { kind: 'blend' });
    else if (features.blendEvent === 'blend-taken') i = (i + 1) % list.length;
    else if (features.blendEvent === 'blend-abandoned') compositor.show(list[i], seed, 1, t, 'near', { kind: 'blend' });
    // The faked breakdown overrides the kick; its drop is one kick, then the music's own kicks again.
    const faked = sim.outAt !== null || (sim.back !== null && t - sim.back < 0.05);
    if (faked) {
      const drop = sim.outAt === null;
      features = { ...features, idle: false, interlude: false, kick: drop, sinceKick: drop ? 0 : t - sim.outAt!, sinceDrop: drop ? t - sim.dropAt : features.sinceDrop, dropSize: drop ? sim.size : features.dropSize };
    } else if (t - sim.dropAt < 5) features = { ...features, sinceDrop: t - sim.dropAt, dropSize: sim.size };
    compositor.render(t, features);
    if (pair) {
      if (features.barLine) turn.bars++;
      if (turn.bars >= 16) {
        turn.bars = 0;
        turn.end = 1 - turn.end;
        showPair(t);
      }
      $('hud').textContent = [
        pair.map((p) => p.id).join('  ⇄  '),
        `now: ${pair[turn.end].id}  bar ${turn.bars} of 16`,
        `bpm ${features.bpm?.toFixed(1) ?? '—'}${compositor.damped ? '  FLASH-DAMPED' : ''}`,
        'f fullscreen',
        ...errors.slice(-3),
      ].join('\n');
      requestAnimationFrame(frame);
      return;
    }
    const s = list[i];
    const order = Object.keys(KEYS).map((k) => KEYS[k]);
    const pools = [...poolsNow(s.id)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    $('hud').textContent = [
      `${i + 1}/${list.length}  ${s.id}  [${offNow(s) ? 'OFF' : 'on'}]  pools: ${pools.join(', ') || 'none'}`,
      `bpm ${features.bpm?.toFixed(1) ?? '—'} (second hearing ${ears.read()?.bpm?.toFixed(1) ?? '—'})  ${features.character}${features.breakdown ? ' BREAKDOWN' : ''}${features.interlude ? ' INTERLUDE' : ''}${compositor.damped ? '  FLASH-DAMPED' : ''}`,
      s.describe?.() ?? '',
      `← → step (t: ${wayName(WAYS[way])})   e echo: ${echo}   k ${sim.outAt === null ? 'breakdown' : `drop (kick out ${(t - sim.outAt).toFixed(0)} s)`}   m d p b i main/dark/peak/breakdown/interlude   x on/off   f fullscreen`,
      `n blend (step ${blendStep + 1} of ${blendSteps.length})   N abandon   h ${cutting ? 'snap the bass back' : 'cut the bass'}   c copy changes (${changes().length})${note ? `  — ${note}` : ''}`,
      EFFECTS.map((x) => `${x.key} ${x.name}${effectOn[x.id] ? '' : ' OFF'}${neverWith(s.id)?.has(x.id) ? ' NEVER HERE' : ''}`).join('   ') + '   (Shift: never with this scene)',
      ...(features.hands ? [handsLine(features.hands)] : []),
      ...errors.slice(-3),
    ].join('\n');
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// The picker goes at the first choice, not once the audio is open: a long set takes seconds to decode, and pressing
// Live meanwhile started a second, silent run on top (2026-12-01 — the scene only drifted).
$('live').addEventListener('click', async () => {
  $('pick').remove();
  run(await openBlackHole());
});
$('file').addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  $('pick').remove();
  run(await fromFile(f));
});
