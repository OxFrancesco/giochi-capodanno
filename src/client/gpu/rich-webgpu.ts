import { type Frame, halves, LAYERS, type Pictures, stepsOf } from "./frame.ts"
import { invert } from "./math.ts"

// How the race and the duel are lit with WebGPU: materials, reflections of the sky, light through fruit, and glow.
// `rich-webgl2.ts` says the same in the other language: change both.

const scene = (shadow: number) => /* wgsl */ `
struct Scene { camera: mat4x4f, light: mat4x4f, eye: vec4f, sun: vec4f, back: mat4x4f }
@group(0) @binding(0) var<uniform> scene: Scene;
@group(1) @binding(0) var atlas: texture_2d<f32>;
@group(1) @binding(1) var smooth_: sampler;
@group(1) @binding(2) var shade: texture_depth_2d;
@group(1) @binding(3) var compare: sampler_comparison;
@group(1) @binding(4) var skin: texture_2d_array<f32>;
@group(1) @binding(5) var bumps: texture_2d_array<f32>;
@group(1) @binding(6) var sky: texture_2d<f32>;
@group(1) @binding(7) var again: sampler;

struct In {
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) tex: vec2f,
  @location(4) p: vec3f, @location(5) s: vec3f, @location(6) q: vec4f,
  @location(7) c: vec4f, @location(8) r: vec4f, @location(9) k: vec4f,
  @location(10) col: vec4f, @location(11) par: vec4f,
}
struct Out {
  @invariant @builtin(position) clip: vec4f,
  @location(0) world: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) auv: vec2f,
  @location(4) @interpolate(flat) c: vec4f, @location(5) @interpolate(flat) k: vec4f, @location(6) lit: vec3f,
  @location(7) col: vec4f, @location(8) par: vec4f, @location(9) @interpolate(flat) layer: f32,
}
fn turn(q: vec4f, v: vec3f) -> vec3f { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }

@vertex fn vertex(i: In) -> Out {
  var o: Out;
  o.world = i.p + turn(i.q, i.pos * i.s);
  o.clip = scene.camera * vec4f(o.world, 1.0);
  o.nrm = turn(i.q, i.nrm / i.s);
  o.uv = i.uv;
  o.auv = i.r.xy + i.uv * i.r.zw;
  o.c = i.c;
  o.k = vec4f(i.k.x * i.tex.x, i.k.yzw);
  o.col = i.col;
  o.par = i.par;
  o.layer = i.tex.y;
  let l = scene.light * vec4f(o.world + normalize(o.nrm) * 0.03, 1.0);
  o.lit = vec3f(l.x * 0.5 + 0.5, 0.5 - l.y * 0.5, l.z - 0.0014);
  return o;
}

const PI = 3.14159265;
fn map(d: vec3f) -> vec2f { return vec2f(atan2(d.x, -d.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI); }
fn heavens(d: vec3f, level: f32) -> vec3f { return textureSampleLevel(sky, again, map(d), level).rgb; }

/** What a shiny thing sees: the sky, a big soft lamp above, and a bright line on the horizon. */
fn room(r: vec3f, rough: f32) -> vec3f {
  let up = dot(r, scene.sun.xyz);
  let wide = 0.05 + rough * 0.55;
  let lamp = smoothstep(0.80 - wide, 0.86 + wide * 0.25, up) * mix(2.6, 0.7, rough);
  let line = exp(-pow((up - 0.16) / (0.10 + rough * 0.4), 2.0)) * mix(0.55, 0.22, rough);
  let floor_ = smoothstep(0.0, -0.5, up) * 0.10;
  return heavens(r, 1.0 + rough * 7.0) * 1.5 + vec3f(1.0, 0.97, 0.92) * lamp + vec3f(0.62, 0.72, 1.0) * line + vec3f(0.5, 0.35, 0.6) * floor_;
}
fn curve(x: vec3f) -> vec3f { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
/** Like film, but a bright orange stays orange instead of turning yellow. */
fn film(x: vec3f) -> vec3f {
  let top = max(max(x.r, x.g), max(x.b, 1e-4));
  return mix(x / top * curve(vec3f(top)).r, curve(x), 0.3);
}

@fragment fn fragment(i: Out, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  // Everything that needs to know the neighbouring pixels comes first.
  let ax = dpdx(i.auv); let ay = dpdy(i.auv);
  // A road wears its own picture, and the grain of the surface on top of it.
  let suv = select(i.uv, i.uv * vec2f(5.0, 3.2), i.k.x > 0.0);
  let ux = dpdx(suv); let uy = dpdy(suv);
  let wx = dpdx(i.world); let wy = dpdy(i.world);

  var base = pow(i.col.rgb, vec3f(2.2));
  base = mix(base, base * i.c.rgb, i.col.a);
  let plain = i.par.x > 0.995;
  var rough = select(i.par.x, clamp(0.62 - i.k.y * 0.36, 0.07, 0.95), plain);
  var metal = clamp(i.par.y * 2.0 - 1.0, 0.0, 1.0);
  let soft = select(0.0, i.par.y * 2.0, i.par.y < 0.5);
  if (i.k.y > 2.5) { metal = max(metal, i.col.a); rough = mix(rough, 0.16, i.col.a); }
  var glow = i.par.z * 1.7 + i.k.z * max(i.col.a, 0.2);
  let texel = textureSampleGrad(atlas, smooth_, i.auv, ax, ay);
  let ink = texel.a * step(0.001, i.k.x);
  base = mix(base, texel.rgb, ink);
  var alpha = max(i.c.a, ink);

  var n = normalize(i.nrm);
  if (!front) { n = -n; }
  if (i.layer > 0.5) {
    let l = i32(i.layer + 0.5) - 1;
    let s = textureSampleGrad(skin, again, suv, l, ux, uy).rgb;
    let b = textureSampleGrad(bumps, again, suv, l, ux, uy).rgb;
    base *= mix(vec3f(1.0), s * 2.0, 1.0);
    rough = clamp(select(rough + (b.z - 0.5) * 0.35, b.z, l == 2), 0.05, 1.0);
    let bump = (b.xy * 2.0 - 1.0) * vec2f(1.0, -1.0);
    // The directions of the picture on the surface, from how both change between pixels.
    let px = cross(wy, n); let py = cross(n, wx);
    let t = px * ux.x + py * uy.x; let v = px * ux.y + py * uy.y;
    let size = inverseSqrt(max(max(dot(t, t), dot(v, v)), 1e-20));
    n = normalize(n + (t * bump.x + v * bump.y) * size * select(0.85, 0.5, l == 2));
  }

  var sun = 0.0;
  let e = 1.2 / ${shadow}.0;
  sun += textureSampleCompareLevel(shade, compare, i.lit.xy + vec2f(-e, -e), i.lit.z);
  sun += textureSampleCompareLevel(shade, compare, i.lit.xy + vec2f(e, -e), i.lit.z);
  sun += textureSampleCompareLevel(shade, compare, i.lit.xy + vec2f(-e, e), i.lit.z);
  sun += textureSampleCompareLevel(shade, compare, i.lit.xy + vec2f(e, e), i.lit.z);
  sun *= 0.25;

  let ao = i.par.w;
  let eye = normalize(scene.eye.xyz - i.world);
  let nv = clamp(dot(n, eye), 0.02, 1.0);
  let nl = dot(n, scene.sun.xyz);
  let h = normalize(eye + scene.sun.xyz);
  let nh = clamp(dot(n, h), 0.0, 1.0);
  let f0 = mix(vec3f(0.045), base, metal);
  // The lamp above.
  let direct = mix(max(nl, 0.0) * sun, clamp((nl + 0.55) / 1.55, 0.0, 1.0) * mix(sun, 1.0, 0.45), soft * 0.75);
  let a = max(rough * rough, 0.004);
  let d = a * a / (PI * pow(nh * nh * (a * a - 1.0) + 1.0, 2.0));
  let vis = 0.25 / mix(nv * max(nl, 0.0) * 2.0 + 0.02, 1.0, rough * 0.5);
  let fres = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(h, eye), 0.0, 1.0), 5.0);
  let spark = min(d * vis, 9.0) * fres * max(nl, 0.0) * sun;
  // The light of the sky, darker in the creases.
  let fill = mix(vec3f(0.13, 0.11, 0.20), vec3f(0.50, 0.51, 0.54), nl * 0.5 + 0.5) + heavens(n, 7.5) * 0.4;
  var color = base * (1.0 - metal) * (vec3f(2.15, 2.03, 1.88) * direct + fill * ao * 1.15);
  // Fruit lets light through at its edges.
  color += base * soft * pow(1.0 - nv, 2.0) * 0.5 * ao;
  let r = reflect(-eye, n);
  let see = f0 + (max(vec3f(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  color += room(r, rough) * see * mix(ao, 1.0, 0.25) * mix(1.0, 1.25, metal);
  color += spark * 2.4;
  // A coloured light from behind draws the outline of everything against the dark.
  let behind = pow(1.0 - nv, 3.5) * clamp(0.35 - nl, 0.0, 1.0);
  color += (base * 0.6 + 0.12) * vec3f(1.0, 0.42, 0.78) * behind * ao * 1.3;
  color += base * glow * 1.5;
  if (i.k.y < -0.5) {
    if (i.k.y > -1.5) { alpha *= mix(1.0, nv * nv, clamp(-i.k.y * 2.0 - 1.0, 0.0, 1.0)); } else { color = base * (1.0 + glow * 1.5); }
  } else if (alpha < 1.0 && ink == 0.0) {
    let rim = pow(1.0 - nv, 2.2);
    let shine = dot(room(r, rough), vec3f(0.33));
    alpha = min(1.0, alpha + rim * 0.5 + shine * 0.22);
    color += base * rim * 0.35;
  }
  let bright = clamp(glow * 0.62 + smoothstep(1.6, 4.5, dot(color, vec3f(0.33))) * 0.35, 0.0, 1.0);
  return vec4f(pow(film(color * 0.7), vec3f(1.0 / 2.2)), select(alpha, bright, i.c.a >= 1.0));
}

@fragment fn nothing() -> @location(0) vec4f { return vec4f(0.0); }
struct Sky { @builtin(position) clip: vec4f, @location(0) at: vec2f }
@vertex fn far(@builtin(vertex_index) i: u32) -> Sky {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  return Sky(vec4f(p, 1.0, 1.0), p);
}
@fragment fn space(i: Sky) -> @location(0) vec4f {
  let p = scene.back * vec4f(i.at, 1.0, 1.0);
  let c = heavens(normalize(p.xyz / p.w - scene.eye.xyz), 0.0);
  return vec4f(pow(c * 0.95, vec3f(1.0 / 2.2)), smoothstep(0.5, 1.4, dot(c, vec3f(0.6))) * 0.5);
}`

