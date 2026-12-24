import { type Frame, INSTANCE_FLOATS, type Renderer, type Steps, stepsOf } from "./frame.ts"
import type { Rich } from "./rich-webgpu.ts"
import { MESHES, VERTEX_FLOATS } from "./mesh.ts"

const SHADOW = 2048

const WGSL = /* wgsl */ `
struct Scene { camera: mat4x4f, light: mat4x4f, eye: vec4f, sun: vec4f, ground: vec4f }
@group(0) @binding(0) var<uniform> scene: Scene;
@group(1) @binding(0) var atlas: texture_2d<f32>;
@group(1) @binding(1) var smooth_: sampler;
@group(1) @binding(2) var shade: texture_depth_2d;
@group(1) @binding(3) var compare: sampler_comparison;

struct In {
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) tex: vec2f,
  @location(4) p: vec3f, @location(5) s: vec3f, @location(6) q: vec4f,
  @location(7) c: vec4f, @location(8) r: vec4f, @location(9) k: vec4f,
}
struct Out {
  @invariant @builtin(position) clip: vec4f,
  @location(0) world: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f,
  @location(3) @interpolate(flat) c: vec4f, @location(4) @interpolate(flat) k: vec4f, @location(5) lit: vec3f,
}
fn turn(q: vec4f, v: vec3f) -> vec3f { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }

@fragment fn nothing() -> @location(0) vec4f { return vec4f(0.0); }
@vertex fn shadow(i: In) -> @builtin(position) vec4f {
  return scene.light * vec4f(i.p + turn(i.q, i.pos * i.s), 1.0);
}
@vertex fn vertex(i: In) -> Out {
  var o: Out;
  o.world = i.p + turn(i.q, i.pos * i.s);
  o.clip = scene.camera * vec4f(o.world, 1.0);
  o.nrm = turn(i.q, i.nrm / i.s);
  o.uv = i.r.xy + i.uv * i.r.zw;
  o.c = i.c;
  o.k = vec4f(i.k.x * i.tex.x, i.k.yzw);
  let l = scene.light * vec4f(o.world + normalize(o.nrm) * 0.03, 1.0);
  o.lit = vec3f(l.x * 0.5 + 0.5, 0.5 - l.y * 0.5, l.z - 0.0012);
  return o;
}
@fragment fn fragment(i: Out, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  // Some drivers return NaN where a plain item samples one single point, so drop the sample there.
  let texel = select(vec4f(0.0), textureSample(atlas, smooth_, i.uv), i.k.x > 0.0);
  var sun = 0.0;
  let t = 1.1 / ${SHADOW}.0;
  sun += textureSampleCompareLevel(shade, compare, i.lit.xy + vec2f(-t, -t), i.lit.z);
  sun += textureSampleCompareLevel(shade, compare, i.lit.xy + vec2f(t, -t), i.lit.z);
  sun += textureSampleCompareLevel(shade, compare, i.lit.xy + vec2f(-t, t), i.lit.z);
  sun += textureSampleCompareLevel(shade, compare, i.lit.xy + vec2f(t, t), i.lit.z);
  sun *= 0.25;
  let ink = texel.a * i.k.x;
  var base = mix(i.c.rgb, texel.rgb, ink);
  var alpha = max(i.c.a, ink);
  var n = normalize(i.nrm);
  if (!front) { n = -n; }
  let v = normalize(scene.eye.xyz - i.world);
  let h = normalize(v + scene.sun.xyz);
  let sky = mix(vec3f(0.30, 0.29, 0.30), vec3f(0.52, 0.54, 0.58), n.y * 0.5 + 0.5);
  let diffuse = max(dot(n, scene.sun.xyz), 0.0) * sun;
  let gloss = pow(max(dot(n, h), 0.0), 60.0) * max(i.k.y, 0.0) * (0.25 + sun * 1.5);
  var color = base * (sky + vec3f(1.12, 1.06, 0.98) * diffuse) * 0.9 + gloss + base * i.k.z;
  if (i.k.y > 2.5) {
    // Metal shows the room instead of its own light: a dark floor, a bright strip, a grey ceiling.
    let up = reflect(-v, n).y;
    let room = 0.34 + 1.35 * smoothstep(0.0, 0.22, up) * (1.0 - 0.72 * smoothstep(0.35, 0.75, up));
    color = base * room * (0.55 + 0.45 * sun) + gloss * 0.6;
  }
  if (i.k.y < -0.5) {
    if (i.k.y > -1.5) { alpha *= pow(abs(dot(n, v)), 2.0); } else { color = base * (1.0 + i.k.z); }
  } else if (i.c.a < 1.0 && i.k.x == 0.0) {
    let rim = pow(1.0 - abs(dot(n, v)), 2.5);
    alpha = min(1.0, alpha + rim * 0.55 + gloss);
    color += base * rim * 0.5;
  }
  if (i.k.w > 0.5) { color = mix(color, scene.ground.rgb, smoothstep(0.25, 1.0, length(i.world.xz) / scene.ground.w)); }
  return vec4f(pow(clamp(color, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)), alpha);
}`

