// ピュルテくんの体のゼリーの材質（部品）。src/asset/jellyMaterial.ts（写真から作ったチャーム用）を写して、この体に合わせて直した。
// 違い:
// - 窓辺の場面の絵（dayProbe）・時刻の色の補正・チャームの脚の色分けを外した。奥の透けは three.js の透過（場面をもう 1 枚描いて、屈折の向きでぼかして読む）なので、どの場面でも使える
// - 厚みは glb に無いので、読み込んだときに頂点ごとに計算する（pureteShape.ts。0〜1、1 = THICK_FULL）
// - 色は外から渡せる（1 色、または上の色と下の色の 2 色。薄い所の色・縁の色は上の色から作る）
// - 裏からの光（逆光）が薄い所を通って明るく見える分を足した（backLight。場面の側が向きと色を渡す。渡さなければ足さない）
// 部品 2 で変えた所（体が不透明な樹脂に見えたので、実物のゼリーのチャーム ref/purete-charm.jpg へ寄せた）:
// - 体ぜんたいが光を通す（透ける割合を上げ、色は拡散の色でなく「厚みぶんの吸収」で付ける）。厚い所は深い色、薄い所・縁は淡く明るい
// - 裏の面も描く（両面。three.js の透過の下絵に、体の裏側の面が入る）→ 体の向こうの縁・床・背景が体ごしに見える
// - 中で散る光: three.js 付属の SubsurfaceScatteringShader（GDC 2011 Barré-Brisebois の式）と同じ式を、裏からの光に使う。それとは別に、体の中がほんのり光る分（glow）
// - 表面のつや: クリアコートをほぼ鏡に（場面の側の光の箱がくっきり映る）
// 部品 3 で変えた所（まだ不透明なつやのビニールに見えたので。材質だけで見た目が立つように、場面の環境に頼る分を減らした）:
// - 色: 実物を画面で測った値（体 #BE8CCD、輪郭の近くの厚い所は濃い、明るい所は白っぽい）を初めの色と吸収の色に
// - 中の白いもや: 厚い所・正面から見ている所ほど白く濁る（中で散った光がたまる）。かすかな 3D のむら（縦に長い）で、筋・くもりに見せる
// - 輪郭の側は濃く鮮やかに（視線が中を長く通る）、中央は淡く。薄い所（耳・腕・足）はほぼ無色で透ける
// - つやの筋: 左右の縦長の光の箱の映り込みを、材質の中の式で足す（場面に環境の絵が無くても出る）。場面の環境の映り込みはそのまま重なる
// 同じ: 厚い所ほど濃い色・薄い所ほど奥が透ける・表面のつやはクリアコート・中で散った光は回り込む・輪郭の近くは明るい
import { Color, DoubleSide, MeshPhysicalMaterial, ShaderChunk, Vector2, Vector3, Vector4 } from 'three'

/** 厚み 1 にあたる長さ（モデルの長さ。身長 1.64） */
export const THICK_FULL = 0.55
export const JELLY = { color: '#BE8CCD', trans: [0.985, 0.9], innerRough: 0.13, coatRough: 0.015, wrap: 0.6, rim: 0.12, glow: 0.12, depth: 0.7, absorb: 0.62, milk: 0.36, milkNoise: 1.0, deep: 0.8, streak: 1 }

