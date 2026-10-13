/**
 * 最終合成。裏の空間を描いた FBO を、窓の形にくり抜いて DOM の上へ出す。
 *
 * 1. レンズ … 樽型の歪み・端の放射ブラー・色収差・周辺減光。潜り始めと窓が
 *    開く途中だけ強く出る（pulse）。潜り切ったら歪みは引く
 * 2. 電気 … 窓より少し内側を走る波面。画面の輪郭（輝度の勾配）がその帯に
 *    触れた所だけ光る。平らな所は光らないので、格子と板の縁だけが走る
 * 3. 窓 … 押した点からの距離を角度方向の fbm で揺らした円。外は α = 0 で
 *    下の DOM がそのまま見える
 *
 * 出力は乗算済み α。キャンバスは `premultipliedAlpha: true`（three の既定）。
 */

export const compositeVertexShader = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

export const compositeFragmentShader = /* glsl */`
  uniform sampler2D tScene;
  uniform vec2 uResolution;
  uniform float uSpread;
  uniform float uReveal;
  uniform float uEntering;
  uniform float uTime;
  uniform vec2 uOrigin;   // 窓の中心（uv）
  uniform float uFar;     // 中心から一番遠い隅まで（縦 = 1 の単位）
  uniform float uSoftness;
  uniform float uWobble;
  uniform float uElectric;
  uniform float uBand;
  uniform vec3 uEdgeColor;
  uniform vec3 uSweepColor;
  uniform float uChroma;
  uniform float uBlur;
  uniform float uWarp;
  uniform float uVignette;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) { v += a * noise(p); p *= 2.0; a *= 0.5; }
    return v;
  }

  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  float crossEdge(vec2 uv, vec2 t) {
    float u = luma(texture2D(tScene, uv + vec2(0.0, t.y)).rgb);
    float d = luma(texture2D(tScene, uv - vec2(0.0, t.y)).rgb);
    float r = luma(texture2D(tScene, uv + vec2(t.x, 0.0)).rgb);
    float l = luma(texture2D(tScene, uv - vec2(t.x, 0.0)).rgb);
    return length(vec2(r - l, u - d));
  }

  const int SAMPLES = 8;

  vec3 lens(vec2 uv, float pulse) {
    vec2 delta = uv - 0.5;
    float r = length(delta * 2.0);
    float w = uWarp * pulse;
    vec2 wuv = 0.5 + delta * (1.0 - w * (dot(delta, delta) * 4.0 + 0.15));

    float blur = smoothstep(0.7, 1.0, r) * uBlur * uSpread;
    float ca = uChroma * pulse * r;
    vec2 cdir = r > 1e-4 ? normalize(delta) * ca : vec2(0.0);

    vec3 acc = vec3(0.0);
    for (int i = 0; i < SAMPLES; i++) {
      float t = float(i) / float(SAMPLES - 1);
      vec2 s = wuv + delta * blur * t;
      acc.r += texture2D(tScene, s + cdir).r;
      acc.g += texture2D(tScene, s).g;
      acc.b += texture2D(tScene, s - cdir).b;
    }
    vec3 col = acc / float(SAMPLES);
    return col * (1.0 - smoothstep(0.7, 1.0, r) * uVignette * uSpread);
  }

  void main() {
    float aspect = uResolution.x / uResolution.y;
    float pulseS = smoothstep(0.0, 0.35, uSpread) * (1.0 - smoothstep(0.45, 0.95, uSpread));
    float pulseR = smoothstep(0.0, 0.4, uReveal) * (1.0 - smoothstep(0.7, 1.0, uReveal));
    vec3 col = lens(vUv, max(pulseS, pulseR));

    // 押した点からの距離。角度で揺らす（atan を cos / sin に戻して継ぎ目を消す）
    vec2 p = (vUv - uOrigin) * vec2(aspect, 1.0);
    float dist0 = length(p);
    float ang = atan(p.y, p.x);
    float n = fbm(vec2(cos(ang), sin(ang)) * 1.8 + vec2(dist0 * 3.0, uTime * 1.7));
    float dist = dist0 + (n - 0.5) * uWobble;

    // --- 電気の波面。入りは spread のまま、戻りは 3 乗で中心へ畳む ---
    float prog = uEntering > 0.5 ? uSpread : 1.0 - uSpread;
    float wipe = uEntering > 0.5 ? uSpread : uSpread * uSpread * uSpread;
    float front = wipe * (uFar + 0.4);
    float band = exp(-pow(dist - front, 2.0) / max(uBand * uBand * 0.15, 1e-5));
    float strength = exp(-pow(prog - 0.35, 2.0) / 0.08) * (1.0 - smoothstep(0.6, 0.9, prog));
    strength *= mix(wipe, 1.0, uEntering) * uElectric;

    if (strength > 0.001) {
      vec2 px = 1.0 / uResolution;
      float edge = max(crossEdge(vUv, px), crossEdge(vUv, px * 2.0));
      edge = smoothstep(0.005, 0.04, edge);
      float inside = 1.0 - smoothstep(front - 0.4, front, dist);
      float crackle = 0.5 + 0.5 * fbm(vUv * 12.0 + uTime * 2.0);
      float behind = edge * inside * (1.0 - smoothstep(front - 0.35, front - 0.05, dist)) * 1.0;
      float hot = edge * inside * band * crackle * (14.0 + 5.0 * sin(uTime * 8.0 + dist * 25.0));
      float ring = band * crackle * (1.0 + 0.5 * sin(uTime * 6.0 + dist * 20.0));
      /*
       * 明るい所では光を絞る。潜り始めはまだ背景が白く、加算した光が飽和して
       * 白い雲になる。暗くなった所でだけ光が線として見える。
       */
      float dark = 1.0 - smoothstep(0.25, 0.9, luma(col));
      col += (uEdgeColor * behind + vec3(hot) + uSweepColor * ring) * strength * mix(0.25, 1.0, dark);
    }

    // --- 窓。開き切ったら隅まで確実に 1 にする ---
    float radius = uReveal * (uFar + uWobble + uSoftness);
    float mask = uReveal >= 1.0 ? 1.0 : 1.0 - smoothstep(radius - uSoftness, radius, dist);

    gl_FragColor = vec4(min(col, vec3(4.0)), 1.0);
    #include <colorspace_fragment>
    gl_FragColor = vec4(clamp(gl_FragColor.rgb, 0.0, 1.0) * mask, mask);
  }
`
