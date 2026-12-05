import type { BlendEvent } from '../analysis/hands';
import { CONFIG } from '../config';
import { pickExcept } from '../scenes/lifeCycle';
import { MORPH_STYLES, type Character, type Echo, type Pool, type Transition } from '../scenes/types';
import { rng } from './rng';

export type DirectorEvent = 'start' | 'character' | 'breakdown' | 'drop' | 'rotate' | 'silence' | 'audio-returns' | 'scene-failed' | 'interlude' | 'interlude-ends' | 'blend' | 'track' | 'blend-abandoned';

export interface DirectorScene {
  id: string;
  pools: readonly Pool[]; // the moments it shows at (scenes/pools.ts)
  swarm?: boolean; // a particle swarm: a change between two of them morphs rather than crossfades
}

export interface Decision {
  time: number;
  bar: number;
  event: DirectorEvent;
  sceneId: string;
  seed: number;
  level: Character;
  crossfadeBeats: number | null;
  crossfadeS: number;
  colour: 'near' | 'own'; // near: the new scene takes the palette closest to the one showing; own: its own (a character change)
  transition: Transition;  // swarm to swarm; a crossfade between other scenes ignores it
  echo: Echo;              // swarms only, and only with echo on (CONFIG.echo.live); otherwise off
}

export interface DirectorInput {
  time: number;
  bar: number;
  barLine: boolean;
  bpm: number | null;
  character: Character;
  breakdown: boolean;
  idle: boolean;
  interlude: boolean;
  blendEvent: BlendEvent | null; // the FLX4's faders (design §5 *Hands*); null without one — required, so the wall cannot forget to pass it
  arming: boolean;               // a fader just rose: a blend may start within the bar (HandsReading.rising); false without an FLX4
}

/** Chooses which scene is shown and when (design §6). Pure: same seed and inputs → same decisions. */
export class Director {
  current: string | null = null;
  private active: Pool | null = null;
  private seed = 0;
  private sceneBar = 0;
  private changedAt = -Infinity; // the last change on screen, which an abandoned blend's restored counts do not undo
  private activeSince = 0;       // when the pool showing became the one showing
  private beforeBreakdown: { id: string; seed: number; bar: number } | null = null;
  private breakdownSince: number | null = null; // when the breakdown flag went up, while it is up
  private lastDrop = -Infinity;
  private dropBar = -Infinity;
  private lastShown = new Map<string, number>(); // show order, so equal timestamps cannot tie
  private shown = 0;
  private disabled = new Set<string>();
  private rand: () => number;
  private transitionRand: () => number; // its own stream, so picking a transition leaves the scene picks as they were
  private lastTransition: string | null = null;
  private echoRand: () => number; // its own stream too: echo on or off leaves the scene and transition picks as they were
  private echo: Echo = 'off';
  // During a blend: what showed before it, to give the wall back if the blend is abandoned.
  private blendFrom: { id: string; seed: number; echo: Echo; bar: number } | null = null;

  constructor(private scenes: DirectorScene[], seed: number, private echoOn = false) {
    this.rand = rng(seed);
    this.transitionRand = rng(seed ^ 0x7a17);
    this.echoRand = rng(seed ^ 0xec40);
  }

