import { type Frame, halves, LAYERS, type Pictures } from "./frame.ts"
import { invert } from "./math.ts"

// How the race and the duel are lit with WebGL2. `rich-webgpu.ts` says the same in the other language: change both.

const HEAD = `#version 300 es
precision highp float; precision highp sampler2DShadow; precision highp sampler2DArray;
uniform mat4 camera, light, back; uniform vec3 eye, sun;
`
const VERTEX = `${HEAD}
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
layout(location=0) in vec3 pos; layout(location=1) in vec3 nrm; layout(location=2) in vec2 uv; layout(location=3) in vec2 tex;
layout(location=4) in vec3 p; layout(location=5) in vec3 s; layout(location=6) in vec4 q;
layout(location=7) in vec4 c; layout(location=8) in vec4 r; layout(location=9) in vec4 k;
layout(location=10) in vec4 col; layout(location=11) in vec4 par;
out vec3 world; out vec3 vn; out vec2 vuv; out vec2 auv; flat out vec4 vc; flat out vec4 vk; out vec3 lit;
out vec4 vcol; out vec4 vpar; flat out float layer;
void main() {
  world = p + turn(q, pos * s);
  gl_Position = camera * vec4(world, 1.0); gl_Position.z = 2.0 * gl_Position.z - gl_Position.w;
  vn = turn(q, nrm / s); vuv = uv; auv = r.xy + uv * r.zw; vc = c; vk = vec4(k.x * tex.x, k.yzw);
  vcol = col; vpar = par; layer = tex.y;
  vec4 l = light * vec4(world + normalize(vn) * 0.04, 1.0);
  lit = vec3(l.xy * 0.5 + 0.5, l.z - 0.0022);
}`
const SKY = `
const float PI = 3.14159265;
uniform sampler2D sky;
vec2 map(vec3 d) { return vec2(atan(d.x, -d.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI); }
vec3 heavens(vec3 d, float level) { return textureLod(sky, map(d), level).rgb; }
`
const fragment = (shadow: number) => `${HEAD}${SKY}
uniform sampler2D atlas; uniform sampler2DShadow shade; uniform sampler2DArray skin; uniform sampler2DArray bumps;
in vec3 world; in vec3 vn; in vec2 vuv; in vec2 auv; flat in vec4 vc; flat in vec4 vk; in vec3 lit;
in vec4 vcol; in vec4 vpar; flat in float layer; out vec4 o;
vec3 room(vec3 r, float rough) {
  float up = dot(r, sun);
  float wide = 0.05 + rough * 0.55;
  float lamp = smoothstep(0.80 - wide, 0.86 + wide * 0.25, up) * mix(2.6, 0.7, rough);
  float line = exp(-pow((up - 0.16) / (0.10 + rough * 0.4), 2.0)) * mix(0.55, 0.22, rough);
  float ground = (1.0 - smoothstep(-0.5, 0.0, up)) * 0.10;
  return heavens(r, 1.0 + rough * 7.0) * 1.5 + vec3(1.0, 0.97, 0.92) * lamp + vec3(0.62, 0.72, 1.0) * line + vec3(0.5, 0.35, 0.6) * ground;
}
vec3 curve(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 film(vec3 x) {
  float top = max(max(x.r, x.g), max(x.b, 1e-4));
  return mix(x / top * curve(vec3(top)).r, curve(x), 0.3);
}
void main() {
  vec2 ax = dFdx(auv), ay = dFdy(auv);
  vec2 suv = vk.x > 0.0 ? vuv * vec2(5.0, 3.2) : vuv;
  vec2 ux = dFdx(suv), uy = dFdy(suv);
  vec3 wx = dFdx(world), wy = dFdy(world);
  vec3 base = pow(vcol.rgb, vec3(2.2));
  base = mix(base, base * vc.rgb, vcol.a);
  bool plain = vpar.x > 0.995;
  float rough = plain ? clamp(0.62 - vk.y * 0.36, 0.07, 0.95) : vpar.x;
  float metal = clamp(vpar.y * 2.0 - 1.0, 0.0, 1.0);
  float soft_ = vpar.y < 0.5 ? vpar.y * 2.0 : 0.0;
  if (vk.y > 2.5) { metal = max(metal, vcol.a); rough = mix(rough, 0.16, vcol.a); }
  float glow = vpar.z * 1.7 + vk.z * max(vcol.a, 0.2);
  vec4 texel = textureGrad(atlas, auv, ax, ay);
  float ink = vk.x > 0.001 ? texel.a : 0.0;
  if (vk.x > 0.001) base = mix(base, texel.rgb, ink);
  float alpha = max(vc.a, ink);
  vec3 n = normalize(vn); if (!gl_FrontFacing) n = -n;
  if (layer > 0.5) {
    float l = floor(layer + 0.5) - 1.0;
    vec3 s = textureGrad(skin, vec3(suv, l), ux, uy).rgb;
    vec3 b = textureGrad(bumps, vec3(suv, l), ux, uy).rgb;
    base *= s * 2.0;
    rough = clamp(l == 2.0 ? b.z : rough + (b.z - 0.5) * 0.35, 0.05, 1.0);
    vec2 bump = (b.xy * 2.0 - 1.0) * vec2(1.0, -1.0);
    vec3 px = cross(wy, n), py = cross(n, wx);
    vec3 t = px * ux.x + py * uy.x, v = px * ux.y + py * uy.y;
    float size = inversesqrt(max(max(dot(t, t), dot(v, v)), 1e-20));
    n = normalize(n + (t * bump.x + v * bump.y) * size * (l == 2.0 ? 0.5 : 0.85));
  }
  float e = 1.2 / ${shadow}.0;
  float lamp = 0.25 * (texture(shade, lit + vec3(-e, -e, 0)) + texture(shade, lit + vec3(e, -e, 0))
    + texture(shade, lit + vec3(-e, e, 0)) + texture(shade, lit + vec3(e, e, 0)));
  float ao = vpar.w;
  vec3 see_ = normalize(eye - world);
  float nv = clamp(dot(n, see_), 0.02, 1.0), nl = dot(n, sun);
  vec3 h = normalize(see_ + sun);
  float nh = clamp(dot(n, h), 0.0, 1.0);
  vec3 f0 = mix(vec3(0.045), base, metal);
  float direct = mix(max(nl, 0.0) * lamp, clamp((nl + 0.55) / 1.55, 0.0, 1.0) * mix(lamp, 1.0, 0.45), soft_ * 0.75);
  float a = max(rough * rough, 0.004);
  float d = a * a / (PI * pow(nh * nh * (a * a - 1.0) + 1.0, 2.0));
  float vis = 0.25 / mix(nv * max(nl, 0.0) * 2.0 + 0.02, 1.0, rough * 0.5);
  vec3 fres = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(h, see_), 0.0, 1.0), 5.0);
  vec3 spark = min(d * vis, 9.0) * fres * max(nl, 0.0) * lamp;
  vec3 fill = mix(vec3(0.13, 0.11, 0.20), vec3(0.50, 0.51, 0.54), nl * 0.5 + 0.5) + heavens(n, 7.5) * 0.4;
  vec3 color = base * (1.0 - metal) * (vec3(2.15, 2.03, 1.88) * direct + fill * ao * 1.15);
  color += base * soft_ * pow(1.0 - nv, 2.0) * 0.5 * ao;
  vec3 r = reflect(-see_, n);
  vec3 see = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  vec3 around = room(r, rough);
  color += around * see * mix(ao, 1.0, 0.25) * mix(1.0, 1.25, metal);
  color += spark * 2.4;
  float behind = pow(1.0 - nv, 3.5) * clamp(0.35 - nl, 0.0, 1.0);
  color += (base * 0.6 + 0.12) * vec3(1.0, 0.42, 0.78) * behind * ao * 1.3;
  color += base * glow * 1.5;
  if (alpha < 1.0 && ink == 0.0) {
    float rim = pow(1.0 - nv, 2.2);
    alpha = min(1.0, alpha + rim * 0.5 + dot(around, vec3(0.33)) * 0.22);
    color += base * rim * 0.35;
  }
  float bright = clamp(glow * 0.62 + smoothstep(1.6, 4.5, dot(color, vec3(0.33))) * 0.35, 0.0, 1.0);
  o = vec4(pow(film(color * 0.7), vec3(1.0 / 2.2)), vc.a >= 1.0 ? bright : alpha);
}`
const FAR = `${HEAD}
out vec2 at;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; at = p; gl_Position = vec4(p, 1.0, 1.0); }`
const SPACE = `${HEAD}${SKY}
in vec2 at; out vec4 o;
void main() {
  vec4 p = back * vec4(at, 1.0, 1.0);
  vec3 c = heavens(normalize(p.xyz / p.w - eye), 0.0);
  o = vec4(pow(c * 0.95, vec3(1.0 / 2.2)), smoothstep(0.5, 1.4, dot(c, vec3(0.6))) * 0.5);
}`
const ALL = `#version 300 es
out vec2 uv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`
const POST = `#version 300 es
precision highp float;
uniform sampler2D one, two; in vec2 uv; out vec4 o;
vec4 four(vec2 uv, float by) {
  vec2 t = by / vec2(textureSize(one, 0));
  return 0.25 * (texture(one, uv - t) + texture(one, uv + vec2(t.x, -t.y)) + texture(one, uv + vec2(-t.x, t.y)) + texture(one, uv + t));
}
`
const PICK = `${POST}
void main() {
  vec2 t = 1.0 / vec2(textureSize(one, 0));
  vec3 sum = vec3(0.0);
  for (float y = -1.0; y < 2.0; y += 2.0) for (float x = -1.0; x < 2.0; x += 2.0) { vec4 c = texture(one, uv + vec2(x, y) * t); sum += c.rgb * c.rgb * c.a; }
  o = vec4(sum * 0.25, 1.0);
}`
const DOWN = `${POST} void main() { o = four(uv, 1.0); }`
const UP = `${POST} void main() { o = vec4(four(uv, 0.75).rgb + texture(two, uv).rgb * 0.8, 1.0); }`
const LAST = `${POST}
void main() {
  vec3 c = texture(two, uv).rgb, g = four(uv, 0.75).rgb;
  vec2 edge = uv - 0.5;
  o = vec4((c + (1.0 - c) * (1.0 - exp(-g * 1.25))) * (1.0 - dot(edge, edge) * 0.42), 1.0);
}`

