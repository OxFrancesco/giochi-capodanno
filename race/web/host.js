// Passes browser calls on to the Blood programs and events back to them. No game logic, no maths, no drawing decisions.
// The same file is the page's script and, inside the AudioWorklet, the sound's (see the end).

const utf8 = globalThis.TextDecoder ? new TextDecoder() : null
const toUtf8 = globalThis.TextEncoder ? new TextEncoder() : null

let wasm = null // the instance's exports
let u8 = null, f32 = null, u32 = null // views of its memory, made again after it grows

function views() {
  if (u8 && u8.buffer === wasm.memory.buffer) return
  u8 = new Uint8Array(wasm.memory.buffer)
  f32 = new Float32Array(wasm.memory.buffer)
  u32 = new Uint32Array(wasm.memory.buffer)
}
const bytes = (p, n) => (views(), u8.subarray(p >>> 0, (p >>> 0) + n))
const floats = (p, n) => (views(), f32.subarray(p >>> 2, (p >>> 2) + n))
const words = (p, n) => (views(), u32.subarray(p >>> 2, (p >>> 2) + n))
const text = (p, n) => utf8.decode(bytes(p, n).slice())
const answer = (s, p, n) => toUtf8.encodeInto(s, bytes(p, n)).written

// Copies bytes into the program, calls `f(ptr, len)` and frees them.
function lend(data, f) {
  const p = data.length ? wasm.blood_alloc(data.length, 16) >>> 0 : 0
  if (p) bytes(p, data.length).set(data)
  try { return f(p, p ? data.length : 0) } finally { if (p) wasm.blood_free(p, data.length) }
}

// WebGL objects by number. 0 is null.
const table = () => ({ all: [null], free: [], put(o) { const i = this.free.pop() ?? this.all.length; this.all[i] = o; return i }, drop(i) { const o = this.all[i]; if (i) { this.all[i] = null; this.free.push(i) } return o } })
const buffers = table(), textures = table(), framebuffers = table(), renderbuffers = table(), arrays = table(), programs = table()
const uniforms = []

