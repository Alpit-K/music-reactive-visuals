import { FULLSCREEN_VERT, program } from '../../render/gl';
import { PALETTES, type PaletteName } from '../palettes';
import { PRELUDE, setUniforms, shaderSeed, uniformLocations } from '../shaderScene';
import type { Features, RenderSize, Scene } from '../types';

// Interlude: Turing patterns grown for real (2026-12-01), after Max Cooper show visuals the user saw, redrawn from
// screen recordings. Two chemicals spread and react (Gray–Scott) on a grid the scene keeps from frame to frame; where
// the second one gathers it is drawn as solid colour on black. Per showing, one of two looks: wobbly rings that break
// into fingers and grow into a maze over the screen while a hole opens in the middle, or a few blobs that divide and
// multiply, each coloured apart from its neighbours. Not a swarm: it crossfades in and out.
//
// Deterministic: the grid steps a fixed number of times per second of session time, and the music never
// touches it — the bass and the kick change only how it is drawn — so a seed always grows the same pattern.

const GRID = [480, 270] as const;  // a sixteenth of 1080p: stripes come out ~20 px wide on the wall, as in the film
const STEPS_PER_S = 160;           // the pattern's pace: most of the screen grown over by the cycle's end
const MAX_STEPS = 20;              // per frame: after a stall it catches up over several frames, not in one
const CYCLE_S = 90;                // grown over the screen by then: fade, and start afresh
const FADE_S = 4;
// Feed and kill rates: coral growth (Karl Sims's map), which invades empty ground in fingers, and spots that split as
// they grow — found by a sweep on the CPU with this grid's step (2026-12-01): the textbook mitosis rates (0.0367,
// 0.0649) are for another scaling and die out here within 250 steps.
const MODES = [{ F: 0.0545, k: 0.062 }, { F: 0.03, k: 0.06 }] as const;
const PALS: readonly PaletteName[] = ['aurora', 'pearl', 'electric', 'lagoon', 'nebula'];

const SIM = `#version 300 es
precision highp float;
uniform sampler2D u_state;
uniform vec2 u_grid;
uniform float u_F, u_k, u_hole, u_init, u_mode, u_seed;
out vec4 o;
float h(float k) { return fract(sin(u_seed * 0.731 + k * 12.9898) * 43758.5453); }
vec2 at(ivec2 c) { return texelFetch(u_state, clamp(c, ivec2(0), ivec2(u_grid) - 1), 0).rg; }
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * u_grid) / u_grid.y;  // centred, the screen's height 1
  float r = length(p);
  if (u_init > 0.5) {                                     // the start: U everywhere, V in the seed shapes
    float v = 0.0;
    if (u_mode < 0.5) {
      float a = atan(p.y, p.x);
      float rr = r + 0.012 * sin(3.0 * a + 6.28 * h(1.0)) + 0.008 * sin(5.0 * a + 6.28 * h(2.0)) + 0.006 * sin(7.0 * a + 6.28 * h(3.0));
      v = rr > 0.05 && rr < 0.22 && fract(rr / 0.045) < 0.55 ? 1.0 : 0.0; // four wobbly rings: thinner ones die out with some wobbles
    } else {
      for (int i = 0; i < 7; i++) {
        vec2 c = (vec2(h(10.0 + float(i)), h(20.0 + float(i))) - 0.5) * vec2(1.4, 0.8);
        if (length(p - c) < 0.025) v = 1.0;
      }
    }
    o = vec4(1.0 - 0.5 * v, 0.25 * v, 0.0, 1.0);
    return;
  }
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 s = at(c);
  vec2 lap = -s + 0.2 * (at(c + ivec2(1, 0)) + at(c - ivec2(1, 0)) + at(c + ivec2(0, 1)) + at(c - ivec2(0, 1)))
           + 0.05 * (at(c + ivec2(1, 1)) + at(c - ivec2(1, 1)) + at(c + ivec2(1, -1)) + at(c - ivec2(1, -1)));
  float k = u_k + 0.03 * (1.0 - smoothstep(u_hole - 0.03, u_hole, r));  // inside the hole the pattern starves
  float uvv = s.x * s.y * s.y;
  o = vec4(clamp(s + vec2(lap.x - uvv + u_F * (1.0 - s.x), 0.5 * lap.y + uvv - (k + u_F) * s.y), 0.0, 1.0), 0.0, 1.0);
}`;

const DRAW = `${PRELUDE}uniform float u_gain;
uniform sampler2D u_state;
uniform vec2 u_grid;
uniform float u_mode, u_fade;
uniform vec3 u_pal[4];
float v(ivec2 c) { return texelFetch(u_state, clamp(c, ivec2(0), ivec2(u_grid) - 1), 0).g; }
void main() {
  vec2 g = gl_FragCoord.xy / u_res * u_grid - 0.5, f = fract(g);  // bilinear by hand: float textures need not filter
  ivec2 c = ivec2(floor(g));
  float val = mix(mix(v(c), v(c + ivec2(1, 0)), f.x), mix(v(c + ivec2(0, 1)), v(c + ivec2(1, 1)), f.x), f.y);
  float th = 0.2 - 0.04 * u_swell, w = fwidth(val);       // the bass fattens the shapes
  float fill = smoothstep(th - w, th + w, val);
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res) / u_res.y;
  float band = u_mode < 0.5 ? length(p) * 7.0 + 0.8 * noise(p * 9.0, u_seed)  // rings: colour in bands out from the middle
                            : noise(p * 14.0, u_seed) * 4.0;                    // creatures: patch by patch
  vec3 col = u_pal[int(mod(floor(band), 4.0))];
  col *= 1.0 + 0.35 * exp(-6.0 * u_kick) * smoothstep(0.0, 0.5, w * 40.0); // the kick lifts the edges
  outColor = vec4(col * fill * u_fade * u_gain, 1.0);
}`;

