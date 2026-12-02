import { particleScene } from '../particleScene';

// The interlude swarm: sparse, very slow, mostly black.
export default particleScene({ id: 'interlude-particles' }, {
  never: ['tilt', 'copies'], // interludes stay calm; its wave and field are landscapes (first marks, 2026-12-02)
  count: 14000, shapes: ['donut', 'galaxy', 'wave', 'saturn', 'field', 'stars', 'ribbon'],
  clock: 'seconds', hold: 45, morph: 0.4,
  spin: 0.5, stepTurn: false, kick: 0, breathe: 0.06, cloud: 0.2, swirl: 0.03, size: 5, bright: 1.8,
  palettes: ['deepsea', 'nebula', 'aurora', 'ultraviolet', 'lagoon'],
  hueSpeed: 0.5,
});