function drawing(gl) {
  let decoding = 0
  const shader = (kind, p, n) => { const s = gl.createShader(kind); gl.shaderSource(s, text(p, n)); gl.compileShader(s); return s }
  return {
    gl_program(vp, vn, fp, fn) {
      const p = gl.createProgram()
      p.parts = [shader(gl.VERTEX_SHADER, vp, vn), shader(gl.FRAGMENT_SHADER, fp, fn)]
      p.parts.forEach(s => gl.attachShader(p, s))
      gl.linkProgram(p)
      return programs.put(p)
    },
    gl_program_log(i, p, n) {
      const o = programs.all[i]
      if (gl.getProgramParameter(o, gl.LINK_STATUS)) return 0
      return answer([gl.getProgramInfoLog(o), ...o.parts.map(s => gl.getShaderInfoLog(s))].join('\n') || 'no reason given', p, n)
    },
    gl_program_done: i => { const x = gl.getExtension('KHR_parallel_shader_compile'); return !x || gl.getProgramParameter(programs.all[i], x.COMPLETION_STATUS_KHR) ? 1 : 0 },
    gl_use: i => gl.useProgram(programs.all[i]),
    gl_uniform(i, p, n) { const at = gl.getUniformLocation(programs.all[i], text(p, n)); return at ? uniforms.push(at) - 1 : -1 },
    gl_block(i, p, n, slot) { const o = programs.all[i], at = gl.getUniformBlockIndex(o, text(p, n)); if (at !== gl.INVALID_INDEX) gl.uniformBlockBinding(o, at, slot) },
    gl_set_int: (at, v) => at < 0 || gl.uniform1i(uniforms[at], v),
    gl_set_vec4: (at, p, n) => at < 0 || gl.uniform4fv(uniforms[at], floats(p, n)),
    gl_set_mat4: (at, p, n) => at < 0 || gl.uniformMatrix4fv(uniforms[at], false, floats(p, n)),

    gl_buffer: () => buffers.put(gl.createBuffer()),
    gl_bind_buffer: (target, i) => gl.bindBuffer(target, buffers.all[i]),
    gl_bind_slot: (target, slot, i) => gl.bindBufferBase(target, slot, buffers.all[i]),
    gl_put_vertices: (target, p, n, usage) => gl.bufferData(target, bytes(p, n * 40), usage),
    gl_put_index: (target, p, n, usage) => gl.bufferData(target, words(p, n), usage),
    gl_put_floats: (target, p, n, usage) => gl.bufferData(target, floats(p, n), usage),
    gl_put_instances: (target, p, n, usage) => gl.bufferData(target, bytes(p, n * 80), usage),
    gl_put_particles: (target, p, n, usage) => gl.bufferData(target, bytes(p, n * 56), usage),
    gl_vertex_array: () => arrays.put(gl.createVertexArray()),
    gl_bind_vertex_array: i => gl.bindVertexArray(arrays.all[i]),
    gl_attrib(i, size, kind, normalized, stride, offset, divisor) {
      gl.enableVertexAttribArray(i)
      if (kind === gl.UNSIGNED_INT) gl.vertexAttribIPointer(i, size, kind, stride, offset)
      else gl.vertexAttribPointer(i, size, kind, !!normalized, stride, offset)
      gl.vertexAttribDivisor(i, divisor)
    },
    gl_attrib_rows(first, count, stride, offset) { for (let i = 0; i < count; i++) gl.vertexAttribPointer(first + i, 4, gl.FLOAT, false, stride, offset + i * 16) },
    gl_put_quads: (target, p, n, usage) => gl.bufferData(target, bytes(p, n * 120), usage),

    gl_texture: () => textures.put(gl.createTexture()),
    gl_bind_texture(unit, target, i) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, textures.all[i]) },
    gl_tex_storage: (target, levels, internal, w, h) => gl.texStorage2D(target, levels, internal, w, h),
    gl_tex_storage_3d: (target, levels, internal, w, h, d) => gl.texStorage3D(target, levels, internal, w, h, d),
    gl_tex_sub: (target, level, w, h, format, kind, p, n) => gl.texSubImage2D(target, level, 0, 0, w, h, format, kind, kind === gl.UNSIGNED_BYTE ? bytes(p, n) : new Uint32Array(bytes(p, n).slice().buffer)),
    gl_tex_sub_floats: (target, level, w, h, format, p, n) => gl.texSubImage2D(target, level, 0, 0, w, h, format, gl.FLOAT, floats(p, n)),
    gl_tex_set: (target, name, value) => gl.texParameteri(target, name, value),
    gl_mipmap: target => gl.generateMipmap(target),
    gl_pictures: () => decoding,
    async gl_tex_file(i, srgb, p, n) {
      const o = textures.all[i], file = new Blob([bytes(p, n).slice()])
      decoding++
      gl.bindTexture(gl.TEXTURE_2D, o)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]))
      const image = await createImageBitmap(file, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(e => console.error('a picture did not load:', e))
      decoding--
      if (!image || textures.all[i] !== o) return void image?.close()
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, o)
      gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.generateMipmap(gl.TEXTURE_2D)
      image.close()
    },

    gl_framebuffer: () => framebuffers.put(gl.createFramebuffer()),
    gl_bind_framebuffer: (target, i) => gl.bindFramebuffer(target, framebuffers.all[i]),
    gl_attach: (attachment, target, i, level) => gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, target, textures.all[i], level),
    gl_attach_layer: (attachment, i, level, layer) => gl.framebufferTextureLayer(gl.FRAMEBUFFER, attachment, textures.all[i], level, layer),
    gl_renderbuffer(samples, internal, w, h) { const o = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, o); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, internal, w, h); return renderbuffers.put(o) },
    gl_attach_renderbuffer: (attachment, i) => gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, renderbuffers.all[i]),
    gl_no_color() { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE) },
    gl_complete: () => gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE ? 1 : 0,
    gl_blit: (w, h, tw, th, mask, filter) => gl.blitFramebuffer(0, 0, w, h, 0, 0, tw, th, mask, filter),
    gl_invalidate: (target, attachment) => gl.invalidateFramebuffer(target, [attachment]),

    gl_enable: cap => gl.enable(cap),
    gl_disable: cap => gl.disable(cap),
    gl_depth_func: f => gl.depthFunc(f),
    gl_depth_mask: on => gl.depthMask(!!on),
    gl_blend: (src, dst) => gl.blendFunc(src, dst),
    gl_cull: face => gl.cullFace(face),
    gl_polygon_offset: (factor, units) => gl.polygonOffset(factor, units),
    gl_viewport: (x, y, w, h) => gl.viewport(x, y, w, h),
    gl_clear_color: (r, g, b, a) => gl.clearColor(r, g, b, a),
    gl_clear: mask => gl.clear(mask),
    gl_draw: (mode, count, first, instances) => gl.drawElementsInstanced(mode, count, gl.UNSIGNED_INT, first * 4, instances),
    gl_draw_arrays: (mode, first, count, instances) => gl.drawArraysInstanced(mode, first, count, instances),
    gl_delete(kind, i) {
      if (kind === 0) gl.deleteBuffer(buffers.drop(i))
      else if (kind === 1) gl.deleteTexture(textures.drop(i))
      else if (kind === 2) gl.deleteFramebuffer(framebuffers.drop(i))
      else if (kind === 3) gl.deleteRenderbuffer(renderbuffers.drop(i))
      else if (kind === 4) gl.deleteVertexArray(arrays.drop(i))
      else gl.deleteProgram(programs.drop(i))
    },
    gl_extension: (p, n) => gl.getExtension(text(p, n)) ? 1 : 0,
  }
}