const POST = /* wgsl */ `
@group(0) @binding(0) var one: texture_2d<f32>;
@group(0) @binding(1) var two: texture_2d<f32>;
@group(0) @binding(2) var smooth_: sampler;
struct At { @builtin(position) clip: vec4f, @location(0) uv: vec2f }
@vertex fn all(@builtin(vertex_index) i: u32) -> At {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return At(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
fn four(uv: vec2f, by: f32) -> vec4f {
  let t = by / vec2f(textureDimensions(one));
  return 0.25 * (textureSampleLevel(one, smooth_, uv + vec2f(-t.x, -t.y), 0.0) + textureSampleLevel(one, smooth_, uv + vec2f(t.x, -t.y), 0.0)
    + textureSampleLevel(one, smooth_, uv + vec2f(-t.x, t.y), 0.0) + textureSampleLevel(one, smooth_, uv + vec2f(t.x, t.y), 0.0));
}
@fragment fn pick(i: At) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(one));
  var sum = vec3f(0.0);
  for (var y = -1.0; y < 2.0; y += 2.0) { for (var x = -1.0; x < 2.0; x += 2.0) {
    let c = textureSampleLevel(one, smooth_, i.uv + vec2f(x, y) * t, 0.0);
    sum += c.rgb * c.rgb * c.a;
  } }
  return vec4f(sum * 0.25, 1.0);
}
@fragment fn down(i: At) -> @location(0) vec4f { return four(i.uv, 1.0); }
@fragment fn up(i: At) -> @location(0) vec4f { return vec4f(four(i.uv, 0.75).rgb + textureSampleLevel(two, smooth_, i.uv, 0.0).rgb * 0.8, 1.0); }
@fragment fn last(i: At) -> @location(0) vec4f {
  let c = textureSampleLevel(two, smooth_, i.uv, 0.0).rgb;
  // Without its faint, wide part, or all that is dark would turn grey.
  let g = max(four(i.uv, 0.75).rgb - 0.045, vec3f(0.0)) * 0.8;
  let edge = i.uv - 0.5;
  let light = c + (1.0 - c) * (1.0 - exp(-g * 1.25));
  return vec4f(light * (1.0 - dot(edge, edge) * 0.42), 1.0);
}`

