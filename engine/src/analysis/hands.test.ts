import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { burstShare, Hands, type HandsReading } from './hands';

const FPS = 60;
const BPM = 128;
const BEAT = 60 / BPM;
const BAR = 4 * BEAT;
const H = CONFIG.hands;

type Step = [t: number, ch: number, cc: number, v: number];
const cc = (t: number, ch: number, n: number, v: number) => ({ t, data: [0xb0 + ch, n, v] as [number, number, number] });

/** Plays the script at 60 fps from 0 to `until` s, pushing each message as its time comes; every reading. */
function run(steps: Step[], until: number, opts: { sounding?: boolean | ((t: number) => boolean); hands?: Hands; from?: number } = {}): HandsReading[] {
  const hands = opts.hands ?? new Hands();
  const queue = [...steps].sort((a, b) => a[0] - b[0]);
  const out: HandsReading[] = [];
  for (let f = Math.round((opts.from ?? 0) * FPS); f <= Math.round(until * FPS); f++) {
    const t = f / FPS;
    while (queue.length && queue[0][0] <= t) {
      const [at, ch, n, v] = queue.shift()!;
      hands.push(cc(at, ch, n, v));
    }
    const s = opts.sounding ?? true;
    out.push(hands.update(t, BPM, typeof s === 'function' ? s(t) : s));
  }
  return out;
}
const at = (out: HandsReading[], t: number) => out[Math.round(t * FPS)];
const events = (out: HandsReading[]) => out.map((r) => r.event).filter((e) => e !== null);

// Deck faders: CC 19 on channels 0 and 1; EQ high / mid / low CC 7 / 11 / 15; filter channel 6, CC 23 and 24 (spike-findings §13).
const fader = (t: number, deck: number, v: number): Step => [t, deck, 19, v];
const low = (t: number, deck: number, v: number): Step => [t, deck, 15, v];
const mid = (t: number, deck: number, v: number): Step => [t, deck, 11, v];
const high = (t: number, deck: number, v: number): Step => [t, deck, 7, v];
const filter = (t: number, deck: number, v: number): Step => [t, 6, 23 + deck, v];