// The page: files, socket, storage, address.
let socket = null
const kept = what => { try { return what() } catch { return null } }

function page(calls) {
  return {
    host_log: (p, n) => console.log(text(p, n)),
    host_now: () => performance.now(),
    async host_fetch(id, p, n) {
      const from = text(p, n)
      const file = await fetch(from).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null)
      lend(file ? new Uint8Array(file) : new Uint8Array(0), (q, m) => calls.asset(id, q, m))
    },
    host_connect() {
      socket?.close()
      const s = socket = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws')
      const tell = data => s === socket && lend(data, calls.net)
      s.binaryType = 'arraybuffer'
      s.onopen = () => tell(new Uint8Array([254]))
      s.onclose = e => tell(new Uint8Array([255, e.code & 255, e.code >> 8]))
      s.onmessage = e => e.data instanceof ArrayBuffer && tell(new Uint8Array(e.data))
    },
    host_close() { const s = socket; socket = null; s?.close(1000) },
    host_send: (p, n) => { if (socket?.readyState === 1) socket.send(bytes(p, n).slice()) },
    host_save: (kp, kn, vp, vn) => { kept(() => localStorage.setItem(text(kp, kn), text(vp, vn))) },
    host_load: (kp, kn, p, n) => answer(kept(() => localStorage.getItem(text(kp, kn))) ?? '', p, n),
    host_address: (p, n) => answer(location.pathname + location.search, p, n),
    host_language: (p, n) => answer(navigator.language ?? '', p, n),
    host_go: (p, n) => history.replaceState(null, '', text(p, n)),
    host_share(tp, tn, p, n) {
      const title = text(tp, tn), url = new URL(text(p, n), location.origin).href
      navigator.share ? navigator.share({ title, url }).catch(() => {}) : navigator.clipboard?.writeText(url).catch(() => {})
    },
  }
}