export function pureteJelly(look = JELLY) {
  const m = new MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: look.innerRough,
    metalness: 0,
    transmission: 1,
    ior: 1.42,
    thickness: look.depth,
    attenuationColor: new Color(look.color),
    attenuationDistance: look.absorb,
    envMapIntensity: 1.5,
    side: DoubleSide,
    clearcoat: 1,
    clearcoatRoughness: look.coatRough,
  })
  const u = {
    jThin: { value: new Color() },
    jThick: { value: new Color() },
    /** 体の色を上から下へ変える: 下の色（厚い所・吸収・輪郭の濃い色）と、変わる高さの範囲（モデルの座標。x = 下の色の高さ、y = 上の色の高さ）。下の色を渡さなければ上と同じ = 1 色 */
    jThickLo: { value: new Color() },
    jAttLo: { value: new Color() },
    jDeepLo: { value: new Vector3(1, 1, 1) },
    jGrad: { value: new Vector2(0, 1) },
    jTrans: { value: new Vector2(...look.trans) },
    jWrap: { value: look.wrap },
    jRimCol: { value: new Color() },
    /** 裏からの光: 向き（世界。光が進む向きの逆 = 光のある方）と色 */
    jBackDir: { value: new Vector3(0, 0, -1) },
    jBackCol: { value: new Color(0, 0, 0) },
    jGlow: { value: look.glow },
    /** 中の白いもや: xyz = 色、w = 量。むらの量。輪郭を濃くする色（掛ける）と量。つやの筋の明るさ */
    jMilk: { value: new Vector4(1, 1, 1, look.milk) },
    jMilkNoise: { value: look.milkNoise },
    jDeep: { value: new Vector4(1, 1, 1, look.deep) },
    jStreak: { value: look.streak },
    /** 目のまわりの影: 中心（モデルの座標。x は左右で折り返す）と半径。半径 0 = 描かない */
    jSocket: { value: new Vector4(0, 0, 0, 0) },
  }
  const setColor = (hex, low = hex) => {
    const hsl = { h: 0, s: 0, l: 0 }
    // 厚い所の色・吸収の色（体の色を少し鮮やかに。白い背景ごしに見て、体の色になる）・輪郭の側に掛ける色（体の色みで、緑を多く引く = 濃く鮮やかに）
    const derive = (c, thick, att, deep) => {
      c.getHSL(hsl)
      thick.copy(c)
      att.setHSL(hsl.h + 0.012, Math.min(1, hsl.s * 1.25), Math.min(0.8, hsl.l + 0.04))
      const d = new Color().setHSL(hsl.h + 0.035, Math.min(1, hsl.s * 1.5), 0.6), top = Math.max(d.r, d.g, d.b)
      deep.set(d.r / top, d.g / top, d.b / top)
    }
    const deepTop = new Vector3()
    derive(new Color(low), u.jThickLo.value, u.jAttLo.value, u.jDeepLo.value)
    derive(new Color(hex), u.jThick.value, m.attenuationColor, deepTop)
    u.jDeep.value.set(deepTop.x, deepTop.y, deepTop.z, look.deep)
    // 薄い所: ほぼ無色（上の色みで、ごく淡く明るく）。縁の光も淡い。もやの色: 白に体の色みを少し
    u.jThin.value.setHSL(hsl.h, hsl.s * 0.3, Math.min(0.94, hsl.l + 0.24))
    u.jRimCol.value.setHSL(hsl.h, hsl.s * 0.3, 0.92).multiplyScalar(look.rim)
    const milk = new Color().setHSL(hsl.h, hsl.s * 0.35, 0.9)
    u.jMilk.value.set(milk.r, milk.g, milk.b, look.milk)
  }
  setColor(look.color)
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
    attribute float _thickness; varying float vJThick; varying vec3 vJPos; varying float vJNoise;
    // かすかな 3D のむら（値のノイズ 2 段）
    float jHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float jNoise(vec3 x) {
      vec3 i = floor(x), f = fract(x); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      return mix(mix(mix(jHash(i), jHash(i + vec3(1, 0, 0)), f.x), mix(jHash(i + vec3(0, 1, 0)), jHash(i + vec3(1, 1, 0)), f.x), f.y),
           mix(mix(jHash(i + vec3(0, 0, 1)), jHash(i + vec3(1, 0, 1)), f.x), mix(jHash(i + vec3(0, 1, 1)), jHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }
`)
      // むらは頂点で計算して渡す（画素ごとに計算すると重い。体の頂点は細かいので、なだらかなむらには足りる）
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvJThick = _thickness;\nvJPos = position;\nvJNoise = 0.7 * jNoise(position * vec3(4.3, 1.7, 4.3) + 3.7) + 0.3 * jNoise(position * vec3(8.1, 3.3, 8.1) + 1.3);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
    varying float vJThick; varying vec3 vJPos; varying float vJNoise; uniform float jGlow; uniform vec4 jSocket; uniform vec4 jMilk; uniform float jMilkNoise; uniform vec4 jDeep; uniform float jStreak;
    // 縦長の光の箱 1 つの映り込み: 映る向き r（視点の座標。+z = カメラの側）の、左右の角 az のまわり・幅 w・上下 lo〜hi。
    // 箱は真横より少し奥（az ≈ ±2）に置く → 面が大きく横を向いた所 = 体の左右の輪郭の近くにだけ映る（正面・顔の中には出ない）
    float jBox(vec3 r, float az, float w, float lo, float hi) {
      float a = atan(r.x, r.z), e = asin(clamp(r.y, -1.0, 1.0));
      return (1.0 - smoothstep(w, w + 0.035, abs(a - az))) * smoothstep(lo - 0.06, lo, e) * (1.0 - smoothstep(hi, hi + 0.06, e));
    }
    uniform vec3 jThin; uniform vec3 jThick; uniform vec3 jThickLo; uniform vec3 jAttLo; uniform vec3 jDeepLo; uniform vec2 jGrad; uniform vec2 jTrans; uniform float jWrap; uniform vec3 jRimCol; uniform vec3 jBackDir; uniform vec3 jBackCol;`)
      .replace('#include <normal_fragment_begin>', 
    // 骨で曲げた所（腕の付け根など）で、見えている面の向きが視線の裏へ回ることがある。そのままだとつやの層が真っ黒になるので、視線の側へ起こす
    `#include <normal_fragment_begin>
    {
      vec3 jv0 = normalize(vViewPosition);
      float jd = dot(normal, jv0);
      if (jd < 0.1) { normal = normalize(normal + (0.1 - jd) * jv0); nonPerturbedNormal = normal; }
    }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
    float jT = smoothstep(0.1, 1.0, vJThick);
    // 上から下へ色を変える（読み込んだままの形の高さで決めるので、揺れても歩いても色は体に付いてくる）
    float jG = smoothstep(jGrad.x, jGrad.y, vJPos.y);
    vec3 jThickG = mix(jThickLo, jThick, jG);
    // 縁の近く（視線が浅く通る所）は、通る長さが短いぶん淡い。正面は深い色
    float jFace = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    diffuseColor.rgb = mix(jThin, jThickG, jT * (0.4 + 0.6 * jFace));`)
      .replace('#include <emissivemap_fragment>', 
    // 輪郭の近く（面が視線に対して寝ている所）は、中を通った光で明るい。裏からの光は、光の方を見ているとき・薄い所ほど通る
    `#include <emissivemap_fragment>
    {
      vec3 jv = normalize(vViewPosition), jn = normalize(normal);
      float jEdge = pow(saturate(1.0 - abs(dot(jn, jv))), 2.6), jSide = gl_FrontFacing ? 1.0 : 0.5;
      vec3 jBody = mix(jThin, jThickG, jT);
      totalEmissiveRadiance += jRimCol * jEdge * jSide * mix(1.0, 0.2, jT);
      // 中で散る光（SubsurfaceScatteringShader と同じ式: 光の向きを面の向きで少し曲げ、その逆を見ているほど明るい。薄い所ほど通る）
      vec3 jl = normalize((viewMatrix * vec4(jBackDir, 0.0)).xyz);
      float jScat = pow(saturate(dot(jv, -normalize(jl + jn * 0.4))), 2.5) * 1.5 + 0.14;
      totalEmissiveRadiance += jBackCol * jBody * jScat * mix(1.0, 0.3, jT) * jSide;
      // 体の中がほんのり光る（まわりの光が中で散って、どこからも少し出てくる）
      float jFront = abs(dot(jn, jv));
      totalEmissiveRadiance += jGlow * mix(jBody, jThin, 0.5) * (0.55 + 0.9 * jFront * jFront) * jSide * mix(0.25, 1.0, jT);
    }`)
      .replace('#include <opaque_fragment>', 
    // 中の白いもや → 輪郭の側を濃く → 目のまわりの薄い影 → つやの筋（表の面だけ）
    `{
      vec3 jv2 = normalize(vViewPosition), jn2 = normalize(normal);
      // 1 をわずかに超えると、下の pow が数でなくなる（黒い点になる）ので切る
      float jF = min(1.0, abs(dot(jn2, jv2)));
      if (gl_FrontFacing) {
      // もや: 厚い所・正面から見ている所ほど白く濁る。むらは縦に長く（筋・くもり）
      float jM = jMilk.w * jT * pow(jF, 1.6) * (1.0 - jMilkNoise + 2.0 * jMilkNoise * vJNoise);
      outgoingLight = mix(outgoingLight, jMilk.rgb * max(vec3(0.82), outgoingLight), clamp(jM, 0.0, 0.85));
      }
      // 輪郭の側（視線が面をかすめる所）: 厚い所ほど濃く鮮やかに
      outgoingLight *= mix(vec3(1.0), mix(jDeepLo, jDeep.rgb, jG), jDeep.w * jT * pow(1.0 - jF, 1.5));
      float jd = length(vec3(abs(vJPos.x), vJPos.yz) - jSocket.xyz);
      outgoingLight *= 1.0 - 0.28 * step(0.001, jSocket.w) * (1.0 - smoothstep(jSocket.w * 0.92, jSocket.w * 1.3, jd));
      // つやの筋: 左右の縦長の光の箱（左は太め・右は細め）が、体の左右の輪郭に沿って細長く映る。映る向きが横を向く所だけ計算する
      vec3 jr = reflect(-jv2, jn2);
      if (gl_FrontFacing && jStreak > 0.0 && abs(jr.x) > 0.6) {
      float jS = jBox(jr, -2.05, 0.1, -0.6, 0.8) + 0.8 * jBox(jr, 2.0, 0.07, -0.5, 0.7);
      outgoingLight += jStreak * jS * (0.04 + 0.96 * pow(1.0 - jF, 5.0)) * 14.0;
      }
    }
    #include <opaque_fragment>`)
      .replace('#include <transmission_fragment>', ShaderChunk.transmission_fragment
      .replace('material.attenuationColor = attenuationColor;', 'material.attenuationColor = mix(jAttLo, attenuationColor, jG);')
      .replace('material.transmission = transmission;', 'material.transmission = transmission * mix(jTrans.x, jTrans.y, jT);')
      // 厚い所の輪郭の近くは、視線が中を長く通るぶん濃い
      .replace('material.thickness = thickness;', 'material.thickness = thickness * vJThick * mix(0.3, 1.0, jT) * (1.0 + 1.1 * jT * pow(saturate(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)))), 2.0));')
      // 透けた絵には拡散の色を掛けない（色は厚みぶんの吸収だけで付ける）
      .replace('material.diffuseContribution, material.specularColorBlended', 'vec3( 1.0 ), material.specularColorBlended'))
      .replace('#include <lights_fragment_maps>', 
    // 中で散る光は面の向きによらず回り込む: 面の向きの明るさと、上下 2 方向の平均の明るさを混ぜる（部品 3 で 6 方向から減らした。体はほとんど透過なので見た目の差は小さく、軽い）
    ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', `vec3 jAvg = getIBLIrradiance( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) + getIBLIrradiance( ( viewMatrix * vec4( 0.0, -1.0, 0.0, 0.0 ) ).xyz );
      iblIrradiance += mix( getIBLIrradiance( geometryNormal ), jAvg / 2.0, jWrap );`))
  }
  m.customProgramCacheKey = () => 'purete-jelly-v13'
  return Object.assign(m, { jelly: u, setColor })
}
