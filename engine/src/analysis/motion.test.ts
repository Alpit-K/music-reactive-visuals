import { describe, expect, it } from 'vitest';
import type { Character } from '../scenes/types';
import { burstShare } from './hands';
import { MotionFeatures } from './motion';

const FPS = 60;
const BPM = 128;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;

type Out = ReturnType<MotionFeatures['update']>;

/** Drives the features at 60 fps from `from` to `to` s; kicks on every beat while `playing(t)`. */
function run(m: MotionFeatures, from: number, to: number, opts: { playing: (t: number) => boolean; character?: Character; highs?: number; calm?: boolean; state: { lastKick: number; nextKick: number } }): Out[] {
  const out: Out[] = [];
  for (let f = Math.round(from * FPS); f < Math.round(to * FPS); f++) {
    const t = f / FPS;
    let kick = false;
    if (t >= opts.state.nextKick) {
      if (opts.playing(t)) {
        kick = true;
        opts.state.lastKick = t;
      }
      opts.state.nextKick += BEAT;
    }
    out.push(m.update(t, kick, t - opts.state.lastKick, BPM, opts.character ?? 'main', opts.highs ?? 0, opts.calm ?? false));
  }
  return out;
}

const fresh = () => ({ m: new MotionFeatures(), state: { lastKick: -Infinity, nextKick: 0 } });
const last = (xs: Out[]) => xs[xs.length - 1];

