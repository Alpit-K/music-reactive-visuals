import { particleScene } from '../particleScene';

// Interlude (the user's pick, 2026-12-01): gravity drawn in white dots and fine lines, after Max Cooper show visuals the user saw (2026-12-01), redrawn
// from frames — Kepler orbits falling onto a horizon, a dented grid sheet, a striped sphere. (Wireframe bowls cut.)
export default particleScene({ id: 'physics-gravity' }, {
  never: ['tilt', 'copies'], // orbits, a sheet, a sphere: one composed picture — copies would clutter it, a tilt tips its horizon (first marks, 2026-12-02)
  count: 120000, shapes: ['orbitfall', 'gravwell', 'stripesphere'], clock: 'bars', hold: 16, morph: 0.25,
  spin: 0.6, stepTurn: false, kick: 0.08, breathe: 0.05, cloud: 0, swirl: 0, size: 4, bright: 2,
  palettes: ['bone'], hueSpeed: 0.5,
});