export const createRich = (gl: WebGL2RenderingContext, program: (vertex: string, fragment: string) => WebGLProgram, shadow: number, pictures: Pictures) => {
  const main = program(VERTEX, fragment(shadow)), far = program(FAR, SPACE)
  const pick = program(ALL, PICK), down = program(ALL, DOWN), up = program(ALL, UP), last = program(ALL, LAST)
  const at = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name)
  const empty = gl.createVertexArray()

  const aniso = gl.getExtension("EXT_texture_filter_anisotropic")
  const array = (source: ImageBitmap, unit: number) => {
    const side = source.width
    gl.activeTexture(gl.TEXTURE0 + unit)
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 9, gl.RGBA8, side, side, LAYERS)
    // One square at a time, through a canvas: not every browser cuts a tall picture into layers.
    halves(source, 9).forEach((picture, level) => {
      const w = side >> level
      const square = document.createElement("canvas")
      square.width = square.height = w
      const ctx = square.getContext("2d")!
      for (let i = 0; i < LAYERS; i++) {
        ctx.drawImage(picture, 0, i * w, w, w, 0, 0, w, w)
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, i, w, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, square)
      }
    })
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4)
    return texture
  }
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  const skin = array(pictures.skin, 2), bumps = array(pictures.bumps, 3)
  gl.activeTexture(gl.TEXTURE4)
  const sky = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, sky)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, pictures.sky)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.activeTexture(gl.TEXTURE0)

  for (const [name, unit] of [["atlas", 0], ["shade", 1], ["skin", 2], ["bumps", 3], ["sky", 4]] as const) {
    gl.useProgram(main)
    gl.uniform1i(at(main, name), unit)
  }
  gl.useProgram(far)
  gl.uniform1i(at(far, "sky"), 4)
  for (const p of [pick, down, up, last]) {
    gl.useProgram(p)
    gl.uniform1i(at(p, "one"), 5)
    gl.uniform1i(at(p, "two"), 6)
  }

  interface Target {
    readonly texture: WebGLTexture
    readonly frame: WebGLFramebuffer
    readonly w: number
    readonly h: number
  }
  const make = (w: number, h: number): Target => {
    w = Math.max(1, Math.ceil(w))
    h = Math.max(1, Math.ceil(h))
    const texture = gl.createTexture(), frame = gl.createFramebuffer()
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h)
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR)
    for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    gl.activeTexture(gl.TEXTURE0)
    return { texture, frame, w, h }
  }
  let size = ""
  let whole: Target | null = null
  let small: Array<Target> = []
  /** Drawn with smooth edges first, because a picture can't have them. */
  let edges: { readonly frame: WebGLFramebuffer; readonly color: WebGLRenderbuffer; readonly depth: WebGLRenderbuffer } | null = null
  const fit = (w: number, h: number) => {
    if (size === `${w}x${h}`) return
    size = `${w}x${h}`
    for (const t of [...small, ...(whole ? [whole] : [])]) {
      gl.deleteTexture(t.texture)
      gl.deleteFramebuffer(t.frame)
    }
    if (edges) {
      gl.deleteFramebuffer(edges.frame)
      gl.deleteRenderbuffer(edges.color)
      gl.deleteRenderbuffer(edges.depth)
    }
    whole = make(w, h)
    small = [4, 8, 16, 32, 8, 16, 4].map((k) => make(w / k, h / k))
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number)
    const store = (format: number, spot: number) => {
      const b = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, b)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, spot, gl.RENDERBUFFER, b)
      return b
    }
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    edges = { frame, color: store(gl.RGBA8, gl.COLOR_ATTACHMENT0), depth: store(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT) }
  }
  const pass = (p: WebGLProgram, one: Target, two: Target | null, to: Target | null, w: number, h: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null)
    gl.viewport(0, 0, to?.w ?? w, to?.h ?? h)
    gl.useProgram(p)
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D, one.texture)
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, two?.texture ?? null)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  return {
    draw(f: Frame, atlas: WebGLTexture, w: number, h: number, run: (batches: Frame["solid"], shadows: boolean) => void) {
      const things = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject
      if (f.bloom) fit(w, h)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.bloom ? edges!.frame : null)
      gl.viewport(0, 0, w, h)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, atlas)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.useProgram(main)
      gl.uniformMatrix4fv(at(main, "camera"), false, f.camera)
      gl.uniformMatrix4fv(at(main, "light"), false, f.light)
      gl.uniform3f(at(main, "eye"), ...f.eye)
      gl.uniform3f(at(main, "sun"), ...f.sun)
      gl.enable(gl.CULL_FACE)
      run(f.solid, false)
      gl.disable(gl.CULL_FACE)

      gl.useProgram(far)
      gl.uniformMatrix4fv(at(far, "back"), false, invert(f.camera))
      gl.uniform3f(at(far, "eye"), ...f.eye)
      gl.bindVertexArray(empty)
      gl.depthFunc(gl.LEQUAL)
      gl.depthMask(false)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.depthFunc(gl.LESS)
      gl.bindVertexArray(things)

      gl.useProgram(main)
      gl.enable(gl.BLEND)
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
      run(f.glass, false)
      gl.disable(gl.BLEND)
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.depthMask(true)
      if (!f.bloom) return

      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, edges!.frame)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, whole!.frame)
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      gl.disable(gl.DEPTH_TEST)
      gl.bindVertexArray(empty)
      const [a, b, c, d, over, higher, wide] = small
      pass(pick, whole!, null, a, w, h)
      pass(down, a, null, b, w, h)
      pass(down, b, null, c, w, h)
      pass(down, c, null, d, w, h)
      pass(up, d, c, higher, w, h)
      pass(up, higher, b, over, w, h)
      pass(up, over, a, wide, w, h)
      pass(last, wide, whole, null, w, h)
      gl.bindVertexArray(things)
      gl.enable(gl.DEPTH_TEST)
      gl.activeTexture(gl.TEXTURE0)
    },
    textures: [skin, bumps, sky]
  }
}
export type Rich = ReturnType<typeof createRich>