  update(i: DirectorInput): Decision | null {
    if (i.breakdown) this.breakdownSince ??= i.time;
    // A drop ends a breakdown of the music's own pools; the flag falling in an interlude or silence is a stray kick.
    const dropped = !i.breakdown && this.breakdownSince !== null && this.active !== 'interlude' && this.active !== 'idle';
    if (!i.breakdown) this.breakdownSince = null;
    if (dropped) {
      this.lastDrop = i.time;
      this.dropBar = i.bar;
    }
    const want = this.wanted(i);
    if (this.current === null) return this.show(want, 'start', i, null);

    // A blend (design §5 *Hands*): the incoming track's scene shares the dots by the faders until one track has the wall.
    // Meanwhile nothing else changes but silence.
    if (i.blendEvent === 'blend-start' && !this.blendFrom && this.active !== 'idle' && want !== 'idle' && this.isSwarm(this.current)) return this.blendIn(want, i);
    if (this.blendFrom) {
      if (i.blendEvent === 'blend-taken') {
        this.blendFrom = null;
        this.sceneBar = i.bar;
        this.changedAt = i.time;
        return this.mark('track', i);
      }
      if (i.blendEvent === 'blend-abandoned') return this.blendBack(i);
      if (want !== 'idle') return null;
      this.blendFrom = null;
    }

    // A breakdown under longBreakdownS keeps the scene: the swarm calms with the groove and bursts on the drop
    // (2026-11-12 — 71 breakdowns in five sets each changed scene and cut back seconds later). The drop is still logged.
    if (dropped && this.active !== 'breakdown') return this.mark('drop', i);

    if (want !== this.active) {
      const event = this.eventFor(this.active!, want);
      if (event === 'drop') return this.drop(want, i);
      if (event === 'interlude') return this.showFor(want, event, i, CONFIG.director.interlude.crossfadeS);
      if (event === 'interlude-ends') {
        // Held a while, as the interlude flag can fall within seconds (set 2026-12-04: two lasted 10 and 16 s), and morphed
        // like the drop: a hard cut read as a scene appearing from nowhere.
        if (i.time - this.activeSince < CONFIG.director.interlude.minS) return null;
        return this.show(want, event, i, CONFIG.director.crossfadeBeats.drop);
      }
      // A character change waits out a breakdown too: the scene holds until the drop (2026-11-12).
      if (event === 'character' && (i.breakdown || i.time - this.changedAt < CONFIG.director.minStayS)) return null;
      const immediate = event === 'silence' || event === 'audio-returns' || i.bpm === null;
      if (immediate) return this.show(want, event, i, null);
      if (i.barLine) return this.show(want, event, i, CONFIG.director.crossfadeBeats[event as 'character' | 'breakdown']);
      return null;
    }

    // No beat to count bars by: an interlude rotates on a timer.
    if (want === 'interlude') {
      if (i.time - this.changedAt < CONFIG.director.interlude.rotateS || this.candidates(want).length === 0) return null;
      return this.showFor(want, 'rotate', i, CONFIG.director.interlude.crossfadeS);
    }

    // No rotation in a breakdown, nor just after its drop: a change seconds after the burst would undo it. Nor within
    // minShowS of the last change, nor while a fader rises (set 2026-12-04: a rotation 14 s after a drop, 1.4 s after an
    // abandoned blend, and three 1–2 s before a blend brought in yet another scene).
    if (i.breakdown || i.bar - this.dropBar < CONFIG.director.afterDropBars) return null;
    if (i.time - this.changedAt < CONFIG.director.minShowS || i.arming) return null;
    if (i.barLine && i.bar - this.sceneBar >= CONFIG.director.rotateBars) {
      if (this.candidates(want).length === 0) return null;
      return this.show(want, 'rotate', i, CONFIG.director.rotateBeats[want]);
    }
    return null;
  }

  disable(sceneId: string, i: DirectorInput): Decision | null {
    this.disabled.add(sceneId);
    if (sceneId !== this.current) return null;
    this.blendFrom = null;
    this.current = null; // so the failed scene is not "current" when excluded from candidates
    return this.show(this.wanted(i), 'scene-failed', i, null);
  }

  private wanted(i: DirectorInput): Pool {
    // Just after a drop, a smooth 30 s window is the breakdown, not an interlude (2026-10-10).
    const afterDrop = i.time - this.lastDrop < CONFIG.director.interlude.afterDropS;
    if (!i.idle && i.interlude && !afterDrop && this.pool('interlude').length > 0) return 'interlude';
    const long = this.breakdownSince !== null && i.time - this.breakdownSince >= CONFIG.director.longBreakdownS && this.pool('breakdown').length > 0;
    let p: Pool = i.idle ? 'idle' : long ? 'breakdown' : i.character === 'peak' ? 'peak' : i.character === 'dark' ? 'dark' : 'main';
    if (p === 'dark' && this.pool('dark').length === 0) p = 'main'; // dark is main, harder: without its own scenes it shows main's
    return this.pool(p).length > 0 ? p : 'idle';
  }

  private eventFor(from: Pool, to: Pool): DirectorEvent {
    if (to === 'idle') return 'silence';
    if (from === 'idle') return 'audio-returns';
    if (to === 'interlude') return 'interlude';
    if (from === 'interlude') return 'interlude-ends';
    if (to === 'breakdown') return 'breakdown';
    if (from === 'breakdown') return 'drop';
    return 'character';
  }

  private pool(p: Pool) {
    return this.scenes.filter((s) => s.pools.includes(p) && !this.disabled.has(s.id));
  }

  private candidates(f: Pool) {
    return this.pool(f).filter((s) => s.id !== this.current);
  }

  // Scenes never shown first; after that, any of the least recently shown share of the pool, so each pass through a
  // pool comes in a new order and a scene still waits for the rest of that share before it returns.
  private oldest<T extends { id: string }>(options: T[]): T {
    const at = (s: T) => this.lastShown.get(s.id) ?? -Infinity;
    const byAge = [...options].sort((a, b) => at(a) - at(b));
    const unseen = byAge.filter((s) => at(s) === -Infinity);
    const from = unseen.length > 0 ? unseen : byAge.slice(0, Math.ceil(byAge.length * CONFIG.director.pickFromOldest));
    return from[Math.floor(this.rand() * from.length)];
  }

  // The drop cuts back to the music's own pool — main, dark or peak. Landing every drop on peak put
  // psychedelic scenes all through a relaxed set (2026-10-10). It brings back the scene shown before the
  // breakdown, still counting its 64 bars from when it first showed, unless those bars are already up.
  private drop(f: Pool, i: DirectorInput): Decision | null {
    const prev = this.beforeBreakdown;
    this.beforeBreakdown = null;
    const keep = prev && this.pool(f).some((s) => s.id === prev.id) && i.bar - prev.bar < CONFIG.director.rotateBars ? prev : undefined;
    const dec = this.show(f, 'drop', i, CONFIG.director.crossfadeBeats.drop, f, keep);
    if (dec && keep) this.sceneBar = keep.bar;
    return dec;
  }

