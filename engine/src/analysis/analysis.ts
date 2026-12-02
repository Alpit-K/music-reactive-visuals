import type { MidiMessage } from '../audio/midi';
import { CONFIG } from '../config';
import type { Features } from '../scenes/types';
import { bandEnergies, rmsDb } from './bands';
import { CharacterModel } from './character';
import { Hands } from './hands';
import { Interlude } from './interlude';
import { BeatClock } from './clock';
import { KickDetector } from './kicks';
import { MotionFeatures } from './motion';
import { Surge } from './surge';
import { TimeWindow } from './timeWindow';

const db = (x: number) => 20 * Math.log10(x + 1e-9);

/** One call per animation frame: raw spectrum in, Features out. */
export class Analysis {
  bands: number[] = [0, 0, 0, 0, 0, 0];
  private kicks = new KickDetector();
  private clock = new BeatClock();
  private character = new CharacterModel();
  private surge = new Surge();
  private interlude = new Interlude();
  private motion = new MotionFeatures();
  private hands = new Hands();
  private heardHands = false; // any FLX4 message yet: until then Features.hands is null
  private norm = [0, 1, 2, 3].map(() => new TimeWindow(CONFIG.normaliseS));
  private lastKick = -Infinity;
  private swell = 0;
  private lastT: number | null = null;

  /** `midi`: the FLX4's messages since the last frame; `midiLost`: it went away (design §5 *Hands*). */
  frame(t: number, freqDb: Float32Array, wave: Float32Array, sampleRate: number, midi: MidiMessage[] = [], midiLost = false): Features {
    const b = bandEnergies(freqDb, sampleRate);
    this.bands = b;
    const rms = rmsDb(wave);
    const kick = this.kicks.push(t, b[0]);
    if (kick) this.lastKick = t;
    const clock = this.clock.update(t, kick);
    if (midiLost) this.hands.reset();
    for (const m of midi) this.hands.push(m);
    if (midi.length > 0) this.heardHands = true;
    const hands = this.hands.update(t, clock.bpm, rms > CONFIG.idle.db);
    // A hand's drop is the kick returning, for the swarm: the form is whole at the hand's moment, not a beat later.
    if (hands.drop !== null) this.lastKick = t;
    const ch = this.character.update(t, kick, b[0], b[1], rms, clock.bpm, hands.coloured);
    const il = this.interlude.update(t, b, rms);

    // Visual bands: each against its own trailing range, so loud and quiet masters look alike.
    const raw = [db(b[0]), db(b[1]), db((b[2] + b[3]) / 2), db((b[4] + b[5]) / 2)];
    const [sub, bass, mids, highs] = raw.map((x, i) => {
      const w = this.norm[i];
      w.push(t, x);
      w.prune(t);
      const lo = w.min();
      const range = w.max() - lo;
      return range > 1e-6 ? Math.min(1, Math.max(0, (x - lo) / range)) : 0;
    });
    const dt = this.lastT === null ? 0 : t - this.lastT;
    this.lastT = t;
    this.swell += (bass - this.swell) * (1 - Math.exp(-dt / CONFIG.swellS));
    const motion = this.motion.update(t, kick, t - this.lastKick, clock.bpm, ch.character, highs, ch.idle || il.interlude, hands);

    return {
      sub, bass, swell: this.swell, ...motion, mids, highs,
      kick,
      sinceKick: t - this.lastKick,
      bpm: clock.bpm,
      beat: clock.beat,
      beatPhase: clock.beatPhase,
      bar: clock.bar,
      barLine: clock.barLine,
      character: ch.character,
      breakdown: ch.breakdown,
      idle: ch.idle,
      surge: this.surge.update(t, rms, raw[3], t - this.lastKick),
      interlude: il.interlude,
      busyness: il.busyness,
      rmsDb: rms,
      subDominanceDb: ch.subDominanceDb,
      tempoBpm: ch.tempoBpm,
      blend: hands.blend,
      blendEvent: hands.event,
      hands: this.heardHands ? hands : null,
    };
  }
}
