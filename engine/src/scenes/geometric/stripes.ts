import { shaderScene } from '../shaderScene';

// Main and dark (a first placement): yellow, black and white stroke fields, after Max Cooper show visuals the user saw
// (2026-12-01), redrawn from screen recordings. Four forms, each a row of parallel strokes whose width or length rides
// a moving wave: lens moiré, a diagonal sweep, a bar wave breaking into dots at its tips, and a yellow field of black
// spikes. The wave flows on at the tempo (it moved a notch each beat until 2026-12-02 — the user: "not flowing
// smoothly but moving in beats one by one"), the kick thickens the strokes, a build tightens and quickens the wave;
// every 16 bars a wipe sweeps the next form across over the last bar. Never a whole-screen flip in one frame: the
// flash limiter still guards it, but the scene does not lean on it.
export default shaderScene(
  { id: 'geometric-stripes' },
  `
const vec3 YELLOW = vec3(0.97, 0.71, 0.0);
const vec3 WHITE = vec3(0.95, 0.94, 0.9);
const float PI = 3.14159265;

// Coverage of strokes N to the unit along u, each as wide as w (0..1 of its slot), edges smoothed over one pixel.
float strokes(float u, float N, float w) {
  float d = abs(fract(u * N) - 0.5) / N, hw = 0.5 * w / N, aa = 1.0 / u_res.y;
  return smoothstep(hw + aa, hw - aa, d) * smoothstep(0.0, aa, hw); // a stroke of no width leaves no hairline
}

// One form at p (height 1, centred), the wave at phase ph; returns colour.
vec3 form(int f, vec2 p, float ph, float thick, float tight) {
  if (f == 0) {                                           // lens moiré: stroke width the product of two waves
    float w = abs(sin(PI * p.y * 3.0 * tight + ph)) * abs(cos(PI * p.x * 2.0 * tight - 0.5 * ph));
    return YELLOW * strokes(p.x, 36.0, min(1.0, pow(w, 0.7) * thick));
  }
  if (f == 1) {                                           // diagonal sweep: thick bands swelling in a travelling wave
    float u = (p.x + p.y) * 0.7071, v = (p.x - p.y) * 0.7071;
    float w = 0.5 + 0.45 * sin(v * 5.0 * tight + ph) * sin(u * 1.3 + 0.3 * ph);
    return YELLOW * strokes(u, 22.0, clamp(w * thick, 0.0, 1.0));
  }
  if (f == 2) {                                           // bar wave: white columns rising and falling, dotted tips
    float N = 34.0, c = floor((p.x + 2.0) * N);
    float x = (c + 0.5) / N - 2.0;
    float top = -0.45 + 0.8 * (0.55 + 0.45 * sin(x * 4.0 * tight - ph)) * (0.6 + 0.4 * cos(x * 1.7 + 0.4 * ph));
    float col = strokes(p.x, N, 0.6 * thick);
    float solid = step(-0.47, p.y) * step(p.y, top);
    float rows = 68.0, r = (p.y - top) * rows;           // above the top: dots in rows, smaller as they rise
    float dotR = 0.45 * (1.0 - r / 10.0);
    vec2 q = vec2(fract((p.x + 2.0) * N) - 0.5, fract(r) - 0.5);
    float dots = r > 0.0 && r < 10.0 ? smoothstep(dotR + 0.1, dotR - 0.1, length(q)) : 0.0;
    return WHITE * max(col * solid, dots);
  }
  // spike field: yellow, black spikes down from the top and up from the bottom, their lengths riding the wave
  float N = 16.0, c = floor((p.x + 2.0) * N), fx = fract((p.x + 2.0) * N) - 0.5;
  float x = (c + 0.5) / N - 2.0;
  float L1 = 0.5 * (0.5 + 0.5 * sin(x * 3.0 * tight + ph)), L2 = 0.5 * (0.5 + 0.5 * sin(x * 3.0 * tight + ph + PI));
  float s1 = clamp(1.0 - (0.5 - p.y) / max(L1, 1e-3), 0.0, 1.0), s2 = clamp(1.0 - (p.y + 0.5) / max(L2, 1e-3), 0.0, 1.0);
  float hw = 0.42 * thick * max(s1, s2), aa = N / u_res.y;
  float spike = smoothstep(hw + aa, hw - aa, abs(fx)) * smoothstep(0.0, aa, hw);
  return mix(YELLOW, vec3(0.0), spike);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  float ph = u_beat * 0.35 * (1.0 + 1.5 * u_tension) + 0.08 * u_time;  // a slow drift too: before a tempo locks, the beat count stands still
  float thick = 1.0 + 0.3 * exp(-6.0 * u_kick);
  float tight = 1.0 + 0.6 * u_tension;
  float bars = u_beat / 4.0, step16 = floor(bars / 16.0), local = fract(bars / 16.0);
  int start = int(seeded(1.0) * 4.0);
  int a = int(mod(float(start) + step16, 4.0)), b = int(mod(float(start) + step16 + 1.0, 4.0));
  float m = smoothstep(15.0 / 16.0, 1.0, local);         // the wipe, over the last bar
  float edge = 0.5 + 0.5 * (p.x / (u_res.x / u_res.y) * 0.8 + p.y * 0.4);  // a slanted front, left to right
  vec3 col = edge < m * 1.3 - 0.15 ? form(b, p, ph, thick, tight) : form(a, p, ph, thick, tight);
  outColor = vec4(col, 1.0);
}
`,
);
