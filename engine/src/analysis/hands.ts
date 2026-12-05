import type { MidiMessage } from '../audio/midi';
import { CONFIG } from '../config';

/** One deck's controls, each null until it has moved: the FLX4 sends a position only when it changes. */
export interface Deck { fader: number | null; low: number | null; mid: number | null; high: number | null; filter: number | null } // 0..1; EQ centre 0.5; filter -1..1, + = high-pass
export type BlendEvent = 'blend-start' | 'blend-taken' | 'blend-abandoned';
export interface HandsReading {
  decks: [Deck, Deck];
  blend: { from: 0 | 1; share: number } | null; // share of dots in the incoming deck's form, eased
  event: BlendEvent | null;                     // on the frame it happens
  tension: number;                              // 0..1, a build by hand
  drop: number | null;                          // burst share on the frame of a hand drop
  coloured: boolean;                            // filter off centre or low cut on an up deck, or two decks up
  rising: boolean;                              // a fader rose within holdBars: a blend may be about to start
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** How much of the full burst a drop gets, by how many bars came before it: a pulse for a bar or less, the small
 *  burst at burstGapBars (4, a fill), all of it from dropFullBars (16, a long build). One curve for the kick's drops
 *  and the hands'. */
export function burstShare(outBars: number): number {
  const { pulse } = CONFIG.hands;
  const { small } = CONFIG.burst;
  const { burstGapBars: gap, dropFullBars: full } = CONFIG.motion;
  if (outBars >= full) return 1;
  if (outBars >= gap) return small + ((1 - small) * (outBars - gap)) / (full - gap);
  if (outBars <= 1) return pulse;
  return pulse + ((small - pulse) * (outBars - 1)) / (gap - 1);
}

type Pair = { msb: number; value: number | null };
const pair = (): Pair => ({ msb: 0, value: null });

/**
 * What the user's hands do on the FLX4, as evidence about the music (design §5 *Hands*): which decks are up, a blend
 * and its share, a build made by cutting the bass or high-passing, and its drop. Fed the session's MIDI messages and
 * one update per frame, so it replays exactly from `midi.jsonl`. Pure: no clock of its own.
 */
export class Hands {
  private fader = [pair(), pair()];
  private low = [pair(), pair()];
  private mid = [pair(), pair()];
  private high = [pair(), pair()];
  private filter = [pair(), pair()];
  private wasDown = [false, false]; // the fader was known to be down last frame
  private risenAt: (number | null)[] = [null, null]; // when each fader rose from down, while it stays up
  private bottomAt = [-Infinity, -Infinity]; // the last time each fader was known to be at the bottom
  private soundSince: number | null = null;  // when the sound last came up from idle
  // During a blend: since when the new fader is down, the old deck nearly silent, the bass swapped and the new deck
  // first heard; handing once one of those held long enough. `reach`: the furthest the new form has got — it only grows
  // (user, 2026-11-19: the new track is the one that stays).
  private blend: { from: 0 | 1; share: number; reach: number; downSince: number | null; goneSince: number | null; swapSince: number | null; heardAt: number | null; handing: boolean } | null = null;
  private pending: BlendEvent | null = null; // a blend ended by reset(), reported on the next update
  // The deck the last blend left on the wall: its own fader dipped and raised is no blend — unless it stayed down
  // wallOutBars, a track pulled out (2026-12-04, 69:15: down 37 s, then the next track came in on that deck).
  private onWall: 0 | 1 | null = null;
  private onWallDownSince: number | null = null;
  private cut: { deck: number; start: number; deepest: number; deepAt: number } | null = null;
  private lastT: number | null = null;

  push(m: MidiMessage): void {
    const [status, n, v] = m.data;
    if ((status & 0xf0) !== 0xb0) return;
    const ch = status & 0x0f;
    const M = CONFIG.hands.map;
    // 14-bit controls: CC n is the coarse half, n + 32 the fine half, which follows it.
    const set = (p: Pair, lsb: boolean) => {
      if (lsb) p.value = (p.msb * 128 + v) / 16383;
      else {
        p.msb = v;
        p.value = v / 127;
      }
    };
    for (const lsb of [false, true]) {
      const k = lsb ? 32 : 0;
      if (ch <= 1 && M.fader.ch[ch] === ch && n === M.fader.cc + k) set(this.fader[ch], lsb);
      if (ch <= 1 && M.low.ch[ch] === ch && n === M.low.cc + k) set(this.low[ch], lsb);
      if (ch <= 1 && M.mid.ch[ch] === ch && n === M.mid.cc + k) set(this.mid[ch], lsb);
      if (ch <= 1 && M.high.ch[ch] === ch && n === M.high.cc + k) set(this.high[ch], lsb);
      if (ch === M.filter.ch) M.filter.cc.forEach((c, deck) => n === c + k && set(this.filter[deck], lsb));
    }
  }