export const create = async (
  canvas: HTMLCanvasElement,
  ground: readonly number[],
  lost: () => void
): Promise<Renderer | null> => {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter) return null
  const device = await adapter.requestDevice()
  const context = canvas.getContext("webgpu")
  if (!context) return null
  let gone = false
  void device.lost.then(() => {
    if (!gone) lost()
  })
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode: "opaque" })

  const module = device.createShaderModule({ code: WGSL })
  const buffer = (data: Float32Array | Uint32Array, usage: number) => {
    const b = device.createBuffer({ size: Math.ceil(data.byteLength / 4) * 4, usage, mappedAtCreation: true })
    new Uint8Array(b.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    b.unmap()
    return b
  }
  let vertices = buffer(MESHES.vertices, GPUBufferUsage.VERTEX)
  let indices = buffer(MESHES.indices, GPUBufferUsage.INDEX)
  const uniform = device.createBuffer({ size: 176, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  let instances = device.createBuffer({ size: 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })

  const sceneLayout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }]
  })
  const lookLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "depth" } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "comparison" } }
    ]
  })
  const attributes = (from: number, sizes: ReadonlyArray<number>): Array<GPUVertexAttribute> => {
    let offset = 0
    return sizes.map((n, i) => {
      const a = { shaderLocation: from + i, offset, format: (n === 1 ? "float32" : `float32x${n}`) as GPUVertexFormat }
      offset += n * 4
      return a
    })
  }
  const buffers: Array<GPUVertexBufferLayout> = [
    {
      arrayStride: VERTEX_FLOATS * 4,
      attributes: [
        ...attributes(0, [3, 3, 2, 2]),
        { shaderLocation: 10, offset: 40, format: "unorm8x4" },
        { shaderLocation: 11, offset: 44, format: "unorm8x4" }
      ]
    },
    { arrayStride: INSTANCE_FLOATS * 4, stepMode: "instance", attributes: attributes(4, [3, 3, 4, 4, 4, 4]) }
  ]
  const layout = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout, lookLayout] })
  const pipeline = (glass: boolean, step: 0 | 1 | 2 = 0) =>
    device.createRenderPipelineAsync({
      layout,
      vertex: { module, entryPoint: "vertex", buffers },
      fragment: {
        module,
        entryPoint: step === 1 ? "nothing" : "fragment",
        targets: [
          glass
            ? {
              format,
              writeMask: step === 1 ? 0 : GPUColorWrite.ALL,
              blend: {
                color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" },
                alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" }
              }
            }
            : { format }
        ]
      },
      primitive: { topology: "triangle-list", cullMode: glass && !step ? "none" : "back" },
      depthStencil: { format: "depth24plus", depthWriteEnabled: !glass || step === 1, depthCompare: step === 2 ? "less-equal" : "less" },
      multisample: { count: 4 }
    })
  const [solid, glass, shadow] = await Promise.all([
    pipeline(false),
    pipeline(true),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [sceneLayout] }),
      vertex: { module, entryPoint: "shadow", buffers },
      primitive: { topology: "triangle-list", cullMode: "none" },
      depthStencil: {
        format: "depth32float",
        depthWriteEnabled: true,
        depthCompare: "less",
        depthBias: 2,
        depthBiasSlopeScale: 2
      }
    })
  ])

  const plain = stepsOf(glass, pipeline)

  const shade = device.createTexture({
    size: [SHADOW, SHADOW],
    format: "depth32float",
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
  })
  const shadeView = shade.createView()
  const smooth = device.createSampler({ magFilter: "linear", minFilter: "linear", mipmapFilter: "linear", maxAnisotropy: 8 })
  const compare = device.createSampler({ magFilter: "linear", minFilter: "linear", compare: "less" })
  const sceneGroup = device.createBindGroup({
    layout: sceneLayout,
    entries: [{ binding: 0, resource: { buffer: uniform } }]
  })
  let look: GPUBindGroup | null = null
  let atlas: GPUTexture | null = null
  let color: GPUTexture | null = null
  let depth: GPUTexture | null = null
  let rich: Rich | null = null
  const uniforms = new Float32Array(44)
  uniforms.set(ground, 40)

  return {
    kind: "webgpu",
    async dress(pictures) {
      rich ??= await (await import("./rich-webgpu.ts")).createRich({ device, format, buffers, shadow: SHADOW, shade: shadeView, smooth, compare }, pictures)
    },
    meshes() {
      vertices.destroy()
      indices.destroy()
      vertices = buffer(MESHES.vertices, GPUBufferUsage.VERTEX)
      indices = buffer(MESHES.indices, GPUBufferUsage.INDEX)
    },
    resize(width, height) {
      color?.destroy()
      depth?.destroy()
      const make = (f: GPUTextureFormat) =>
        device.createTexture({
          size: [width, height],
          sampleCount: 4,
          format: f,
          usage: GPUTextureUsage.RENDER_ATTACHMENT
        })
      color = make(format)
      depth = make("depth24plus")
    },
    atlas(source) {
      const levels = Math.floor(Math.log2(source.width)) - 2
      if (atlas?.width !== source.width) {
        atlas?.destroy()
        atlas = device.createTexture({
          size: [source.width, source.height],
          format: "rgba8unorm-srgb",
          mipLevelCount: levels,
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        })
        look = device.createBindGroup({
          layout: lookLayout,
          entries: [
            { binding: 0, resource: atlas.createView() },
            { binding: 1, resource: smooth },
            { binding: 2, resource: shadeView },
            { binding: 3, resource: compare }
          ]
        })
      }
      // Each smaller level is the one before, drawn at half size.
      let level = source
      for (let i = 0; i < levels; i++) {
        if (i > 0) {
          const next = document.createElement("canvas")
          next.width = level.width >> 1
          next.height = level.height >> 1
          next.getContext("2d")!.drawImage(level, 0, 0, next.width, next.height)
          level = next
        }
        device.queue.copyExternalImageToTexture({ source: level }, { texture: atlas, mipLevel: i }, [level.width, level.height])
      }
    },
    draw(f: Frame) {
      if (!color || !depth || !look) return
      const bytes = f.count * INSTANCE_FLOATS * 4
      if (bytes > instances.size) {
        instances.destroy()
        instances = device.createBuffer({ size: bytes * 2, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
      }
      device.queue.writeBuffer(instances, 0, f.data, 0, f.count * INSTANCE_FLOATS)
      uniforms.set(f.camera, 0)
      uniforms.set(f.light, 16)
      uniforms.set(f.eye, 32)
      uniforms.set(f.sun, 36)
      device.queue.writeBuffer(uniform, 0, uniforms)
      const encoder = device.createCommandEncoder()
      const run = (pass: GPURenderPassEncoder, batches: Frame["solid"], shadows: boolean, steps?: Steps) => {
        let step = 0
        for (const b of batches) {
          if (shadows && !b.shadow) continue
          if (steps && b.step === 1 && !steps[1]) continue
          if (steps && b.step !== step) pass.setPipeline(steps[step = b.step] ?? steps[0])
          const m = MESHES.at[b.mesh]
          pass.drawIndexed(m.count, b.count, m.first, 0, b.first)
        }
      }
      const bind = (pass: GPURenderPassEncoder) => {
        pass.setVertexBuffer(0, vertices)
        pass.setVertexBuffer(1, instances)
        pass.setIndexBuffer(indices, "uint32")
        pass.setBindGroup(0, sceneGroup)
      }
      const dark = encoder.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: { view: shadeView, depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "store" }
      })
      dark.setPipeline(shadow)
      bind(dark)
      run(dark, f.solid, true)
      run(dark, f.glass.filter((b) => b.step === 2), true)
      dark.end()
      const [r, g, b] = f.sky.map((v) => v ** (1 / 2.2))
      const screen = context.getCurrentTexture().createView()
      const fancy = f.rich && rich && atlas ? rich : null
      const aside = fancy ? fancy.begin(f, atlas!, color.width, color.height) : null
      const main = encoder.beginRenderPass({
        colorAttachments: [{
          view: color.createView(),
          resolveTarget: aside ?? screen,
          clearValue: { r, g, b, a: fancy ? 0 : 1 },
          loadOp: "clear",
          storeOp: "discard"
        }],
        depthStencilAttachment: {
          view: depth.createView(),
          depthClearValue: 1,
          depthLoadOp: "clear",
          depthStoreOp: "discard"
        }
      })
      main.setPipeline(fancy ? fancy.solid : solid)
      bind(main)
      if (fancy) fancy.bind(main)
      else main.setBindGroup(1, look)
      run(main, f.solid, false)
      fancy?.sky(main)
      const steps = fancy ? fancy.steps : plain
      main.setPipeline(steps[0])
      run(main, f.glass, false, steps)
      main.end()
      if (aside) fancy!.finish(encoder, screen)
      device.queue.submit([encoder.finish()])
    },
    destroy() {
      gone = true
      device.destroy()
    }
  }
}
