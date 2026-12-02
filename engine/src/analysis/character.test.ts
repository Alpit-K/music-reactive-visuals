import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { CharacterModel } from './character';

const SUB_FOR = (db: number) => 10 ** (db / 20); // with bass = 1, sub/bass in dB = db

/** The set's opening (CONFIG.dark.openingS kick-playing seconds at `bpm`), before which there is no peak. Coloured by the
 *  hands, so none of it is evidence of peak and the peak tests' timings start from its end. Returns the seconds driven. */
function open(m: CharacterModel, bpm = 128): number {
  const n = CONFIG.dark.openingS;
  for (let f = 0; f < n * 60; f++) m.update(f / 60, f % 60 === 0, 1, 1, -20, bpm, true);
  return n;
}

/**
 * Drive the model, past the set's opening, with one value per second (60 frames each). `db[i]` is the sub-over-bass for
 * second i; `playing[i]` puts one kick at the start of that second. Returns the character per second.
 */
function perSecond(db: number[], playing: boolean[]): string[] {
  const m = new CharacterModel();
  const t0 = open(m);
  const out: string[] = [];
  // A second is classified when it closes, i.e. on the next second's first frame: drive one extra
  // second and read each frame's result one second late, so out[s] is the verdict on second s.
  for (let s = 0; s <= db.length; s++) {
    const i = Math.min(s, db.length - 1);
    let c = 'main';
    for (let f = 0; f < 60; f++) {
      c = m.update(t0 + s + f / 60, playing[i] && f === 0, SUB_FOR(db[i]), 1, -20, 128).character;
      if (f === 0 && s > 0) out.push(c);
    }
  }
  return out;
}

describe('CharacterModel — peak', () => {
  it('ignores a 30 s sweep, needs 60 s of evidence, and leaves as soon as the window mean drops', () => {
    const db = [...Array(10).fill(0), ...Array(30).fill(5), ...Array(10).fill(0), ...Array(100).fill(5), ...Array(30).fill(-10)];
    const out = perSecond(db, db.map(() => true));
    // The sweep lifts the 60 s mean above 3.16 dB for ~20 s only: too short for the 60 s hold.
    // The real section crosses at second 54 and holds 60 playing seconds: peak from 113.
    expect(out.slice(0, 113).every((c) => c === 'main')).toBe(true);
    expect(out[113]).toBe('peak');
    expect(out[150]).toBe('peak');
    expect(out.slice(160).every((c) => c === 'main')).toBe(true); // mean falls below ~8 s into the drop
  });

  it('counts only kick-playing seconds towards the entry hold', () => {
    const db = Array(100).fill(5);
    const playing = [...Array(30).fill(true), ...Array(40).fill(false), ...Array(30).fill(true)];
    const out = perSecond(db, playing);
    expect(out.slice(0, 99).every((c) => c === 'main')).toBe(true);
    expect(out[99]).toBe('peak');
  });

  it('shows no peak in the set\'s opening (set 2026-11-19: peak 3 minutes into a 123 BPM opening)', () => {
    const m = new CharacterModel();
    let c = 'main';
    for (let f = 0; f < CONFIG.dark.openingS * 60; f++) {
      c = m.update(f / 60, f % 60 === 0, SUB_FOR(5), 1, -20, 128).character;
      expect(c).toBe('main');
    }
    // The opening known, the same evidence brings peak at once: it held well over entryS.
    for (let f = 0; f < 2 * 60; f++) c = m.update(CONFIG.dark.openingS + f / 60, f % 60 === 0, SUB_FOR(5), 1, -20, 128).character;
    expect(c).toBe('peak');
  });
});

describe('CharacterModel — breakdown, drop, idle', () => {
  function drive(seconds: number, kickEvery: (t: number) => boolean, rms: (t: number) => number = () => -20) {
    const m = new CharacterModel();
    const states: { t: number; breakdown: boolean; idle: boolean }[] = [];
    const beat = 60 / 128;
    let nextKick = 0;
    for (let i = 0; i < seconds * 60; i++) {
      const t = i / 60;
      let kick = false;
      if (t >= nextKick) {
        kick = kickEvery(t);
        nextKick += beat;
      }
      const r = m.update(t, kick, 1, 1, rms(t), 128);
      states.push({ t, breakdown: r.breakdown, idle: r.idle });
    }
    return states;
  }

  it('enters a breakdown after 8 bars without kicks and leaves on the first kick back', () => {
    const states = drive(50, (t) => t < 20 || t >= 40);
    // Last kick before the gap is at beat 42 (19.69 s); 8 bars at 128 BPM is 15 s → breakdown from 34.69 s.
    const at = (t: number) => states[Math.round(t * 60)];
    expect(at(34.4).breakdown).toBe(false);
    expect(at(35.0).breakdown).toBe(true);
    expect(at(40.4).breakdown).toBe(false); // first kick back on the beat grid: 40.31 s
  });

  it('ignores a kick gap shorter than 8 bars, such as a transition or a fill', () => {
    const states = drive(40, (t) => t < 20 || t >= 30);
    expect(states.some((s) => s.breakdown)).toBe(false);
  });

  it('is not a breakdown before the first kick of the session', () => {
    const states = drive(10, () => false);
    expect(states.some((s) => s.breakdown)).toBe(false);
  });

  it('goes idle after 3 s of near-silence and leaves as soon as audio returns', () => {
    const states = drive(12, () => false, (t) => (t >= 2 && t < 8 ? -100 : -20));
    const at = (t: number) => states[Math.round(t * 60)];
    expect(at(4.5).idle).toBe(false);
    expect(at(5.5).idle).toBe(true);
    expect(at(8.05).idle).toBe(false);
  });
});