function floatTarget(gl: WebGL2RenderingContext) {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, GRID[0], GRID[1], 0, gl.RGBA, gl.FLOAT, null);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('turing: float target incomplete');
  return { tex, fb };
}

let gl: WebGL2RenderingContext | null = null;
let sim: WebGLProgram | null = null;
let draw: WebGLProgram | null = null;
let vao: WebGLVertexArrayObject | null = null;
let state: { tex: WebGLTexture; fb: WebGLFramebuffer }[] = [];
let simLoc: Record<string, WebGLUniformLocation | null> = {};
let drawLoc: Record<string, WebGLUniformLocation | null> = {};
let seed = 0;
let start: number | null = null;
let cycle = -1;
let done = 0;
let mode = 0;
let pal: number[] = [];

const pick = (k: number) => { const x = Math.sin(seed * 0.731 + k * 12.9898) * 43758.5453; return x - Math.floor(x); };

const scene: Scene = {
  id: 'organic-turing',
  source: 'original',
  licence: 'project',
  enabled: true,
  init(g, s) {
    gl = g;
    if (!g.getExtension('EXT_color_buffer_float')) throw new Error('turing: no float render targets');
    sim = program(g, FULLSCREEN_VERT, SIM);
    draw = program(g, FULLSCREEN_VERT, DRAW);
    vao = g.createVertexArray();
    state = [floatTarget(g), floatTarget(g)];
    simLoc = Object.fromEntries(['u_state', 'u_grid', 'u_F', 'u_k', 'u_hole', 'u_init', 'u_mode', 'u_seed'].map((u) => [u, g.getUniformLocation(sim!, u)]));
    drawLoc = { ...uniformLocations(g, draw), ...Object.fromEntries(['u_state', 'u_grid', 'u_mode', 'u_fade', 'u_pal'].map((u) => [u, g.getUniformLocation(draw!, u)])) };
    seed = shaderSeed(s);
    start = null;
    cycle = -1;
  },
  render(time: number, f: Features, size: RenderSize) {
    if (!gl || !sim || !draw) return;
    start ??= time;
    const local = time - start, now = Math.floor(local / CYCLE_S), t = local - now * CYCLE_S;
    if (now !== cycle) {                                   // a fresh start: palette from the seed and the cycle
      cycle = now;
      done = 0;
      mode = (Math.floor(pick(1) * 2) + cycle) % 2;    // the two looks take turns, the first by the seed
      pal = PALETTES[PALS[Math.floor(pick(cycle * 3 + 2) * PALS.length)]].flat();
    }
    const outFb = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const vp = gl.getParameter(gl.VIEWPORT) as Int32Array;
    gl.bindVertexArray(vao);
    gl.useProgram(sim);
    gl.viewport(0, 0, GRID[0], GRID[1]);
    gl.uniform2f(simLoc.u_grid, GRID[0], GRID[1]);
    gl.uniform1f(simLoc.u_F, MODES[mode].F);
    gl.uniform1f(simLoc.u_k, MODES[mode].k);
    gl.uniform1f(simLoc.u_hole, mode === 0 ? 0.35 * Math.max(0, (t - 20) / 70) : 0);
    gl.uniform1f(simLoc.u_mode, mode);
    gl.uniform1f(simLoc.u_seed, seed + cycle * 17);
    gl.uniform1i(simLoc.u_state, 0);
    gl.activeTexture(gl.TEXTURE0);
    const steps = Math.min(Math.floor(t * STEPS_PER_S) + 1 - done, MAX_STEPS);
    for (let i = 0; i < steps; i++, done++) {
      gl.uniform1f(simLoc.u_init, done === 0 ? 1 : 0);
      gl.bindTexture(gl.TEXTURE_2D, state[0].tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, state[1].fb);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      state.reverse();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, outFb);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    gl.useProgram(draw);
    setUniforms(gl, drawLoc, seed + cycle * 17, time, f, size, {});
    gl.uniform2f(drawLoc.u_grid, GRID[0], GRID[1]);
    gl.uniform1f(drawLoc.u_mode, mode);
    gl.uniform1f(drawLoc.u_fade, Math.min(1, t / 2) * Math.min(1, (CYCLE_S - t) / FADE_S));
    gl.uniform3fv(drawLoc.u_pal, pal);
    gl.uniform1i(drawLoc.u_state, 0);
    gl.bindTexture(gl.TEXTURE_2D, state[0].tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  },
  dispose() {
    if (!gl) return;
    if (sim) gl.deleteProgram(sim);
    if (draw) gl.deleteProgram(draw);
    if (vao) gl.deleteVertexArray(vao);
    for (const s of state) { gl.deleteTexture(s.tex); gl.deleteFramebuffer(s.fb); }
    state = [];
    sim = draw = vao = null;
  },
};

export default scene;
