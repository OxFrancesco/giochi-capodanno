import { type Frame, INSTANCE_FLOATS, type Renderer } from "./frame.ts"
import type { Rich } from "./rich-webgl2.ts"
import { MESHES, VERTEX_FLOATS } from "./mesh.ts"

// For phones without WebGPU. Same frames, same lighting, loaded only when needed.

const SHADOW = 1024
const HEAD = `#version 300 es
precision highp float; precision highp sampler2DShadow;
uniform mat4 camera, light; uniform vec4 eye, sun, ground;
`
const SPIN = `vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
layout(location=0) in vec3 pos; layout(location=1) in vec3 nrm; layout(location=2) in vec2 uv; layout(location=3) in vec2 tex;
layout(location=4) in vec3 p; layout(location=5) in vec3 s; layout(location=6) in vec4 q;
layout(location=7) in vec4 c; layout(location=8) in vec4 r; layout(location=9) in vec4 k;
`
const VERTEX = `${HEAD}${SPIN}
out vec3 world; out vec3 vn; out vec2 vuv; flat out vec4 vc; flat out vec4 vk; out vec3 lit;
void main() {
  world = p + turn(q, pos * s);
  gl_Position = camera * vec4(world, 1.0); gl_Position.z = 2.0 * gl_Position.z - gl_Position.w;
  vn = turn(q, nrm / s); vuv = r.xy + uv * r.zw; vc = c; vk = vec4(k.x * tex.x, k.yzw);
  vec4 l = light * vec4(world + normalize(vn) * 0.04, 1.0);
  lit = vec3(l.xy * 0.5 + 0.5, l.z - 0.002);
}`
const FRAGMENT = `${HEAD}
uniform sampler2D atlas; uniform sampler2DShadow shade;
in vec3 world; in vec3 vn; in vec2 vuv; flat in vec4 vc; flat in vec4 vk; in vec3 lit; out vec4 o;
void main() {
  // Some drivers return NaN where a plain item samples one single point, so drop the sample there.
  vec4 texel = texture(atlas, vuv);
  if (vk.x == 0.0) texel = vec4(0.0);
  float t = 1.1 / ${SHADOW}.0;
  float lightOn = 0.25 * (texture(shade, lit + vec3(-t, -t, 0)) + texture(shade, lit + vec3(t, -t, 0))
    + texture(shade, lit + vec3(-t, t, 0)) + texture(shade, lit + vec3(t, t, 0)));
  float ink = texel.a * vk.x;
  vec3 base = mix(vc.rgb, texel.rgb, ink);
  float alpha = max(vc.a, ink);
  vec3 n = normalize(vn); if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(eye.xyz - world), h = normalize(v + sun.xyz);
  vec3 sky = mix(vec3(0.30, 0.29, 0.30), vec3(0.52, 0.54, 0.58), n.y * 0.5 + 0.5);
  float gloss = pow(max(dot(n, h), 0.0), 60.0) * max(vk.y, 0.0) * (0.25 + lightOn * 1.5);
  vec3 color = base * (sky + vec3(1.12, 1.06, 0.98) * max(dot(n, sun.xyz), 0.0) * lightOn) * 0.9 + gloss + base * vk.z;
  if (vk.y > 2.5) {
    float up = reflect(-v, n).y;
    float room = 0.34 + 1.35 * smoothstep(0.0, 0.22, up) * (1.0 - 0.72 * smoothstep(0.35, 0.75, up));
    color = base * room * (0.55 + 0.45 * lightOn) + gloss * 0.6;
  }
  if (vk.y < -0.5) {
    if (vk.y > -1.5) alpha *= pow(abs(dot(n, v)), 2.0); else color = base * (1.0 + vk.z);
  } else if (vc.a < 1.0 && vk.x == 0.0) {
    float rim = pow(1.0 - abs(dot(n, v)), 2.5);
    alpha = min(1.0, alpha + rim * 0.55 + gloss); color += base * rim * 0.5;
  }
  if (vk.w > 0.5) color = mix(color, ground.rgb, smoothstep(0.25, 1.0, length(world.xz) / ground.w));
  o = vec4(pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2)), alpha);
}`
const DEPTH_VERTEX = `${HEAD}${SPIN}
void main() { gl_Position = light * vec4(p + turn(q, pos * s), 1.0); gl_Position.z = 2.0 * gl_Position.z - gl_Position.w; }`
const DEPTH_FRAGMENT = `#version 300 es
precision mediump float; void main() {}`