describe('Hands', () => {
  it('fader MSB then LSB gives the 14-bit value', () => {
    const hands = new Hands();
    hands.push(cc(0, 0, 19, 64));
    hands.push(cc(0, 0, 51, 0));
    expect(hands.update(0, BPM, true).decks[0].fader).toBeCloseTo(8192 / 16383, 6);
  });

  it('knows nothing of controls that have not moved', () => {
    const r = new Hands().update(0, BPM, true);
    const none = { fader: null, low: null, mid: null, high: null, filter: null };
    expect(r.decks).toEqual([none, none]);
    expect(r.blend).toBeNull();
    expect(r.coloured).toBe(false);
    expect(r.tension).toBe(0);
  });

  it('starts a blend once a risen fader has stayed up a bar while the other deck is up', () => {
    const out = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 64)], 10 + H.holdBars * BAR + 8 * BEAT);
    expect(events(out)).toEqual(['blend-start']);
    expect(at(out, 10 + H.holdBars * BAR - 0.05).blend).toBeNull();
    expect(at(out, 10 + H.holdBars * BAR + 0.05).blend?.from).toBe(0);
    // Its share of the sound is 64/127 against 1: two thirds of an even blend, so two thirds of the minority.
    const rel = 64 / 127 / (1 + 64 / 127);
    expect(out[out.length - 1].blend!.share).toBeCloseTo(H.minority * 2 * rel, 2);
  });

  it('starts a blend from a playing deck whose fader has not moved, but only with sound (Review Focus 1)', () => {
    const until = 10 + H.holdBars * BAR + 1;
    expect(events(run([fader(9, 1, 0), fader(10, 1, 64)], until))).toEqual(['blend-start']);
    expect(at(run([fader(9, 1, 0), fader(10, 1, 64)], until), until).blend?.from).toBe(0);
    expect(events(run([fader(9, 1, 0), fader(10, 1, 64)], until, { sounding: false }))).toEqual([]);
  });

  it('keeps the incoming form a minority while both decks sound alike, then hands over maxBlendBars after it was first heard (set 2026-12-04)', () => {
    // Both faders full, EQs flat: an even blend, so the new form holds the minority until the cap.
    const start = 10 + H.holdBars * BAR;
    const cap = start + H.maxBlendBars * BAR;
    const out = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127)], cap + 4);
    expect(events(out)).toEqual(['blend-start', 'blend-taken']);
    expect(at(out, cap - 0.1).blend!.share).toBeCloseTo(H.minority, 3);
    const taken = out.findIndex((r) => r.event === 'blend-taken');
    expect(taken / FPS).toBeGreaterThan(cap);
  });

  it('starts the cap only once the new deck is heard: raised with its EQs killed, the blend waits, never abandoned (set 2026-12-04)', () => {
    // The user's way in: fader up with all three EQs at zero, the EQs up 40 s later. Five blends ended on their first frame.
    const open = 50;
    const steps = [fader(0, 0, 127), low(1, 1, 0), mid(1, 1, 0), high(1, 1, 0), fader(9, 1, 0), fader(10, 1, 127), mid(open, 1, 64), high(open, 1, 64)];
    const out = run(steps, open + H.maxBlendBars * BAR + 4);
    expect(events(out)).toEqual(['blend-start', 'blend-taken']);
    expect(at(out, open - 1).blend!.share).toBe(0);
    const taken = out.findIndex((r) => r.event === 'blend-taken');
    expect(taken / FPS).toBeGreaterThan(open + H.maxBlendBars * BAR);
  });

  it('hands the wall over once the old deck is nearly silent for a bar, its fader still up (set 2026-11-19)', () => {
    // The old deck's bass, mids and highs come down and its filter winds up; its fader never moves.
    const quiet = 20;
    const steps = [fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), low(quiet, 0, 0), mid(quiet, 0, 10), high(quiet, 0, 10), filter(quiet, 0, 100)];
    const out = run(steps, quiet + 2 * BAR + 4);
    expect(events(out)).toEqual(['blend-start', 'blend-taken']);
    const taken = out.findIndex((r) => r.event === 'blend-taken');
    expect(taken / FPS).toBeGreaterThan(quiet + H.holdBars * BAR);
    expect(out[taken].blend).toBeNull();
    expect(out[taken - 1].blend!.share).toBeGreaterThan(1 - 2 * H.settle); // it crosses 1 - settle on the event frame
  });

  it('hands over on the bass swap held a bar (set 2026-12-04)', () => {
    // The new deck comes in bass-cut; at 20 s its bass goes in as the old deck's comes out.
    const swap = 20;
    const out = run([fader(0, 0, 127), low(1, 1, 0), fader(9, 1, 0), fader(10, 1, 127), low(swap, 1, 64), low(swap, 0, 0)], swap + 2 * BAR + 4);
    expect(events(out)).toEqual(['blend-start', 'blend-taken']);
    const taken = out.findIndex((r) => r.event === 'blend-taken');
    expect(taken / FPS).toBeGreaterThan(swap + H.holdBars * BAR);
    expect(taken / FPS).toBeLessThan(swap + H.holdBars * BAR + 2);
  });

  it('grows the new form as the old deck is taken out, and never shrinks it back (user, 2026-11-19)', () => {
    // The old deck's mids and highs out at 15 s: half its sound left (bass weighs half) against the new deck's whole,
    // so a third of the sound is the old track's. Back at 25 s, all before the cap: the new form keeps what it gained.
    const out = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), mid(15, 0, 0), high(15, 0, 0), mid(25, 0, 64), high(25, 0, 64)], 35);
    expect(events(out)).toEqual(['blend-start']);
    const rel = 1 / 1.5;
    const grown = H.minority + ((1 - H.minority) * (rel - 0.5)) / 0.5;
    expect(at(out, 14).blend!.share).toBeCloseTo(H.minority, 2);
    expect(at(out, 24).blend!.share).toBeCloseTo(grown, 2);
    expect(at(out, 35).blend!.share).toBeCloseTo(grown, 2);
    for (let f = 1; f < out.length; f++) expect(out[f].blend?.share ?? 1).toBeGreaterThanOrEqual((out[f - 1].blend?.share ?? 0) - 1e-12);
  });

  it('starts no second blend at the handover from a chop of the new fader mid-blend (replay of 2026-12-04)', () => {
    const start = 10 + H.holdBars * BAR;
    const out = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), fader(start + 5, 1, 0), fader(start + 5.4, 1, 127)], start + H.maxBlendBars * BAR + 10);
    expect(events(out)).toEqual(['blend-start', 'blend-taken']);
  });

  it('starts no blend when the deck that took the wall has its fader dipped and raised, the old deck still up (replay of 2026-12-04)', () => {
    const start = 10 + H.holdBars * BAR;
    const after = start + H.maxBlendBars * BAR + 5;
    const out = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), fader(after, 1, 0), fader(after + 3, 1, 127)], after + 10);
    expect(events(out)).toEqual(['blend-start', 'blend-taken']);
    // The old deck brought back in after being pulled down is the next track, so that blends.
    const next = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), fader(after, 0, 0), fader(after + 30, 0, 127)], after + 40);
    expect(events(next)).toEqual(['blend-start', 'blend-taken', 'blend-start']);
    // The deck on the wall pulled out for longer than wallOutBars: the track brought back on it blends.
    const out2 = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), fader(after, 1, 0), fader(after + H.wallOutBars * BAR + 5, 1, 127)], after + H.wallOutBars * BAR + 15);
    expect(events(out2)).toEqual(['blend-start', 'blend-taken', 'blend-start']);
  });

  it('hands the wall to the new track once the old fader is down', () => {
    const out = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), fader(20, 0, 0)], 30);
    expect(events(out)).toEqual(['blend-start', 'blend-taken']);
  });

  it('counts a rise only while the other deck plays: a deck opened alone is not armed for later (set 2026-11-19)', () => {
    // Set start: deck 2 up, then deck 1 up as deck 2 goes down. Minutes later deck 2 comes in: that blend is 1 → 2.
    const out = run([fader(0, 1, 127), fader(5, 0, 0), fader(5, 1, 0), fader(5.1, 0, 127), fader(60, 1, 127)], 60 + H.holdBars * BAR + 1);
    expect(events(out)).toEqual(['blend-start']);
    expect(out[out.length - 1].blend?.from).toBe(0);
  });

  it('starts nothing on a tease: up and straight back down within a bar', () => {
    expect(events(run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 25), fader(10.5, 1, 0)], 20))).toEqual([]);
  });

  it('starts nothing on fader chops (set 2026-11-19: six chops changed the scene three times in 3 s)', () => {
    const chops: Step[] = Array.from({ length: 16 }, (_, i) => fader(10 + i * 0.4, 1, i % 2 === 0 ? 127 : 0));
    expect(events(run([fader(0, 0, 127), fader(9, 1, 0), ...chops], 20))).toEqual([]);
  });

  it('abandons a blend only once the new fader has stayed down a bar; a chop mid-blend is ignored', () => {
    const start = 10 + H.holdBars * BAR;
    const chop = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), fader(start + 2, 1, 0), fader(start + 2.5, 1, 127)], start + 10);
    expect(events(chop)).toEqual(['blend-start']);
    const out = run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), fader(start + 2, 1, 0)], start + 10);
    expect(events(out)).toEqual(['blend-start', 'blend-abandoned']);
    const gone = out.findIndex((r) => r.event === 'blend-abandoned');
    expect(gone / FPS).toBeGreaterThan(start + 2 + H.holdBars * BAR);
    expect(out[gone].blend).toBeNull();
    expect(out[gone - 1].blend!.share).toBeLessThan(2 * H.settle);
  });

  it('starts no blend when both faders first appear already up (Review Focus 5)', () => {
    expect(events(run([fader(0, 0, 127), fader(0, 1, 127)], 5))).toEqual([]);
  });

  it('ends a blend when the FLX4 is lost with whichever form has most of the dots, and forgets every control (Review Focus 4)', () => {
    const start = 10 + H.holdBars * BAR;
    const handing = new Hands();
    const until = start + 1 + 1.5; // the old fader down 1.5 s: the share past 0.5, still on its way to 1
    run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127), fader(start + 1, 0, 0)], until, { hands: handing });
    handing.reset();
    const r = handing.update(until + 0.1, BPM, true);
    expect(r.event).toBe('blend-taken');
    expect(r.blend).toBeNull();
    expect(r.decks[0].fader).toBeNull();

    const held = new Hands();
    run([fader(0, 0, 127), fader(9, 1, 0), fader(10, 1, 127)], start + 4, { hands: held });
    held.reset();
    expect(held.update(start + 4.1, BPM, true).event).toBe('blend-abandoned');
  });

  it('builds tension by hand with how deep and how long the bass is cut', () => {
    const out = run([fader(0, 0, 127), low(1, 0, 0)], 1 + 16 * BAR + 0.1);
    expect(at(out, 1 + 8 * BAR).tension).toBeCloseTo(0.5, 1);
    expect(at(out, 1 + 16 * BAR + 0.05).tension).toBe(1);
    expect(at(out, 1 + BEAT).tension).toBeLessThan(0.02);
  });

  it('reads a bass cut with both decks up as a swap: no tension, no drop, but coloured', () => {
    const out = run([fader(0, 0, 127), fader(0, 1, 127), low(1, 0, 0), low(1 + 8 * BAR, 0, 64)], 2 + 8 * BAR);
    expect(Math.max(...out.map((r) => r.tension))).toBe(0);
    expect(out.every((r) => r.drop === null)).toBe(true);
    expect(at(out, 1 + 4 * BAR).coloured).toBe(true);
  });

  it('drops on a snap back, sized by the cut before it', () => {
    const short = run([fader(0, 0, 127), low(1, 0, 0), low(1 + BEAT, 0, 64)], 3);
    expect(short.map((r) => r.drop).filter((d) => d !== null)).toEqual([H.pulse]);
    const long = run([fader(0, 0, 127), low(1, 0, 0), low(1 + 16 * BAR, 0, 64)], 2 + 16 * BAR);
    expect(long.map((r) => r.drop).filter((d) => d !== null)).toEqual([1]);
    expect(burstShare(4)).toBe(CONFIG.burst.small);
    expect(burstShare(1)).toBe(H.pulse);
    expect(burstShare(32)).toBe(1);
  });

  it('lets a slow return go without a drop', () => {
    const back: Step[] = Array.from({ length: 9 }, (_, i) => low(1 + 8 * BAR + (i * 4 * BEAT) / 8, 0, Math.round((i * 64) / 8)));
    const out = run([fader(0, 0, 127), low(1, 0, 0), ...back], 2 + 9 * BAR);
    expect(out.every((r) => r.drop === null)).toBe(true);
  });

  it('counts a high-pass filter as a cut, and a low-pass one only as colouring', () => {
    const hp = run([fader(0, 0, 127), filter(1, 0, 127)], 1 + 8 * BAR);
    expect(at(hp, 1 + 8 * BAR).tension).toBeGreaterThan(0.4);
    const lp = run([fader(0, 0, 127), filter(1, 0, 0)], 1 + 8 * BAR);
    expect(at(lp, 1 + 8 * BAR).tension).toBe(0);
    expect(at(lp, 1 + 8 * BAR).coloured).toBe(true);
  });

  it('starts no blend when the first deck opens from silence, the other untouched (review, 2026-11-19)', () => {
    // Set start: deck 1 opened from 0 brings the sound; deck 2 was never touched and is silent.
    // Its sound passes the idle line while the fader is still under upAt (3/127 here).
    const rise: Step[] = [fader(1, 0, 0), fader(1.1, 0, 3), ...Array.from({ length: 8 }, (_, i) => fader(1.25 + i * 0.25, 0, Math.round(((i + 1) * 127) / 8)))];
    const out = run(rise, 60, { sounding: (t) => t >= 1.1 });
    expect(events(out)).toEqual([]);
    expect(at(out, 30).coloured).toBe(false);
  });

  it('builds nothing on a bass cut on the untouched incoming deck, and drops nothing when its fader comes up (review)', () => {
    const steps: Step[] = [low(1, 1, 0), fader(1 + 16 * BAR, 1, 0), fader(1 + 16 * BAR + 0.5, 1, 64)];
    const out = run(steps, 2 + 16 * BAR);
    expect(Math.max(...out.map((r) => r.tension))).toBe(0);
    expect(out.every((r) => r.drop === null)).toBe(true);
  });

  it('builds and drops nothing in silence (review)', () => {
    const out = run([fader(0, 0, 127), low(1, 0, 0), low(1 + 8 * BAR, 0, 64)], 2 + 8 * BAR, { sounding: false });
    expect(Math.max(...out.map((r) => r.tension))).toBe(0);
    expect(out.every((r) => r.drop === null)).toBe(true);
  });
});