  /** The FLX4 is gone: every control unknown again, and a blend under way ends with whichever form has most of the dots. */
  reset(): void {
    if (this.blend) this.pending = this.blend.share >= 0.5 ? 'blend-taken' : 'blend-abandoned';
    this.fader = [pair(), pair()];
    this.low = [pair(), pair()];
    this.mid = [pair(), pair()];
    this.high = [pair(), pair()];
    this.filter = [pair(), pair()];
    this.wasDown = [false, false];
    this.risenAt = [null, null];
    this.bottomAt = [-Infinity, -Infinity];
    this.blend = null;
    this.onWall = null;
    this.cut = null;
  }

  /** `sounding`: the sound is above idle — an untouched fader then counts as up for starting a blend. */
  update(t: number, bpm: number | null, sounding: boolean): HandsReading {
    const H = CONFIG.hands;
    const dt = this.lastT === null ? 0 : t - this.lastT;
    this.lastT = t;
    const beat = 60 / (bpm ?? CONFIG.motion.fallbackBpm);
    const bar = 4 * beat;
    const decks = [0, 1].map((d) => ({
      fader: this.fader[d].value,
      low: this.low[d].value,
      mid: this.mid[d].value,
      high: this.high[d].value,
      filter: this.filter[d].value === null ? null : (this.filter[d].value! - 0.5) * 2,
    })) as [Deck, Deck];
    const up = decks.map((k) => k.fader !== null && k.fader > H.upAt);
    const known = decks.map((k) => k.fader !== null);
    if (!sounding) this.soundSince = null;
    else this.soundSince ??= t;

    let event: BlendEvent | null = this.pending;
    this.pending = null;

    // A blend: a fader known to be down rises and stays up holdBars while the other deck is up — or untouched, with
    // sound already playing a bar before this fader left the bottom. Otherwise the set's first deck, opened from silence,
    // would blend with the untouched other one: its own sound passes the idle line while its fader is still under upAt
    // (review, 2026-11-19). Held a bar, so a tease or a chop starts nothing.
    decks.forEach((_, d) => (this.risenAt[d] = !up[d] ? null : this.wasDown[d] ? t : this.risenAt[d]));
    const hold = H.holdBars * bar;
    if (this.onWall !== null) {
      this.onWallDownSince = up[this.onWall] ? null : (this.onWallDownSince ?? t);
      if (t - (this.onWallDownSince ?? t) >= H.wallOutBars * bar) this.onWall = null;
    }
    if (!this.blend) {
      for (const d of [0, 1] as const) {
        if (d === this.onWall) continue; // replay of 2026-12-04, 77:13: the new deck's fader dipped after its handover
        const o = (1 - d) as 0 | 1;
        const otherPlaying = up[o] || (!known[o] && this.soundSince !== null && this.soundSince <= this.bottomAt[d] - bar);
        // A rise counts only while the other deck plays throughout: a deck opened alone stays unarmed (2026-11-19
        // replay: deck 1 opened at 0:27 read as blending in over deck 2 when deck 2 rose three minutes later).
        if (!otherPlaying) this.risenAt[d] = null;
        if (this.risenAt[d] !== null && t - this.risenAt[d]! >= hold) {
          this.blend = { from: o, share: 0, reach: 0, downSince: null, goneSince: null, swapSince: null, heardAt: null, handing: false };
          this.risenAt = [null, null]; // a blend handed over with the old fader still up must not start another
          event = 'blend-start';
          break;
        }
      }
    } else {
      const b = this.blend;
      const to = 1 - b.from;
      // The sound left on a deck; the old one counts as up while its fader is untouched.
      const left = (d: number) => {
        const k = decks[d];
        const fader = d === b.from && !known[d] ? 1 : up[d] ? k.fader! : 0;
        const g = (x: number | null) => (x === null ? 1 : Math.min(1, x / 0.5));
        const W = H.eqWeights;
        return fader * (W.low * g(k.low) + W.mid * g(k.mid) + W.high * g(k.high)) * (1 - Math.abs(k.filter ?? 0));
      };
      const [lf, lt] = [left(b.from), left(to)];
      b.downSince = up[to] ? null : (b.downSince ?? t);
      b.goneSince = lf < H.goneAt ? (b.goneSince ?? t) : null;
      // The bass swap: the new deck's bass in, the old one's out (the user's handover, set 2026-12-04).
      const lowOf = (d: number) => decks[d].low ?? 0.5;
      b.swapSince = up[to] && lowOf(to) >= H.bassIn && lowOf(b.from) <= H.bassOut ? (b.swapSince ?? t) : null;
      if (lt > 0) b.heardAt ??= t;
      const out = b.downSince !== null && t - b.downSince >= hold;
      // The handover: the old deck nearly silent or the bass swapped, each for holdBars — or maxBlendBars after the new
      // deck was first heard, whatever the knobs say (set 2026-12-04: blends held two forms for a median 65 s).
      const held = (since: number | null, s: number) => since !== null && t - since >= s;
      if (!out && (held(b.goneSince, hold) || held(b.swapSince, hold) || held(b.heardAt, H.maxBlendBars * bar))) b.handing = true;
      // Before the handover the new form grows with its share of the sound: a minority at an even blend, the rest as the
      // old deck is taken out. It never shrinks back — only the new fader down for holdBars abandons the blend.
      if (lf + lt > 0) {
        const rel = lt / (lf + lt);
        const shape = rel <= 0.5 ? H.minority * 2 * rel : H.minority + ((1 - H.minority) * (rel - 0.5)) / 0.5;
        b.reach = Math.max(b.reach, shape);
      }
      const target = out ? 0 : b.handing ? 1 : b.reach;
      b.share += (target - b.share) * (1 - Math.exp(-dt / (H.blendEaseBeats * beat)));
      if (target === 1 && this.blend.share > 1 - H.settle) {
        this.blend = null;
        // A fader dipped and raised mid-blend is no new blend: with the old deck still up, the cap's handover started a
        // second one at once (replay of 2026-12-04, 89:40).
        this.risenAt = [null, null];
        this.onWall = to as 0 | 1;
        event = 'blend-taken';
      } else if (out && this.blend.share < H.settle) {
        this.onWall = b.from;
        // Only the new fader down abandons: a fader raised with its EQs killed has no sound yet, so a share of 0 that
        // read as abandoned ended five blends on their first frame (set 2026-12-04).
        this.blend = null;
        event = 'blend-abandoned';
      }
    }
    this.wasDown = decks.map((k) => k.fader !== null && k.fader <= H.upAt);
    decks.forEach((k, d) => k.fader !== null && k.fader <= H.bottom && (this.bottomAt[d] = t));

    // A cut, on the only deck up, with sound: a swap while two are up, or during a blend, builds nothing. A deck counts
    // only if its fader is known up, or untouched while the other is known down — with both untouched there is no
    // telling the playing deck from one being readied in the headphones (review, 2026-11-19: a bass cut on the
    // incoming deck built a full build and burst).
    // A fader risen within holdBars may be a blend starting: it builds nothing either.
    const rising = this.risenAt.some((r) => r !== null && t - r < hold);
    const swap = this.blend !== null || (up[0] && up[1]) || rising;
    const playing = (d: number) => sounding && !swap && (up[d] || (!known[d] && known[1 - d] && !up[1 - d]));
    const depthOf = (d: number) => {
      const k = decks[d];
      const active = (k.low !== null && k.low < H.cutAt) || (k.filter !== null && k.filter > H.hpfAt);
      return active ? Math.max(clamp((0.5 - (k.low ?? 0.5)) / 0.5), clamp(k.filter ?? 0)) : 0;
    };
    // A cut whose deck stops counting (a blend or a swap begins, silence) is let go without a drop: only the knob
    // coming back is the drop.
    if (this.cut && !playing(this.cut.deck)) this.cut = null;
    const deck = this.cut?.deck ?? [0, 1].find((d) => playing(d) && depthOf(d) > 0);
    const depth = deck === undefined ? 0 : depthOf(deck);
    let tension = 0;
    let drop: number | null = null;
    if (deck !== undefined && depth > 0) {
      this.cut ??= { deck, start: t, deepest: 0, deepAt: t };
      this.cut.deepest = Math.max(this.cut.deepest, depth);
      if (depth >= H.snapFrom * this.cut.deepest) this.cut.deepAt = t;
      tension = depth * Math.min(1, (t - this.cut.start) / (H.tensionBars * bar));
    } else if (this.cut) {
      // The return: straight back is the drop, sized by the cut; a slow one only lets the tension go.
      if (t - this.cut.deepAt <= H.snapBeats * beat) drop = burstShare((t - this.cut.start) / bar);
      this.cut = null;
    }

    const coloured = swap || decks.some((k, d) => up[d] && ((k.filter !== null && Math.abs(k.filter) > H.colourAt) || (k.low !== null && k.low < H.cutAt)));
    return { decks, blend: this.blend && { from: this.blend.from, share: this.blend.share }, event, tension, drop, coloured, rising };
  }
}