export const create = (
  canvas: HTMLCanvasElement,
  ground: readonly number[],
  lost: () => void
): Renderer | null => {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "low-power" })
  if (!gl) return null
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault()
    lost()
  }, { once: true })

  const program = (vertex: string, fragment: string) => {
    const p = gl.createProgram()
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, code)
      gl.compileShader(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link failed")
    return p
  }
  const main = program(VERTEX, FRAGMENT)
  const dark = program(DEPTH_VERTEX, DEPTH_FRAGMENT)
  const at = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name)

  gl.bindVertexArray(gl.createVertexArray())
  const vertices = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
  let offset = 0
  ;[3, 3, 2, 2].forEach((n, i) => {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, VERTEX_FLOATS * 4, offset)
    offset += n * 4
  })
  for (const [i, from] of [[10, 40], [11, 44]]) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, 4, gl.UNSIGNED_BYTE, true, VERTEX_FLOATS * 4, from)
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  const load = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
    gl.bufferData(gl.ARRAY_BUFFER, MESHES.vertices, gl.STATIC_DRAW)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, MESHES.indices, gl.STATIC_DRAW)
  }
  load()
  const instances = gl.createBuffer()
  for (let i = 4; i < 10; i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribDivisor(i, 1)
  }

  const shade = gl.createTexture()
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, shade)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
  for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR)
  for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE)
  const target = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, target)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shade, 0)
  gl.drawBuffers([gl.NONE])
  gl.activeTexture(gl.TEXTURE0)
  const atlas = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, atlas)
  gl.enable(gl.DEPTH_TEST)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  let ready = false
  let rich: Rich | null = null

  const run = (batches: Frame["solid"], shadows: boolean) => {
    let step: 0 | 1 | 2 = 0
    const turn = (to: 0 | 1 | 2) => {
      gl.colorMask(to !== 1, to !== 1, to !== 1, to !== 1)
      gl.depthMask(to === 1)
      gl.depthFunc(to === 2 ? gl.LEQUAL : gl.LESS)
      if (to) gl.enable(gl.CULL_FACE)
      else gl.disable(gl.CULL_FACE)
      step = to
    }
    for (const b of batches) {
      if (shadows && !b.shadow) continue
      if (!shadows && b.step !== step) turn(b.step)
      let o = b.first * INSTANCE_FLOATS * 4
      ;[3, 3, 4, 4, 4, 4].forEach((n, i) => {
        gl.vertexAttribPointer(4 + i, n, gl.FLOAT, false, INSTANCE_FLOATS * 4, o)
        o += n * 4
      })
      const m = MESHES.at[b.mesh]
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, m.first * 4, b.count)
    }
    if (step) turn(0)
  }

  return {
    kind: "webgl2",
    resize() {},
    async dress(pictures) {
      rich ??= (await import("./rich-webgl2.ts")).createRich(gl, program, SHADOW, pictures)
    },
    meshes: load,
    atlas(source) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      const aniso = gl.getExtension("EXT_texture_filter_anisotropic")
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4)
      ready = true
    },
    draw(f) {
      if (!ready) return
      gl.bindBuffer(gl.ARRAY_BUFFER, instances)
      gl.bufferData(gl.ARRAY_BUFFER, f.data.subarray(0, f.count * INSTANCE_FLOATS), gl.DYNAMIC_DRAW)
      gl.bindFramebuffer(gl.FRAMEBUFFER, target)
      gl.viewport(0, 0, SHADOW, SHADOW)
      gl.disable(gl.BLEND)
      gl.depthMask(true)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.disable(gl.CULL_FACE)
      if (f.shadows) {
        gl.enable(gl.POLYGON_OFFSET_FILL)
        gl.polygonOffset(2, 2)
        gl.useProgram(dark)
        gl.uniformMatrix4fv(at(dark, "light"), false, f.light)
        run(f.solid, true)
        run(f.glass.filter((b) => b.step === 2), true)
        gl.disable(gl.POLYGON_OFFSET_FILL)
      }

      if (f.rich && rich) return rich.draw(f, atlas, f.rect ?? [0, 0, canvas.width, canvas.height], run)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      const [left, bottom, wide, high] = f.rect ?? [0, 0, canvas.width, canvas.height]
      gl.viewport(left, bottom, wide, high)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(left, bottom, wide, high)
      gl.clearColor(f.sky[0] ** (1 / 2.2), f.sky[1] ** (1 / 2.2), f.sky[2] ** (1 / 2.2), 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.disable(gl.SCISSOR_TEST)
      gl.useProgram(main)
      gl.uniformMatrix4fv(at(main, "camera"), false, f.camera)
      gl.uniformMatrix4fv(at(main, "light"), false, f.light)
      gl.uniform4f(at(main, "eye"), ...f.eye, 0)
      gl.uniform4f(at(main, "sun"), ...f.sun, 0)
      gl.uniform4f(at(main, "ground"), ground[0], ground[1], ground[2], ground[3])
      gl.uniform1i(at(main, "atlas"), 0)
      gl.uniform1i(at(main, "shade"), 1)
      gl.enable(gl.CULL_FACE)
      run(f.solid, false)
      gl.disable(gl.CULL_FACE)
      gl.enable(gl.BLEND)
      gl.depthMask(false)
      run(f.glass, false)
      gl.depthMask(true)
    },
    destroy() {
      gl.getExtension("WEBGL_lose_context")?.loseContext()
    }
  }
}
