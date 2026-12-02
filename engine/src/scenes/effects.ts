// The effects laid over the swarms' forms (2026-12-02): each can be switched off on the curation page (keys 2–0), so
// the user can judge a form with and without it and pick which to keep. The wall never touches these — every one stays
// on there. The shader reads them as u_fx[i], i the effect's place in this list.
export const EFFECTS = [
  { key: '2', id: 'tilt', name: 'tilt' },             // rocks either way over each bar
  { key: '3', id: 'dip', name: 'beat dip' },          // a small drop on each beat
  { key: '4', id: 'ripple', name: 'kick ripple' },    // a wave out from the centre on each kick
  { key: '5', id: 'swell', name: 'bass swell' },      // breathes with the smoothed bass
  { key: '6', id: 'copies', name: 'copies & backdrop' }, // the arrangement's copies (orbit, troupe, mirror) and the dim backdrop
  { key: '7', id: 'build', name: 'build' },           // a build-up tightens, brightens and spins the form faster
  { key: '8', id: 'burst', name: 'drop burst' },      // the drop throws the form out with a flash
  { key: '9', id: 'apart', name: 'coming apart' },    // off: every breakdown holds the form whole (no dust, no point)
  { key: '0', id: 'dropVariety', name: 'drop variety' }, // off: every drop brings back the same form (no copies, no larger)
] as const;
export type EffectId = (typeof EFFECTS)[number]['id'];

export const effectOn = Object.fromEntries(EFFECTS.map((e) => [e.id, true])) as Record<EffectId, boolean>;

/** The GLSL index of an effect in u_fx. */
export const fx = (id: EffectId) => EFFECTS.findIndex((e) => e.id === id);
