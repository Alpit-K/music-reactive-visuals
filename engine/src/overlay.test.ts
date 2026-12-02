import { describe, expect, it } from 'vitest';
import { Hands } from './analysis/hands';
import { handsLine } from './overlay';

describe('handsLine', () => {
  it('shows each deck, dashes for controls that have not moved, the blend, tension and colouring', () => {
    const hands = new Hands();
    hands.push({ t: 0, data: [0xb0, 19, 127] });
    hands.push({ t: 0, data: [0xb0, 15, 0] });
    hands.push({ t: 0, data: [0xb1, 19, 0] });
    expect(handsLine(hands.update(0, 128, true))).toBe('hands  1: fader 1.00 low 0.00 filt —   2: fader 0.00 low — filt —   blend —  tension 0.00  coloured');
  });

  it('shows a blend as from → to and its share', () => {
    const hands = new Hands();
    hands.push({ t: 0, data: [0xb0, 19, 127] });
    hands.push({ t: 0, data: [0xb1, 19, 0] });
    hands.update(0, 128, true);
    hands.push({ t: 0.1, data: [0xb1, 19, 127] });
    hands.update(0.1, 128, true);
    hands.update(2.1, 128, true); // the fader up a bar (1.875 s at 128): the blend starts
    expect(handsLine(hands.update(2.2, 128, true))).toMatch(/blend 1→2 0\.\d\d/);
  });
});