// ---- sound and input: owned by engine/src/{ui,sound,input} ----

// The bytes of an event, as `Input.event` in engine/src/input/input.blood reads them: four small numbers, then floats.
const event = (kind, a, b, ...numbers) => { const d = new DataView(new ArrayBuffer(4 + numbers.length * 4)); d.setUint8(0, kind); d.setUint8(1, a); d.setUint8(2, b); numbers.forEach((n, i) => d.setFloat32(4 + i * 4, n, true)); return new Uint8Array(d.buffer) }
const withWord = (e, n) => { new DataView(e.buffer).setUint32(4, n, true); return e }
const words8 = (kind, a, s) => new Uint8Array([kind, a, ...toUtf8.encode(s)])

// Answers for the `host_*` lines in the same section of host.blood.
function senses(canvas, calls) {
  const send = data => lend(data, calls.event)
  let audio = null, node = null, waiting = [], field = null, awake = false, tilting = false, lock = null
  const stayAwake = () => {
    if (!awake) { lock?.release().catch(() => {}); lock = null }
    else if (!document.hidden && (!lock || lock.released)) navigator.wakeLock?.request('screen').then(l => { if (awake) lock = l; else l.release() }).catch(() => {})
  }
  // The mixer asks for a song by its number. It gets the samples in small pieces, so that nothing has to wait for them.
  // One song after the other: pieces of two would mix. A song that is not wanted any more when its turn comes is left out.
  let latest = -1, songs = Promise.resolve()
  const music = async song => {
    try {
      const got = await fetch(`packs/music-${song}.m4a`)
      if (!got.ok) throw got.status
      const all = await audio.decodeAudioData(await got.arrayBuffer()), total = all.length
      const left = all.getChannelData(0), right = all.getChannelData(all.numberOfChannels > 1 ? 1 : 0)
      for (let at = 0; at < total; at += 8192) {
        const n = Math.min(8192, total - at), piece = new Float32Array(n * 2)
        for (let i = 0; i < n; i++) { piece[i * 2] = left[at + i]; piece[i * 2 + 1] = right[at + i] }
        node.port.postMessage({ song, total, piece }, [piece.buffer])
        if (at % 32768 === 0) await new Promise(r => setTimeout(r, 4))
      }
    } catch (e) {
      console.error('no music:', e)
      // The line may be back in a moment.
      setTimeout(() => { if (song === latest) songs = songs.then(() => song === latest && music(song)) }, 6000)
    }
  }
  document.addEventListener('visibilitychange', () => { document.hidden ? audio?.suspend() : audio?.resume(); stayAwake() })
  for (const e of ['touchend', 'click', 'keydown']) addEventListener(e, () => audio && audio.state !== 'running' && audio.resume(), true)
  return {
    host_sound_start() {
      if (audio) return void (audio.state === 'running' || audio.resume())
      try { audio = new AudioContext({ latencyHint: 'interactive' }) } catch { return }
      // Without https there is no worklet, and the game goes on without sound.
      if (!audio.audioWorklet) return console.error('no sound: this page needs https')
      audio.resume()
      Promise.all([fetch('race.wasm').then(r => r.arrayBuffer()), audio.audioWorklet.addModule(import.meta.url)]).then(([file]) => {
        node = new AudioWorkletNode(audio, 'sound', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { file } })
        node.connect(audio.destination)
        node.port.onmessage = e => { latest = e.data; songs = songs.then(() => e.data === latest && music(e.data)) }
        waiting.forEach(b => node.port.postMessage(b))
        waiting = null
        fetch('packs/sounds.pack').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(pack => node.port.postMessage({ pack }, [pack])).catch(e => console.error('no sounds:', e))
      }).catch(e => console.error('no sound:', e))
    },
    host_sound(p, n) { if (node) node.port.postMessage(bytes(p, n).slice()); else if (audio && waiting.length < 999) waiting.push(bytes(p, n).slice()) },
    host_buzz: ms => { navigator.vibrate?.(ms) },
    async host_tilt() {
      const said = await Promise.resolve(globalThis.DeviceOrientationEvent?.requestPermission?.() ?? 'granted').catch(() => 'denied')
      if (said !== 'granted' || tilting) return
      tilting = true
      addEventListener('deviceorientation', e => e.gamma === null || send(event(4, 0, 0, e.beta, e.gamma, screen.orientation?.angle ?? globalThis.orientation ?? 0)))
    },
    host_awake(on) { awake = !!on; stayAwake() },
    host_fullscreen(on) {
      if (!on) return void (document.fullscreenElement && document.exitFullscreen().catch(() => {}))
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation.lock?.('landscape')).catch(() => {})
    },
    host_copy: (p, n) => { navigator.clipboard?.writeText(text(p, n)).catch(() => {}) },
    host_type(p, n, longest) {
      const old = field
      field = null
      old?.remove()
      const f = field = document.createElement('input')
      Object.assign(f, { value: text(p, n), maxLength: longest, autocomplete: 'off', spellcheck: false, enterKeyHint: 'done', ariaLabel: 'Text' })
      f.style.cssText = 'position:fixed;left:0;top:40%;width:100%;opacity:0;font-size:16px;pointer-events:none'
      f.oninput = () => send(words8(9, 0, f.value))
      f.onkeydown = e => { if (e.key === 'Enter') send(words8(9, 1, f.value)) }
      f.onblur = () => { if (f === field) send(words8(9, 1, f.value)) }
      document.body.append(f)
      f.focus()
    },
    host_type_end() { const f = field; field = null; f?.remove(); canvas.focus() },
  }
}

