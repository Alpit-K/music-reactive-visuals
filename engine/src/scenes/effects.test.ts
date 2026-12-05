import { describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { STRETCH_TURNS, stretch } from './effects';

describe('stretch', () => {
  const { everyBars, onBars, turns } = CONFIG.groove.stretch;
  it('gives each effect, the echo among them, onBars of every everyBars, one at a time (set 2026-12-04)', () => {
    const at = (bar: number, turn: number) => stretch(bar * 4, turn);
    expect(at(onBars / 2, STRETCH_TURNS.tilt)).toBe(1);
    expect(at((STRETCH_TURNS.echo * everyBars) / turns + onBars / 2, STRETCH_TURNS.echo)).toBe(1);
    let echoOn = 0;
    for (let beat = 0; beat < everyBars * 4 * 3; beat += 0.25) {
      const on = Object.values(STRETCH_TURNS).filter((t) => stretch(beat, t) > 0);
      expect(on.length).toBeLessThanOrEqual(1);
      if (stretch(beat, STRETCH_TURNS.echo) > 0) echoOn++;
    }
    expect(echoOn / (everyBars * 4 * 3 * 4)).toBeLessThan(0.3);
  });
});
