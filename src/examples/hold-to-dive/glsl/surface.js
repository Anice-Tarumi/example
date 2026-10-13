/**
 * ページから写した板（作品カード・見出しの行）。
 *
 * 1×1 の平面を実寸へ拡大して置く。角丸は SDF を **px 単位で**取る。拡大前の
 * uv で取ると、横長の板だけ角が楕円に潰れる。
 *
 * `SLICE` を定義すると、板の後ろへ重ねる残像（スライス）になる。同じ絵を薄く
 * 何枚も奥へ並べて、平らな板を押し出した塊に見せる。加算で描く。
 */

const common = /* glsl */`
  float sdRound(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
`

export const surfaceVertexShader = /* glsl */`
  uniform vec2 uSize;
  varying vec2 vUv;
  varying float vDepth;

  #ifdef SLICE
    attribute float aLayer;
    uniform float uGap;
    varying float vLayer;
  #endif

  void main() {
    vUv = uv;
    vec3 p = position;
    p.xy *= uSize;
    #ifdef SLICE
      vLayer = aLayer;
      p.z -= (aLayer + 1.0) * uGap;
    #endif
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

export const cardFragmentShader = /* glsl */`
  uniform sampler2D uMap;
  uniform vec2 uSize;
  uniform float uRadius;
  uniform float uGlow;
  uniform vec3 uRim;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec2 vUv;
  varying float vDepth;

  #ifdef SLICE
    uniform float uCount;
    uniform float uAmount;
    varying float vLayer;
  #endif

  ${common}

  void main() {
    vec2 p = (vUv - 0.5) * uSize;
    float d = sdRound(p, uSize * 0.5, uRadius);
    float aa = max(fwidth(d), 1e-3);
    float inside = 1.0 - smoothstep(-aa, aa, d);
    // 縁の内側 1.25px に細い線。潜るほど光る
    float rim = 1.0 - smoothstep(0.0, aa * 1.5 + 1.25, abs(d + 1.25));
    float fog = smoothstep(uFogNear, uFogFar, vDepth);
    vec3 tex = texture2D(uMap, vUv).rgb;

    #ifdef SLICE
      float fade = 1.0 - (vLayer + 1.0) / (uCount + 1.0);
      vec3 col = (tex * inside * 0.16 + uRim * rim * 0.7) * fade * uAmount * (1.0 - fog);
      gl_FragColor = vec4(col, 1.0);
    #else
      if (inside <= 0.001) discard;
      vec3 col = tex + uRim * rim * uGlow;
      col = mix(col, uFogColor, fog);
      gl_FragColor = vec4(col, inside);
    #endif

    #include <colorspace_fragment>
  }
`

/** 見出しの行。canvas の文字の α だけを使い、色は uniform で塗る */
export const typeFragmentShader = /* glsl */`
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec2 vUv;
  varying float vDepth;

  #ifdef SLICE
    uniform float uCount;
    uniform float uAmount;
    varying float vLayer;
  #endif

  void main() {
    float a = texture2D(uMap, vUv).a;
    float fog = smoothstep(uFogNear, uFogFar, vDepth);

    #ifdef SLICE
      float fade = 1.0 - (vLayer + 1.0) / (uCount + 1.0);
      gl_FragColor = vec4(uColor * a * fade * uAmount * (1.0 - fog), 1.0);
    #else
      if (a < 0.004) discard;
      gl_FragColor = vec4(mix(uColor, uFogColor, fog), a);
    #endif

    #include <colorspace_fragment>
  }
`

/**
 * 本文とボタンの骨組み。1 本 = 1 インスタンス。
 *
 * 行の矩形は文字の content area なので、そのまま塗ると字面より太い。本文は
 * 高さを 56% に絞った棒にする。浅いうちは墨の棒、深くなると光る輪郭線に変わる。
 */
export const skeletonVertexShader = /* glsl */`
  attribute vec4 aShape;  // w, h, 角丸（負なら棒）, 塗り
  attribute float aGlow;  // その要素の潜り具合
  varying vec2 vUv;
  varying vec4 vShape;
  varying float vGlow;
  varying float vDepth;

  void main() {
    vUv = uv;
    vShape = aShape;
    vGlow = aGlow;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

export const skeletonFragmentShader = /* glsl */`
  uniform vec3 uInk;
  uniform vec3 uGlowColor;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec2 vUv;
  varying vec4 vShape;
  varying float vGlow;
  varying float vDepth;

  ${common}

  void main() {
    vec2 size = vShape.xy;
    vec2 p = (vUv - 0.5) * size;
    vec2 b = size * 0.5;
    float r = vShape.z;
    float ink = 0.92;
    if (r < 0.0) {
      b.y *= 0.56;
      r = b.y;
      ink = 0.5;
    }
    float d = sdRound(p, b, r);
    float aa = max(fwidth(d), 1e-3);
    float inside = 1.0 - smoothstep(-aa, aa, d);
    float line = 1.0 - smoothstep(0.0, aa + 0.9, abs(d + 0.6));

    float g = vGlow;
    float fillA = inside * vShape.w * mix(ink, 0.1, smoothstep(0.0, 0.6, g));
    float lineA = line * smoothstep(0.1, 0.7, g);
    vec3 col = mix(uInk, uGlowColor, smoothstep(0.0, 0.5, g));
    float a = max(fillA, lineA) * (1.0 - smoothstep(uFogNear, uFogFar, vDepth));
    if (a < 0.003) discard;
    gl_FragColor = vec4(col, a);

    #include <colorspace_fragment>
  }
`