// Forwards raw events: `send(Uint8Array)` hands one to `Input.event`.
function listen(canvas, send) {
  const key = kind => e => {
    // Letting go always counts, or a key could stay down for ever.
    if (kind === 1 && (e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'INPUT')) return
    if (kind === 1 && /^(Arrow|Space|Backspace)/.test(e.code)) e.preventDefault()
    send(words8(kind, e.repeat ? 1 : 0, e.code))
  }
  addEventListener('keydown', key(1))
  addEventListener('keyup', key(2))
  // While Cmd is down, macOS keeps the key-up of every other key to itself. So when Cmd goes up, nothing stays pressed.
  addEventListener('keyup', e => /^Meta/.test(e.code) && leave())

  const finger = phase => e => { if (phase !== 1 || e.buttons) send(withWord(event(3, phase, e.pointerType === 'mouse' ? 0 : 1, 0, e.clientX, e.clientY), e.pointerId)) }
  canvas.addEventListener('pointerdown', e => { if (e.button === 0) { canvas.setPointerCapture(e.pointerId); finger(0)(e) } })
  canvas.addEventListener('pointermove', finger(1))
  canvas.addEventListener('pointerup', finger(2))
  canvas.addEventListener('pointercancel', finger(3))
  canvas.addEventListener('contextmenu', e => e.preventDefault())
  // The mouse press a phone makes up after a tap would take the focus from the text field of `host_type`.
  canvas.addEventListener('mousedown', e => e.preventDefault())
  canvas.addEventListener('wheel', e => send(event(7, 0, 0, e.deltaY * (e.deltaMode ? 16 : 1))), { passive: true })

  const leave = () => send(event(6, 0, 0))
  addEventListener('blur', leave)
  document.addEventListener('visibilitychange', () => document.hidden && leave())

  const edges = document.body.appendChild(document.createElement('i'))
  edges.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  const page = () => { const s = getComputedStyle(edges); send(event(8, 0, 0, canvas.clientWidth, canvas.clientHeight, ...[s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat))) }
  new ResizeObserver(page).observe(canvas)
  addEventListener('orientationchange', page)
  page()

  let polling = false
  const poll = () => {
    const g = [...navigator.getGamepads()].find(g => g?.connected)
    polling = !!g
    if (!g) return send(withWord(event(5, 0, 0, 0, 0, 0, 0, 0), 0))
    send(withWord(event(5, 1, 0, 0, g.axes[0] ?? 0, g.axes[1] ?? 0, g.buttons[6]?.value ?? 0, g.buttons[7]?.value ?? 0), g.buttons.reduce((n, b, i) => i < 17 && b.pressed ? n | 1 << i : n, 0)))
    requestAnimationFrame(poll)
  }
  addEventListener('gamepadconnected', () => { if (!polling) poll() })
}

