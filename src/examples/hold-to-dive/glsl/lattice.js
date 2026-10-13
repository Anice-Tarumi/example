/**
 * ページの裏の格子と星。どちらも加算で描き、深さで霧に沈める。
 *
 * 格子は全部光らせると壁になって奥行きが消える。**光る所を絞る。** 漂う
 * セルノイズの近くと、奥へ流れていく帯の上だけ明るくし、残りは薄く残す。
 */

export const latticeVertexShader = /* glsl */`
  varying vec3 vWorld;
  varying float vDepth;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mv = viewMatrix * world;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

export const latticeFragmentShader = /* glsl */`
  uniform float uTime;
  uniform float uSpread;
  uniform float uAlpha;
  uniform float uGold;
  uniform vec3 uColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vWorld;
  varying float vDepth;

  vec2 rand2(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }

  // 漂う点までの最短距離。2x2 だけ見る（線の上なので精度は要らない）
  float cells(vec2 x) {
    vec2 i = floor(x);
    vec2 f = fract(x);
    float m = 1.0;
    for (int y = 0; y <= 1; y++) {
      for (int k = 0; k <= 1; k++) {
        vec2 b = vec2(float(k), float(y));
        vec2 r = rand2(i + b);
        vec2 pt = 0.5 + 0.5 * sin(uTime * 1.6 + 6.2831 * r);
        m = min(m, length(b - f + pt));
      }
    }
    return m;
  }

  void main() {
    float fog = smoothstep(uFogNear, uFogFar, vDepth);
    float base = mix(0.25, 0.6, uSpread) * uAlpha * (1.0 - fog);
    if (base < 0.01) discard;

    float c = cells(vWorld.xy * 0.004 + vWorld.z * 0.0015);
    float spots = exp(-c * c * 22.0);
    // 奥へ流れていく帯
    float travel = pow(0.5 + 0.5 * sin(vWorld.z * 0.011 + uTime * 2.6), 8.0);
    // 絞りは早めに効かせる。全部が均一に光る時間が長いと、途中が檻に見える
    float glow = mix(1.0, 0.08 + max(spots, travel * 0.7), smoothstep(0.0, 0.45, uSpread));

    vec3 col = mix(uColor, vec3(1.0, 0.88, 0.5), uGold);
    float a = base * glow;
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);

    #include <colorspace_fragment>
  }
`

export const starVertexShader = /* glsl */`
  attribute float aSize;
  attribute float aSeed;
  uniform float uTime;
  uniform float uScale;
  varying float vSeed;
  varying float vTwinkle;
  varying float vDepth;

  void main() {
    vSeed = aSeed;
    vTwinkle = 0.55 + 0.45 * sin(uTime * (1.5 + aSeed * 3.0) + aSeed * 40.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_PointSize = clamp(aSize * uScale / max(vDepth, 1.0), 1.0, 64.0);
    gl_Position = projectionMatrix * mv;
  }
`

export const starFragmentShader = /* glsl */`
  uniform float uAlpha;
  uniform float uFogNear;
  uniform float uFogFar;
  varying float vSeed;
  varying float vTwinkle;
  varying float vDepth;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    float core = exp(-r * r * 9.0);
    // 一部だけ十字に光らせる。全部に付けるとうるさい
    float flare = step(0.86, vSeed) * (exp(-abs(p.x) * 26.0) + exp(-abs(p.y) * 26.0)) * (1.0 - r);
    float fog = smoothstep(uFogNear, uFogFar, vDepth);
    float a = (core + flare * 0.8) * vTwinkle * uAlpha * (1.0 - fog);
    if (a < 0.005) discard;
    gl_FragColor = vec4(vec3(1.0), a);

    #include <colorspace_fragment>
  }
`