/** One bpm per second (60 frames each), a kick at the start of each playing second; out[s] is the verdict on second s. */
function tempoPerSecond(bpm: (number | null)[], playing: boolean[] = bpm.map(() => true), subDb = 0): string[] {
  const m = new CharacterModel();
  const out: string[] = [];
  for (let s = 0; s <= bpm.length; s++) {
    const i = Math.min(s, bpm.length - 1);
    let c = 'main';
    for (let f = 0; f < 60; f++) {
      c = m.update(s + f / 60, playing[i] && f === 0, SUB_FOR(subDb), 1, -20, bpm[i]).character;
      if (f === 0 && s > 0) out.push(c);
    }
  }
  return out;
}
const fill = (n: number, v: number | null) => Array<number | null>(n).fill(v);

describe('CharacterModel — dark', () => {
  it('stays main at a driving tempo', () => {
    expect(tempoPerSecond(fill(300, 130)).every((c) => c === 'main')).toBe(true);
  });

  it('turns dark once 60 kick-playing seconds hold a median of 136 or more', () => {
    const out = tempoPerSecond(fill(300, 138));
    expect(out.slice(0, 59).every((c) => c === 'main')).toBe(true);
    expect(out.slice(59).every((c) => c === 'dark')).toBe(true);
  });

  it('returns to main once the 120 s median is 7 under the fastest it held while dark', () => {
    const out = tempoPerSecond([...fill(200, 138), ...fill(200, 131)]);
    expect(out[259]).toBe('dark'); // 60 of 120 seconds at 131: the median is still 138
    expect(out[260]).toBe('main'); // 61 of 120
    expect(tempoPerSecond([...fill(200, 138), ...fill(200, 141), ...fill(200, 135)]).slice(59).every((c) => c === 'dark')).toBe(true); // 6 under 141
    expect(tempoPerSecond([...fill(200, 138), ...fill(200, 141), ...fill(200, 134)]).at(-1)).toBe('main');
  });

  it('never enters between 130 and 136 in a set that opened there', () => {
    expect(tempoPerSecond(fill(900, 134)).every((c) => c === 'main')).toBe(true);
  });

  it('turns dark 7 BPM above the tempo of the first 10 minutes of the set', () => {
    const out = tempoPerSecond([...fill(600, 126), ...fill(300, 132), ...fill(300, 134)]);
    expect(out.slice(0, 959).every((c) => c === 'main')).toBe(true); // 132 is 6 above
    expect(out[959]).toBe('dark'); // 60 of the last 120 seconds at 134
  });

  it('turns dark again 7 above the slowest tempo since dark ended, never under 130', () => {
    const spell = [...fill(200, 140), ...fill(200, 132)]; // dark, then main from 132
    expect(tempoPerSecond([...spell, ...fill(200, 138)]).at(-1)).toBe('main'); // 6 above 132, though past 136
    expect(tempoPerSecond([...spell, ...fill(200, 139)]).at(-1)).toBe('dark');
    expect(tempoPerSecond([...spell, ...fill(200, 120), ...fill(200, 128)]).at(-1)).toBe('main'); // 8 above 120, under 130
    expect(tempoPerSecond([...spell, ...fill(200, 120), ...fill(200, 130)]).at(-1)).toBe('dark');
  });

  it('never starts dark under 130, however slow the set opened', () => {
    expect(tempoPerSecond([...fill(600, 118), ...fill(300, 128)]).every((c) => c === 'main')).toBe(true);
    expect(tempoPerSecond([...fill(600, 118), ...fill(300, 131)]).at(-1)).toBe('dark');
  });

  it('still turns dark at 136 in a set that opened fast', () => {
    const out = tempoPerSecond([...fill(700, 133), ...fill(200, 137)]);
    expect(out[758]).toBe('main');
    expect(out[759]).toBe('dark');
  });

  it('rides out a 30 s tempo misread', () => {
    expect(tempoPerSecond([...fill(200, 138), ...fill(30, 120), ...fill(100, 138)]).slice(59).every((c) => c === 'dark')).toBe(true);
  });

  it('counts only kick-playing seconds, and holds through a breakdown', () => {
    const late = tempoPerSecond(fill(300, 138), [...Array(100).fill(false), ...Array(200).fill(true)]);
    expect(late[158]).toBe('main');
    expect(late[159]).toBe('dark');
    const gap = tempoPerSecond(fill(260, 138), [...Array(100).fill(true), ...Array(60).fill(false), ...Array(100).fill(true)]);
    expect(gap.slice(59).every((c) => c === 'dark')).toBe(true);
  });

  it('holds dark while the kick plays but the clock has no tempo (rumble)', () => {
    expect(tempoPerSecond([...fill(100, 138), ...fill(100, null), ...fill(50, 138)]).slice(59).every((c) => c === 'dark')).toBe(true);
  });

  it('lets peak outrank dark', () => {
    const m = new CharacterModel();
    const t0 = open(m, 138);
    const out: string[] = [];
    for (let f = 0; f < 200 * 60; f++) {
      const c = m.update(t0 + f / 60, f % 60 === 0, SUB_FOR(5), 1, -20, 138).character;
      if (f % 60 === 59) out.push(c);
    }
    expect(out[30]).toBe('dark');
    expect(out.slice(60).every((c) => c === 'peak')).toBe(true);
  });
});

describe('CharacterModel — hands', () => {
  it('feeds no sub-dominance from seconds the hands colour', () => {
    const m = new CharacterModel();
    let r = m.update(0, false, 1, 1, -20, 128, true);
    for (let f = 1; f < 120 * 60; f++) r = m.update(f / 60, f % 60 === 0, SUB_FOR(5), 1, -20, 128, true);
    expect(r.subDominanceDb).toBeNull();
    expect(r.character).toBe('main');
  });
});