// Inside the AudioWorklet this file is only this: the same program again, with nothing but its sound functions used.
if (globalThis.registerProcessor) registerProcessor('sound', class extends AudioWorkletProcessor {
  constructor({ processorOptions: { file } }) {
    super()
    wasm = new WebAssembly.Instance(new WebAssembly.Module(file), { env: new Proxy({}, { get: () => () => 0 }) }).exports
    wasm.__wasm_call_ctors?.()
    this.mixer = wasm.sound_open(sampleRate)
    this.out = wasm.blood_alloc(2048 * 4, 16) >>> 0
    this.asked = -1
    this.port.onmessage = ({ data }) => {
      if (data.pack) lend(new Uint8Array(data.pack), (p, n) => wasm.sound_load?.(this.mixer, p, n))
      else if (data.piece) lend(new Uint8Array(data.piece.buffer), (p, n) => wasm.sound_music?.(this.mixer, data.song, data.total, p, n / 4))
      else lend(data, (p, n) => wasm.sound_command(this.mixer, p, n))
      const song = wasm.sound_wants?.(this.mixer) ?? -1
      if (song !== this.asked && song >= 0) this.port.postMessage(song)
      this.asked = song
    }
  }
  process(_, [[left, right]]) {
    wasm.sound_render(this.mixer, this.out, left.length * 2)
    const all = floats(this.out, left.length * 2)
    for (let i = 0; i < left.length; i++) { left[i] = all[i * 2]; right[i] = all[i * 2 + 1] }
    return true
  }
})

// ---- end of sound and input ----

// Loads `file` and runs the program whose exports start with `prefix` ("race_") on the canvas. `broken` hears of it when the program stops.
export async function run(canvas, file, prefix, broken = console.error) {
  const gl = canvas.getContext('webgl2', { alpha: false, depth: false, stencil: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
  if (!gl) throw new Error('no WebGL2')
  // A phone may take the graphics card away in the background. The server keeps the seat, so start again.
  canvas.addEventListener('webglcontextlost', e => e.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => location.reload())
  let handle = 0n
  const call = name => (...a) => handle && wasm[prefix + name]?.(handle, ...a)
  const calls = { asset: call('asset'), net: call('net'), event: call('event') }
  const env = { ...drawing(gl), ...page(calls), ...senses(canvas, calls) }
  const got = fetch(file)
  const { instance } = await WebAssembly.instantiateStreaming(got, { env }).catch(async () => WebAssembly.instantiate(await (await fetch(file)).arrayBuffer(), { env }))
  wasm = instance.exports
  wasm.__wasm_call_ctors?.()

  const size = () => {
    const dpr = Math.min(devicePixelRatio || 1, 3)
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight)
    const cw = Math.round(w * dpr), ch = Math.round(h * dpr)
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch }
    return [w, h, dpr]
  }
  handle = wasm[prefix + 'open'](...size())
  const resize = () => call('resize')(...size())
  new ResizeObserver(resize).observe(canvas)
  addEventListener('orientationchange', resize)
  listen(canvas, data => lend(data, calls.event))
  const frame = ms => { try { wasm[prefix + 'frame'](handle, ms) } catch (e) { return broken(e) } requestAnimationFrame(frame) }
  requestAnimationFrame(frame)
  return { wasm, gl, handle }
}