export interface Shared {
  readonly device: GPUDevice
  readonly format: GPUTextureFormat
  readonly buffers: ReadonlyArray<GPUVertexBufferLayout>
  readonly shadow: number
  readonly shade: GPUTextureView
  readonly smooth: GPUSampler
  readonly compare: GPUSampler
}

export const createRich = async ({ buffers, compare, device, format, shade, shadow, smooth }: Shared, pictures: Pictures) => {
  const module = device.createShaderModule({ code: scene(shadow) })
  const post = device.createShaderModule({ code: POST })

  // ---------- pictures ----------
  const LEVELS = 9
  const side = pictures.skin.width
  const array = (source: ImageBitmap) => {
    const texture = device.createTexture({
      size: [side, side, LAYERS],
      mipLevelCount: LEVELS,
      format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    })
    halves(source, LEVELS).forEach((picture, mipLevel) => {
      const w = side >> mipLevel
      for (let i = 0; i < LAYERS; i++) {
        device.queue.copyExternalImageToTexture({ source: picture, origin: [0, i * w] }, { texture, mipLevel, origin: [0, 0, i] }, [w, w])
      }
    })
    return texture
  }
  const skin = array(pictures.skin), bumps = array(pictures.bumps)
  const sky = device.createTexture({
    size: [pictures.sky.width, pictures.sky.height],
    mipLevelCount: 9,
    format: "rgba8unorm-srgb",
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
  })
  halves(pictures.sky, 9).forEach((source, mipLevel) =>
    device.queue.copyExternalImageToTexture({ source }, { texture: sky, mipLevel }, [source.width, source.height]))
  const again = device.createSampler({ addressModeU: "repeat", addressModeV: "repeat", magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", maxAnisotropy: 8 })

  // ---------- pipelines ----------
  const seen = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const sceneLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: seen, buffer: {} }] })
  const texture = (binding: number, more: GPUTextureBindingLayout = {}): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.FRAGMENT, texture: more })
  const lookLayout = device.createBindGroupLayout({
    entries: [
      texture(0),
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      texture(2, { sampleType: "depth" }),
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "comparison" } },
      texture(4, { viewDimension: "2d-array" }),
      texture(5, { viewDimension: "2d-array" }),
      texture(6),
      { binding: 7, visibility: GPUShaderStage.FRAGMENT, sampler: {} }
    ]
  })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout, lookLayout] })
  // The alpha of the picture says how much each spot glows. See-through things leave it alone.
  const glassy: GPUBlendState = {
    color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
    alpha: { srcFactor: "zero", dstFactor: "one" }
  }
  const pipeline = (glass: boolean, step: 0 | 1 | 2 = 0) =>
    device.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: "vertex", buffers },
      fragment: { module, entryPoint: step === 1 ? "nothing" : "fragment", targets: [glass ? { format, blend: glassy, writeMask: step === 1 ? 0 : GPUColorWrite.ALL } : { format }] },
      primitive: { topology: "triangle-list", cullMode: glass && !step ? "none" : "back" },
      depthStencil: { format: "depth24plus", depthWriteEnabled: !glass || step === 1, depthCompare: step === 2 ? "less-equal" : "less" },
      multisample: { count: 4 }
    })
  const single = (entryPoint: string) =>
    device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: post, entryPoint: "all" },
      fragment: { module: post, entryPoint, targets: [{ format }] },
      primitive: { topology: "triangle-list" }
    })
  const [solid, glass, back, pick, down, up, last] = await Promise.all([
    pipeline(false),
    pipeline(true),
    device.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: "far" },
      fragment: { module, entryPoint: "space", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
      depthStencil: { format: "depth24plus", depthWriteEnabled: false, depthCompare: "less-equal" },
      multisample: { count: 4 }
    }),
    single("pick"),
    single("down"),
    single("up"),
    single("last")
  ])
  const uniform = device.createBuffer({ size: 224, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const uniforms = new Float32Array(56)
  const sceneGroup = device.createBindGroup({ layout: sceneLayout, entries: [{ binding: 0, resource: { buffer: uniform } }] })

  // ---------- what depends on the size of the picture ----------
  let look: { atlas: GPUTexture; group: GPUBindGroup } | null = null
  let size = ""
  let whole: GPUTexture | null = null
  let small: Array<GPUTexture> = []
  const passes: Array<{ readonly pipeline: GPURenderPipeline; readonly group: GPUBindGroup; readonly to: GPUTextureView | null }> = []
  const fit = (width: number, height: number) => {
    if (size === `${width}x${height}`) return
    size = `${width}x${height}`
    whole?.destroy()
    for (const t of small) t.destroy()
    const make = (w: number, h: number) =>
      device.createTexture({ size: [Math.max(1, w), Math.max(1, h)], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING })
    whole = make(width, height)
    // Three sizes going down, and two coming back up.
    const at = [4, 8, 16, 32].map((k) => make(Math.ceil(width / k), Math.ceil(height / k)))
    const over = [8, 16].map((k) => make(Math.ceil(width / k), Math.ceil(height / k)))
    const wide = make(Math.ceil(width / 4), Math.ceil(height / 4))
    small = [...at, ...over, wide]
    const pass = (pipeline: GPURenderPipeline, one: GPUTexture, two: GPUTexture | null, to: GPUTexture | null) =>
      passes.push({
        pipeline,
        group: device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: one.createView() },
            ...(two ? [{ binding: 1, resource: two.createView() }] : []),
            { binding: 2, resource: smooth }
          ]
        }),
        to: to?.createView() ?? null
      })
    passes.length = 0
    pass(pick, whole, null, at[0])
    pass(down, at[0], null, at[1])
    pass(down, at[1], null, at[2])
    pass(down, at[2], null, at[3])
    pass(up, at[3], at[2], over[1])
    pass(up, over[1], at[1], over[0])
    pass(up, over[0], at[0], wide)
    pass(last, wide, whole, null)
  }

  return {
    solid,
    /** For see-through things: alone, and the two steps of what fades as one. */
    steps: stepsOf(glass, pipeline),
    /** Fills in the uniforms and says where to draw: into a picture of our own when it will glow, else straight out. */
    begin(f: Frame, atlas: GPUTexture, width: number, height: number) {
      uniforms.set(f.camera, 0)
      uniforms.set(f.light, 16)
      uniforms.set(f.eye, 32)
      uniforms.set(f.sun, 36)
      uniforms.set(invert(f.camera), 40)
      device.queue.writeBuffer(uniform, 0, uniforms)
      if (look?.atlas !== atlas) {
        look = {
          atlas,
          group: device.createBindGroup({
            layout: lookLayout,
            entries: [
              { binding: 0, resource: atlas.createView() },
              { binding: 1, resource: smooth },
              { binding: 2, resource: shade },
              { binding: 3, resource: compare },
              { binding: 4, resource: skin.createView() },
              { binding: 5, resource: bumps.createView() },
              { binding: 6, resource: sky.createView() },
              { binding: 7, resource: again }
            ]
          })
        }
      }
      if (!f.bloom) return null
      fit(width, height)
      return whole!.createView()
    },
    bind(pass: GPURenderPassEncoder) {
      pass.setBindGroup(0, sceneGroup)
      pass.setBindGroup(1, look!.group)
    },
    /** After everything solid, so only what stays empty is painted. */
    sky(pass: GPURenderPassEncoder) {
      pass.setPipeline(back)
      pass.draw(3)
    },
    finish(encoder: GPUCommandEncoder, screen: GPUTextureView) {
      for (const { group, pipeline, to } of passes) {
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: to ?? screen, loadOp: "clear", clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: "store" }] })
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, group)
        pass.draw(3)
        pass.end()
      }
    }
  }
}
export type Rich = Awaited<ReturnType<typeof createRich>>
