/*
 * Pixel-art picture for a three.js scene: drawn small, outlined from depth and normals, a low-res glow,
 * then every pixel snapped to a palette with an ordered dither.
 *
 * Ported (via TypeScript, now plain JS) from src/pixel.js of "Pixel Art Lightning Farm"
 * https://github.com/iamtechartist/pixel-art-lightning-farm
 * MIT License, Copyright (c) 2026 Techartist. See ./LICENSE-pixel-pipeline.txt.
 *
 * Layers: 0 = solids with crease lines, 2 = solids drawn flat in the normal pass (busy scanned surfaces: silhouettes only),
 * 3 = lit but drawn after the outlines (grass), 1 = unlit effects drawn last (mist, fireflies),
 * 4 = unlit effects drawn after the glow is taken, so they stay bright without glowing (added for this piece).
 */
import { AlwaysDepth, BufferGeometry, Color, DepthTexture, DoubleSide, Float32BufferAttribute, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Mesh, MeshBasicMaterial, MeshNormalMaterial, NearestFilter, OrthographicCamera, Scene, ShaderMaterial, SRGBColorSpace, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget, } from 'three'

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`

const OUTLINE_FS = /* glsl */ `
uniform sampler2D tColor, tDepth, tNormal;
uniform vec2 uTexel; uniform float uRange;
varying vec2 vUv;
float ld(vec2 uv){ return texture2D(tDepth, uv).r * uRange; }
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  float d = ld(vUv);
  vec3 n = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
  float de = 0.0;
  // the line goes on the far side of an edge, so thin things keep their own colour
  de = max(de, d - ld(vUv + vec2( uTexel.x, 0.0)));
  de = max(de, d - ld(vUv + vec2(-uTexel.x, 0.0)));
  de = max(de, d - ld(vUv + vec2(0.0,  uTexel.y)));
  de = max(de, d - ld(vUv + vec2(0.0, -uTexel.y)));
  float sil = step(uSil, de) * uSilOn;
  float ne = 0.0;
  vec2 o1 = vec2(-uTexel.x, 0.0), o2 = vec2(0.0, uTexel.y);
  float d1 = ld(vUv + o1), d2 = ld(vUv + o2);
  if (abs(d1 - d) < uSil * 0.7) ne = max(ne, 1.0 - dot(n, texture2D(tNormal, vUv + o1).xyz * 2.0 - 1.0));
  if (abs(d2 - d) < uSil * 0.7) ne = max(ne, 1.0 - dot(n, texture2D(tNormal, vUv + o2).xyz * 2.0 - 1.0));
  float crease = step(0.4, ne) * (1.0 - sil) * uCreaseOn;
  float lum = max(c.r, max(c.g, c.b));
  float keep = 1.0 - smoothstep(1.2, 2.4, lum);
  vec3 col = mix(c, c * vec3(0.22, 0.18, 0.34), sil * keep);
  col = mix(col, col * vec3(0.55, 0.5, 0.65), crease * keep);
  gl_FragColor = vec4(col, 1.0);
  gl_FragDepth = texture2D(tDepth, vUv).r;
}`

const BRIGHT_FS = /* glsl */ `
uniform sampler2D tColor; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(0.75, 1.7, m), 1.0);
}`

const BLUR_FS = /* glsl */ `
uniform sampler2D tColor; uniform vec2 uDir; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb * 0.227;
  c += (texture2D(tColor, vUv + uDir * 1.385).rgb + texture2D(tColor, vUv - uDir * 1.385).rgb) * 0.316;
  c += (texture2D(tColor, vUv + uDir * 3.231).rgb + texture2D(tColor, vUv - uDir * 3.231).rgb) * 0.0703;
  gl_FragColor = vec4(c, 1.0);
}`

const finalFS = (n) => /* glsl */ `
uniform sampler2D tColor, tBloom;
uniform vec3 uPal[${n}];
uniform float uBloom, uExposure, uDither, uRaw, uSat;
uniform vec2 uGlowAt; uniform float uGlowAmt; uniform vec3 uGlowCol;
varying vec2 vUv;
float bayer(vec2 p){
  int x = int(mod(p.x, 4.0)), y = int(mod(p.y, 4.0));
  float m[16] = float[16](0.,8.,2.,10., 12.,4.,14.,6., 3.,11.,1.,9., 15.,7.,13.,5.);
  return (m[x + y * 4] + 0.5) / 16.0;
}
void main(){
  vec3 c = texture2D(tColor, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
  // a faint pool of sky light behind the island, so it is not cut out of flat black
  vec2 g = (vUv - uGlowAt) * vec2(1.0, 1.35);
  c += uGlowCol * uGlowAmt * smoothstep(0.55, 0.0, length(g));
  c = 1.0 - exp(-c * uExposure);
  c = pow(c, vec3(1.0 / 2.2));
  c = clamp(mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, uSat), 0.0, 1.0);
  if (uRaw > 0.5) { gl_FragColor = vec4(c, 1.0); return; }
  float d1 = 1e9, d2 = 1e9; vec3 c1 = uPal[0], c2 = uPal[0];
  for (int i = 0; i < ${n}; i++) {
  vec3 dv = (c - uPal[i]) * vec3(0.9, 1.2, 0.8);
  float d = dot(dv, dv);
  if (d < d1) { d2 = d1; c2 = c1; d1 = d; c1 = uPal[i]; }
  else if (d < d2) { d2 = d; c2 = uPal[i]; }
  }
  float a = sqrt(d1), b = sqrt(d2);
  float t = a / (a + b + 1e-6);
  float amt = smoothstep(0.33, 0.5, t) * 0.5 * uDither;
  gl_FragColor = vec4(bayer(gl_FragCoord.xy) < amt ? c2 : c1, 1.0);
}`

export class PixelPipeline {
  bg = new Color(0x101228)
  outline
  final
  r
  quad
  qs = new Scene()
  qc = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  normalMat = new MeshNormalMaterial({ side: DoubleSide })
  flatMat = new MeshBasicMaterial({ color: new Color().setRGB(0.5, 0.5, 1.0, LinearSRGBColorSpace), side: DoubleSide })
  bright
  blur
  rtScene
  rtNormal
  rtComp
  rtB1
  rtB2

  constructor(renderer, palette) {
    this.r = renderer
    const tri = new BufferGeometry()
    tri.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    tri.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2))
    this.quad = new Mesh(tri)
    this.quad.frustumCulled = false
    this.qs.add(this.quad)
    const sm = (fs, uniforms, extra = {}) => Object.assign(new ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false }), extra)
    this.outline = sm(OUTLINE_FS.replace('uniform float uRange;', 'uniform float uRange; uniform float uSil, uSilOn, uCreaseOn;'), { tColor: { value: null }, tDepth: { value: null }, tNormal: { value: null }, uTexel: { value: new Vector2() }, uRange: { value: 100 }, uSil: { value: 0.42 }, uSilOn: { value: 1 }, uCreaseOn: { value: 1 } }, { depthTest: true, depthWrite: true, depthFunc: AlwaysDepth })
    this.bright = sm(BRIGHT_FS, { tColor: { value: null } })
    this.blur = sm(BLUR_FS, { tColor: { value: null }, uDir: { value: new Vector2() } })
    const pal = palette.map((h) => {
      const s = new Color().setStyle(h, SRGBColorSpace).convertLinearToSRGB()
      return new Vector3(s.r, s.g, s.b)
    })
    this.final = sm(finalFS(pal.length), {
      tColor: { value: null },
      tBloom: { value: null },
      uPal: { value: pal },
      uBloom: { value: 0.55 },
      uExposure: { value: 1.35 },
      uDither: { value: 1.0 },
      uRaw: { value: 0 },
      uSat: { value: 1.25 },
      uGlowAt: { value: new Vector2(0.5, 0.62) },
      uGlowAmt: { value: 0.0 },
      uGlowCol: { value: new Color(0.05, 0.03, 0.14) },
    })
    this.setSize(8, 8)
  }

  setSize(w, h) {
    for (const t of [this.rtScene, this.rtNormal, this.rtComp, this.rtB1, this.rtB2])
      t?.dispose();
    const mk = (W, H, depth, filter) => {
      const t = new WebGLRenderTarget(W, H, { type: HalfFloatType, minFilter: filter, magFilter: filter, depthBuffer: depth, generateMipmaps: false })
      if (depth)
        t.depthTexture = new DepthTexture(W, H, UnsignedIntType)
      return t
    }
    this.rtScene = mk(w, h, true, NearestFilter)
    this.rtNormal = mk(w, h, true, NearestFilter)
    this.rtComp = mk(w, h, true, NearestFilter)
    const bw = Math.ceil(w / 2), bh = Math.ceil(h / 2)
    this.rtB1 = mk(bw, bh, false, LinearFilter)
    this.rtB2 = mk(bw, bh, false, LinearFilter)
    this.outline.uniforms.uTexel.value.set(1 / w, 1 / h)
  }

  pass(mat, target) {
    this.quad.material = mat
    this.r.setRenderTarget(target)
    this.r.render(this.qs, this.qc)
  }

  render(scene, camera) {
    const r = this.r
    r.shadowMap.needsUpdate = true
    // 1. solids, lit
    camera.layers.set(0)
    camera.layers.enable(2)
    r.setRenderTarget(this.rtScene)
    r.setClearColor(this.bg, 1)
    r.clear()
    r.render(scene, camera)
    // 2. their normals (layer 2 flat, so busy scanned surfaces get no crease lines)
    const bgWas = scene.background
    camera.layers.set(0)
    scene.overrideMaterial = this.normalMat
    r.setRenderTarget(this.rtNormal)
    r.setClearColor(0x8080ff, 1)
    r.clear()
    r.render(scene, camera)
    camera.layers.set(2)
    scene.overrideMaterial = this.flatMat
    r.render(scene, camera)
    scene.overrideMaterial = null
    scene.background = bgWas
    // 3. outlines; depth carried across so effects can hide behind things
    const o = this.outline.uniforms
    o.tColor.value = this.rtScene.texture
    o.tDepth.value = this.rtScene.depthTexture
    o.tNormal.value = this.rtNormal.texture
    o.uRange.value = camera.far - camera.near
    r.setRenderTarget(this.rtComp)
    r.clear()
    this.pass(this.outline, this.rtComp)
    // 4. lit but unlined (layer 3), then unlit effects (layer 1)
    r.setRenderTarget(this.rtComp)
    camera.layers.set(3)
    r.render(scene, camera)
    camera.layers.set(1)
    r.render(scene, camera)
    camera.layers.set(0)
    // 5. glow
    this.bright.uniforms.tColor.value = this.rtComp.texture
    this.pass(this.bright, this.rtB1)
    const tx = 1 / this.rtB1.width, ty = 1 / this.rtB1.height
    for (const k of [1, 1.7]) {
      this.blur.uniforms.tColor.value = this.rtB1.texture
      this.blur.uniforms.uDir.value.set(tx * k, 0)
      this.pass(this.blur, this.rtB2)
      this.blur.uniforms.tColor.value = this.rtB2.texture
      this.blur.uniforms.uDir.value.set(0, ty * k)
      this.pass(this.blur, this.rtB1)
    }
    // 5b. unlit effects that should not glow (layer 4): drawn after the glow was taken, still snapped to the palette
    camera.layers.set(4)
    r.setRenderTarget(this.rtComp)
    r.render(scene, camera)
    camera.layers.set(0)
    // 6. palette
    this.final.uniforms.tColor.value = this.rtComp.texture
    this.final.uniforms.tBloom.value = this.rtB1.texture
    this.pass(this.final, null)
    // pointer raycasting and other passes expect every layer back on
    camera.layers.enableAll()
  }
}
