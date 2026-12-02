import type { HandsReading } from './analysis/hands';
import type { EarsReading } from './audio/ears';
import type { Features } from './scenes/types';

const num = (x: number | null, signed = false) => (x === null ? '—' : `${signed && x >= 0 ? '+' : ''}${x.toFixed(2)}`);

/** The FLX4 as the engine reads it (design §5 *Hands*): each deck, a dash for a control not yet moved. */
export function handsLine(h: HandsReading): string {
  const deck = (d: number) => `${d + 1}: fader ${num(h.decks[d].fader)} low ${num(h.decks[d].low)} filt ${num(h.decks[d].filter, true)}`;
  const blend = h.blend ? `${h.blend.from + 1}→${2 - h.blend.from} ${h.blend.share.toFixed(2)}` : '—';
  return `hands  ${deck(0)}   ${deck(1)}   blend ${blend}  tension ${h.tension.toFixed(2)}${h.coloured ? '  coloured' : ''}`;
}

/** Tuning overlay text (design §5): off by default, toggled with d; not a performance control. */
export function overlayText(f: Features, scene: string | null, scale: number, damped: boolean, heard: EarsReading | null): string {
  const bar = (x: number) => '█'.repeat(Math.round(x * 20)).padEnd(20, '·');
  return [
    `sub   ${bar(f.sub)}   bass ${bar(f.bass)}`,
    `mids  ${bar(f.mids)}   highs ${bar(f.highs)}`,
    `kick  ${f.kick ? '●' : '○'}  bpm ${f.bpm?.toFixed(1) ?? '—'}  bar ${f.bar}  phase ${f.beatPhase.toFixed(2)}`,
    `sub-dominance ${f.subDominanceDb?.toFixed(2) ?? '—'} dB  tempo ${f.tempoBpm?.toFixed(1) ?? '—'}  character ${f.character}${f.breakdown ? '  BREAKDOWN' : ''}${f.surge ? '  SURGE' : ''}${f.idle ? '  IDLE' : ''}${f.interlude ? '  INTERLUDE' : ''}`,
    `rms ${f.rmsDb.toFixed(1)} dBFS  busyness ${f.busyness?.toFixed(2) ?? '—'}  scene ${scene ?? '—'}  scale ${scale}${damped ? '  FLASH-DAMPED' : ''}`,
    `second hearing (listening only)  bpm ${heard?.bpm?.toFixed(1) ?? '—'}  confidence ${heard?.confidence.toFixed(2) ?? '—'}  kick on ${heard ? Math.round(heard.kickPresence * 8) : '—'} of 8 beats`,
    f.hands ? handsLine(f.hands) : 'hands  no FLX4 heard',
  ].join('\n');
}