  private showFor(f: Pool, event: DirectorEvent, i: DirectorInput, seconds: number): Decision | null {
    const dec = this.show(f, event, i, null);
    if (dec) dec.crossfadeS = seconds;
    return dec;
  }

  // A decision that changes nothing on screen, for the log: the drop after a breakdown that kept its scene.
  private mark(event: DirectorEvent, i: DirectorInput): Decision {
    return { time: i.time, bar: i.bar, event, sceneId: this.current!, seed: this.seed, level: i.character, crossfadeBeats: 0, crossfadeS: 0, colour: 'near', transition: { kind: 'morph', style: 0 }, echo: this.echo };
  }

  // A change between two swarms morphs in one of MORPH_STYLES, never the one before. Through nothing and the cut are
  // the curation page's only (set 2026-12-04: "visuals not morphing but just directly appearing").
  private transition(): Transition {
    const weights: Record<string, number> = {};
    MORPH_STYLES.forEach((_, s) => (weights[s] = 1));
    const k = pickExcept(weights, this.lastTransition, this.transitionRand());
    this.lastTransition = k;
    return { kind: 'morph', style: Number(k) };
  }

  private isSwarm(id: string | null): boolean {
    return this.scenes.some((s) => s.id === id && s.swarm);
  }

  // The incoming track's scene comes from the pool the music wants now: a character change still waiting out minStayS
  // is the old track's (set 2026-11-19: peak had ended, and the blend brought in a peak scene for four minutes).
  private blendIn(want: Pool, i: DirectorInput): Decision | null {
    const before = { id: this.current!, seed: this.seed, echo: this.echo, bar: this.sceneBar };
    const dec = this.show(want, 'blend', i, null);
    if (!dec) return null;
    this.blendFrom = before;
    return this.held(dec);
  }

  // The scene before the blend comes back as it was — seed, echo and its 64 bars, though a rotation still waits minShowS
  // — with the near palette, so the dots that never left it do not change colour.
  private blendBack(i: DirectorInput): Decision | null {
    const prev = this.blendFrom!;
    this.blendFrom = null;
    const dec = this.show(this.active!, 'blend-abandoned', i, null, this.active!, prev);
    if (!dec) return null;
    this.echo = dec.echo = prev.echo;
    this.sceneBar = prev.bar;
    return this.held(dec);
  }

  // A blend's morph is driven by the faders (Features.blend), not by time: its length here is nominal.
  private held(dec: Decision): Decision {
    return { ...dec, transition: { kind: 'blend' }, crossfadeBeats: null, crossfadeS: 1, colour: 'near' };
  }

  private show(f: Pool, event: DirectorEvent, i: DirectorInput, beats: number | null, from: Pool = f, keep?: { id: string; seed: number }): Decision | null {
    if (this.pool(from).length === 0) from = f;
    let options = this.candidates(from);
    if (options.length === 0) options = this.pool(from); // a pool of one: keep showing it after a pool change
    if (options.length === 0) return null;
    let pick: { id: string };
    let seed: number;
    if (keep) {
      pick = keep;
      seed = keep.seed;
    } else {
      pick = this.oldest(options);
      seed = Math.floor(this.rand() * 2 ** 32);
    }

    const isSwarm = (id: string | null) => this.isSwarm(id);
    let transition: Transition = { kind: 'morph', style: 0 };
    if (beats !== null && beats > 0 && isSwarm(this.current) && isSwarm(pick.id)) {
      transition = this.transition();
      beats = Math.max(beats, CONFIG.director.morphBeats);
    }
    if (f === 'breakdown' && this.active !== 'breakdown' && this.current !== null) this.beforeBreakdown = { id: this.current, seed: this.seed, bar: this.sceneBar };
    // A full-screen shader scene would only lift its whole picture under an echo: swarms only.
    this.echo = this.echoOn && isSwarm(pick.id) ? pickExcept(CONFIG.echo.weights, null, this.echoRand()) : 'off';
    this.current = pick.id;
    if (f !== this.active) this.activeSince = i.time;
    this.active = f;
    this.seed = seed;
    this.sceneBar = i.bar;
    this.lastShown.set(pick.id, ++this.shown);
    this.changedAt = i.time;
    const crossfadeS = beats === 0 ? 0 : beats !== null && i.bpm ? (beats * 60) / i.bpm : CONFIG.director.immediateCrossfadeS;
    return { time: i.time, bar: i.bar, event, sceneId: pick.id, seed, level: i.character, crossfadeBeats: beats !== null && i.bpm ? beats : null, crossfadeS, colour: event === 'character' ? 'own' : 'near', transition, echo: this.echo };
  }
}