describe('MotionFeatures', () => {
  it('groove reaches 0.55 within 6 s of steady main kicks and falls to 0.05 within 8 s of them stopping', () => {
    const { m, state } = fresh();
    expect(last(run(m, 0, 6, { playing: () => true, state })).groove).toBeGreaterThanOrEqual(0.55);
    expect(last(run(m, 6, 14, { playing: () => false, state })).groove).toBeLessThanOrEqual(0.05);
  });

  it('groove eases toward 1.0 in peak and 0.85 in dark', () => {
    for (const [character, level] of [['peak', 1.0], ['dark', 0.85]] as const) {
      const { m, state } = fresh();
      expect(last(run(m, 0, 20, { playing: () => true, character, state })).groove).toBeCloseTo(level, 1);
    }
  });

  it('the dance is at its level by the second kick of a drop, and near gone 2 bars after the kick stops', () => {
    const { m, state } = fresh();
    run(m, 0, 10, { playing: () => true, state });
    const out = run(m, 10, 10 + 8 * BAR, { playing: () => false, state });
    expect(out[Math.round(2 * BAR * FPS)].groove).toBeLessThan(0.1);
    const back = run(m, 10 + 8 * BAR, 10 + 8 * BAR + 2.2 * BEAT, { playing: () => true, state });
    expect(last(back).groove).toBeCloseTo(0.6, 2);
  });

  it('a drop takes the burst share for how long the kick was out: the small burst after 4 bars, all of it after 16', () => {
    const sizeAfter = (bars: number) => {
      const { m, state } = fresh();
      run(m, 0, 10, { playing: () => true, state });
      const back = 10 + bars * BAR;
      return last(run(m, 10, back + 2 * BEAT, { playing: (t) => t >= back, state })).dropSize;
    };
    // The kick was last playing a beat or so before it stopped, so the measured gap is a little over `bars`.
    expect(sizeAfter(5)).toBeGreaterThanOrEqual(burstShare(5));
    expect(sizeAfter(5)).toBeLessThan(burstShare(5.5));
    expect(sizeAfter(10)).toBeGreaterThanOrEqual(burstShare(10));
    expect(sizeAfter(10)).toBeLessThan(burstShare(10.5));
    expect(sizeAfter(17)).toBe(1);
  });

  it('bursts on a hand drop at once, and the kick a beat later does not burst again (Review Focus 3)', () => {
    const { m, state } = fresh();
    run(m, 0, 10, { playing: () => true, state });
    run(m, 10, 10 + 8 * BAR, { playing: () => false, state });
    const t = 10 + 8 * BAR;
    const out: Out[] = [];
    for (let f = Math.round(t * FPS); f < Math.round((t + 2 * BAR) * FPS); f++) {
      const now = f / FPS;
      const handDrop = f === Math.round(t * FPS);
      if (handDrop) state.lastKick = now; // the analysis counts a hand drop as the kick returning
      const kick = now >= t + BEAT && now - state.lastKick >= BEAT - 1e-9;
      if (kick) state.lastKick = now;
      out.push(m.update(now, kick, now - state.lastKick, BPM, 'main', 0, false, { tension: 0, drop: handDrop ? 0.15 : null }));
    }
    expect(out[0].sinceDrop).toBe(0);
    expect(out[0].dropSize).toBe(0.15);
    expect(last(out).sinceDrop).toBeCloseTo(2 * BAR - 1 / FPS, 5);
    expect(last(out).dropSize).toBe(0.15);
  });

  it("takes the larger of the sound's tension and the hands'", () => {
    const { m, state } = fresh();
    run(m, 0, 10, { playing: () => true, state });
    let o: Out | null = null;
    for (let f = 600; f < 660; f++) o = m.update(f / FPS, false, f / FPS - state.lastKick, BPM, 'main', 0, false, { tension: 0.7, drop: null });
    expect(o!.tension).toBe(0.7);
  });

  it('a lone kick lifts groove below 0.2', () => {
    const { m, state } = fresh();
    state.lastKick = 0;
    state.nextKick = 3;
    const out = run(m, 0.01, 6, { playing: (t) => t < 3.1, state });
    expect(Math.max(...out.map((o) => o.groove))).toBeLessThan(0.2);
  });

  it('a lone kick 3 s after the kick stopped fires no drop', () => {
    const { m, state } = fresh();
    run(m, 0, 10, { playing: () => true, state });
    const lone = 28 * BEAT;
    const out = run(m, 10, 16, { playing: (t) => Math.abs(t - lone) < 0.01, state });
    expect(out.some((o) => o.sinceDrop === 0)).toBe(false);
  });

  it('the first kick after 4 bars without one sets sinceDrop to 0; after 3 bars it does not', () => {
    for (const [gapBars, fires] of [[4, true], [3, false]] as const) {
      const { m, state } = fresh();
      run(m, 0, 10, { playing: () => true, state });
      const back = 10 + gapBars * BAR;
      const out = run(m, 10, back + 1, { playing: (t) => t >= back - 0.01, state });
      expect(out.some((o) => o.sinceDrop === 0)).toBe(fires);
    }
  });

  it('tension is 0 for the first bar out, rises with time out and with highs, and is gone within 1 s of kicks returning', () => {
    const tensionAt = (highs: number) => {
      const { m, state } = fresh();
      run(m, 0, 10, { playing: () => true, state });
      const out = run(m, 10, 10 + 12 * BAR, { playing: () => false, highs, state });
      const atBar = (b: number) => out[Math.round(b * BAR * FPS) - 1].tension;
      const back = run(m, 10 + 12 * BAR, 10 + 12 * BAR + 1, { playing: () => true, highs, state });
      return { firstBar: atBar(0.9), four: atBar(4), eight: atBar(8), after: last(back).tension };
    };
    const lo = tensionAt(0);
    const hi = tensionAt(1);
    expect(lo.firstBar).toBe(0);
    expect(lo.eight).toBeGreaterThan(lo.four);
    expect(hi.eight).toBeGreaterThan(lo.eight);
    expect(lo.after).toBeLessThan(0.02);
    expect(hi.after).toBeLessThan(0.02);
  });

  it('tensionTurn never decreases', () => {
    const { m, state } = fresh();
    const out = [
      ...run(m, 0, 10, { playing: () => true, state }),
      ...run(m, 10, 40, { playing: () => false, highs: 1, state }),
      ...run(m, 40, 50, { playing: () => true, state }),
    ];
    expect(out.every((o, i) => i === 0 || o.tensionTurn >= out[i - 1].tensionTurn)).toBe(true);
    expect(last(out).tensionTurn).toBeGreaterThan(0);
  });

  it('builds no tension before the first kick, nor in an interlude or silence', () => {
    const { m, state } = fresh();
    expect(last(run(m, 0, 20, { playing: () => false, highs: 1, state })).tensionTurn).toBe(0);
    run(m, 20, 30, { playing: () => true, state });
    const calm = run(m, 30, 60, { playing: () => false, highs: 1, calm: true, state });
    expect(Math.max(...calm.map((o) => o.tension))).toBe(0);
  });

  it('lets a build go after 32 bars without a kick: a long kick-free stretch is not a build', () => {
    const { m, state } = fresh();
    run(m, 0, 10, { playing: () => true, state });
    const out = run(m, 10, 10 + 40 * BAR, { playing: () => false, highs: 1, state });
    expect(out[Math.round(20 * BAR * FPS)].tension).toBeGreaterThan(0.5);
    expect(last(out).tension).toBe(0);
  });

  it('a fill kick in a breakdown does not rob the drop of its burst', () => {
    const { m, state } = fresh();
    run(m, 0, 10, { playing: () => true, state });
    const fill = 30;
    const drop = fill + 3 * BAR;
    const out = run(m, 10, drop + 2, { playing: (t) => Math.abs(t - fill) < 0.01 || t >= drop - 0.01, state });
    const back = out.findIndex((o, i) => i > 0 && (10 + i / FPS) >= drop - 0.02 && o.sinceDrop === 0);
    expect(back).toBeGreaterThan(-1);
  });

  it('lets hand tension ease out, not vanish in a frame (review)', () => {
    const { m, state } = fresh();
    run(m, 0, 10, { playing: () => true, state });
    // calm: no build from the sound (its kick has stopped), so only the hands' tension shows.
    const at = (t: number, hand: number) => m.update(t, false, t - state.lastKick, BPM, 'main', 0, true, { tension: hand, drop: null }).tension;
    for (let f = 600; f < 660; f++) at(f / FPS, 0.8);
    expect(at(660 / FPS, 0)).toBeGreaterThan(0.7);
    let t = 0;
    for (let f = 661; f < 720; f++) t = at(f / FPS, 0);
    expect(t).toBe(0);
  });
});
