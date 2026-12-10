// 顔（部品）: 目・まぶた・鼻の材質と、顔の形の直し。
// face = "sns": 自社の Instagram の顔（ref/purete-sns-face.jpg・purete-sns-grid.jpg）に合わせる。glb は変えず、頂点シェーダーで動かす:
//   - 目: 丸い球のまま大きく（縦横奥行き同じ倍率）・左右に離す・少し上へ。球の半分弱が顔から出る（横から見ても丸い）。白目は白、大きい黒い瞳 + 細い青灰の輪 + 小さい白い光。
//         顔に埋まる境目の近くは薄い影（式で描く）。表面はつやの層（部屋の光の箱が映る = ぬれた感じ）
//   - まぶた: 目の球の表面に、体の色を式で塗る（厚みなし = 目の球に沿って薄く閉じる）。ふだんは塗らない。glb のまぶたの形は使わない
//   - 鼻: 小さい黒い角の丸い三角。目の少し下、両目の間。奥行きは読み込んだ鼻の形の位置から決める（鼻先の平らな新しい形でも、元の形でも合う）
// face = "sheet": 公式の 3 面図（ref/purete-design-sheet.webp）に合わせて作り直した形（purete-kun-sheet.glb）の顔。形は glb のまま描くだけ（頂点は動かさない）。
//   目の球は世界の向き（正面 +z・上 +y）のまま、左右で中心が違う。白目・青い輪・大きい黒目・右上の小さい白い光。まぶたは sns と同じく式で塗る
// face = "model": glb のままの顔（半分閉じた青いまぶた・小さい目）。見比べ用
import { Color, MeshPhysicalMaterial, MeshStandardMaterial, Vector2, Vector3 } from 'three'

/** 目の球: 形の座標での正面は +y。glb の Eye_L・Eye_R は同じ形の座標（球の半径 0.095）。中心は読み込んだ形から測る（eCenter） */
export const EYE_R0 = 0.095
/** SNS の顔の目と鼻の置き方。体の形が差し替わっても付いてくるように、読み込んだ体の形との割合で決める（PureteKun が測る）:
 * 目: 高さ = 頭のてっぺん（耳を除く）× high、左右 = その高さの顔の半分の幅 × wide、半径（glb の約 0.8 倍。目の直径 ÷ 顔の幅 ≈ 0.16）、顔の面から中心を奥へ置く量（半径より小さいぶんだけ顔から出る）
 * 鼻: 高さ = 頭のてっぺん × high、面から前へ出す量 */
export const SNS_EYE = { high: 0.79, wide: 0.37, r: 0.078, embed: 0.034 }
export const SNS_NOSE = { high: 0.695, out: 0.012 }
/** 腕: 付け根 = 腕の先から root だけ内側。grow = 長く・太くする量（0 = glb のまま） */
export const SNS_ARM = { root: 0.21, grow: 1 }
/** glb のままの目の中心（まぶたの軸） */
const C0 = 'vec3(s * 0.182, 1.171, 0.324)', SIDE = 'float s = p.x < 0.0 ? -1.0 : 1.0;'

/** 目の球の向き（front = 形の座標での正面の軸）・白い光の左右（見る側から右が +）・黒目の内寄り・境目の影の濃さ・輪の外の細い濃い線 */
const EYE_OLD = { front: 'y', glintX: -0.2, cross: 0, shade: 0.85, limbus: 0, inMax: 9 }

export const FACES = {
  sns: {
    /** 瞳・輪の大きさ（目の正面からの角。ラジアン）、白い光を描くか、顔に埋まる境目の角（影を描く所） */
    eye: { pupil: 0.62, iris: 0.72, glint: 1, white: '#FFFFFF', ring: '#6C8DB6', rim: 1.05, gloss: 1, ...EYE_OLD },
    arms: true,
    solid: false,
    color: null,
    /** まぶた: glb の形を使うか。使わないときは目の球に塗る */
    lid: { mesh: false, open: 0, close: 1, lower: false },
    /** 目のまわりの体の影: 中心・半径（体の材質へ渡す） */
    /** 目・鼻を置く所（PureteKun が体の面から奥行きを決める） */
    place: { eye: SNS_EYE, nose: SNS_NOSE },
    warp: {
      // 腕（読み込んだままの姿勢で、横へ水平に伸びている）を、付け根から先へ長く・軸のまわりに太くする（pkA = 付け根の x・軸の y・z、w = 量）。
      // 丸くした体では腕が体の幅に隠れるので、正面からも体の横に丸い腕が見えるように
      Body: `float a = abs(p.x) - pkA.x;
    if (a > 0.0 && pkA.w > 0.0) {
      // 腕の軸の近くだけ（同じ幅まで張り出したお腹の横は動かさない）
      float t = smoothstep(0.0, 0.07, a) * (1.0 - smoothstep(0.14, 0.22, length(p.yz - pkA.yz)));
      p.x = sign(p.x) * (pkA.x + a * (1.0 + 0.55 * pkA.w * t));
      p.yz = pkA.yz + (p.yz - pkA.yz) * (1.0 + 0.3 * pkA.w * t);
    }
    return p;`,
      Eye: `${SIDE} return vec3(s * pkA.x, pkA.yz) + (p - pkC) * pkA.w;`,
      LidUp: 'return p;',
      LidLow: 'return p;',
      // 鼻: 形の中心（pkC）から、目の少し下・両目の間へ。上が広い三角にして、奥行きを薄く
      Nose: `vec3 d = p - pkC;
    float t = clamp(d.y / 0.04, -1.0, 1.0);
    return pkA.xyz + vec3(d.x * 1.55 * (1.0 + 0.42 * t), d.y * 1.05, d.z * 0.48);`,
    },
  },
  model: {
    eye: { pupil: 0.4, iris: 0.6, glint: 0, white: '#F7F5F2', ring: '#8DB7EC', rim: 9, gloss: 0, ...EYE_OLD },
    arms: true,
    solid: false,
    color: null,
    lid: { mesh: true, open: 0, close: 1.0, lower: true },
    place: null,
    warp: {
      Body: 'return p;',
      Eye: 'return p;',
      LidUp: `${SIDE} return pkHinge(p, ${C0}, pkLid);`,
      LidLow: `${SIDE} return pkHinge(p, ${C0}, -0.3 * pkLid);`,
      Nose: 'return p;',
    },
  },
  sheet: {
    // 3 面図の EYE の絵: 白目の中に、青い輪に囲まれた大きい黒目。白い光は右上（見る側から）。黒目は少し内寄り
    eye: { pupil: 0.37, iris: 0.46, glint: 1, white: '#FFFFFF', ring: '#2E8FE0', rim: 1.25, gloss: 1, front: 'z', glintX: 0.15, cross: 0.18, shade: 0.3, limbus: 1, inMax: 0.2 },
    lid: { mesh: false, open: 0, close: 1, lower: false },
    place: null,
    /** 腕は glb で最初から下がっている（骨を回して下ろさない） */
    arms: false,
    /** 厚みの測り方: 体の中の面（目のくぼみ・口の中の袋）を無視して、体ぜんたいを 1 つのかたまりとして測る（pureteShape.ts） */
    solid: true,
    /** 体の色: 上 → 下（3 面図の色見本） */
    color: ['#C598EE', '#8A9CE6'],
    warp: { Body: 'return p;', Eye: 'return p;', LidUp: 'return p;', LidLow: 'return p;', Nose: 'return p;' },
  },
}

/** 目: 白いつやの球に、瞳・輪・小さい白い光・まぶた・境目の影を式で描く。目の形の座標で描くので、骨や揺れで動いても付いてくる。
 * eLook = 瞳の向きのずれ（左右・上下。ラジアンほど）、eLid = まぶた（0 = 開いている、1 = 閉じている）、eLidCol = まぶたの色（体の色） */
export function eyeMaterial(face) {
  const E = FACES[face].eye
  const m = new MeshPhysicalMaterial({ color: E.white, roughness: 0.3, clearcoat: E.gloss ? 1 : 0.35, clearcoatRoughness: E.gloss ? 0.03 : 0.08, envMapIntensity: E.gloss ? 0.9 : 0.35 })
  const u = { eCenter: { value: new Vector3(0, 0.023, 0.073) }, eLook: { value: new Vector2() }, eIris: { value: new Color(E.ring) }, ePupil: { value: new Color('#0A0A10') }, eLid: { value: 0 }, eLidCol: { value: new Color('#9474E6') } }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u)
    // 向きは「+y が正面・+x が右・-z が上」にそろえて渡す。front = "z" の形（世界の向きのままの球。左右で中心が違う）は、左右を x の符号で分けて直す
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeDir; varying float vEyeSide; uniform vec3 eCenter;')
      .replace('#include <begin_vertex>', E.front === 'z' ? '#include <begin_vertex>\nvEyeSide = sign(position.x);\nvec3 eD = position - vec3(vEyeSide * eCenter.x, eCenter.yz);\nvEyeDir = vec3(eD.x, eD.z, -eD.y);' : '#include <begin_vertex>\nvEyeSide = 0.0;\nvEyeDir = position - eCenter;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEyeDir; varying float vEyeSide; uniform vec2 eLook; uniform vec3 eIris; uniform vec3 ePupil; uniform float eLid; uniform vec3 eLidCol; float eDark = 0.0; float eGlint = 0.0; float eWhite = 0.0; float eShade = 0.0; float eLidM = 0.0; float eBack = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
    {
      // 形の座標: +y が正面、+x が右、-z が上
      // 黒目の内寄せ（cross）は、横を見るほど弱める。鼻の側へ動く量は inMax まで（目の球の鼻の側は体に埋まっていて、行き過ぎると黒目がゼリーの下に隠れて寄り目に見える）
      float lx = eLook.x - vEyeSide * ${E.cross.toFixed(2)} * (1.0 - min(1.0, abs(eLook.x) / 0.3));
      if (vEyeSide != 0.0) lx = -vEyeSide * min(-vEyeSide * lx, ${E.inMax.toFixed(2)});
      vec3 d = normalize(vEyeDir), f = normalize(vec3(lx, 1.0, -eLook.y));
      float a = acos(clamp(dot(d, f), -1.0, 1.0)), w = fwidth(a) + 0.004;
      vec3 c = mix(diffuseColor.rgb, eIris * (0.75 + 0.25 * smoothstep(${E.pupil.toFixed(2)}, ${E.iris.toFixed(2)}, a)), 1.0 - smoothstep(${E.iris.toFixed(2)} - w, ${E.iris.toFixed(2)} + w, a));
      // 輪の外の細い濃い線
      c *= 1.0 - ${(0.45 * E.limbus).toFixed(2)} * smoothstep(${E.iris.toFixed(2)} - 0.07, ${E.iris.toFixed(2)}, a) * (1.0 - smoothstep(${E.iris.toFixed(2)} - w, ${E.iris.toFixed(2)} + w, a));
      eWhite = smoothstep(${E.iris.toFixed(2)} - w, ${E.iris.toFixed(2)} + w, a);
      eDark = 1.0 - smoothstep(${E.pupil.toFixed(2)} - w, ${E.pupil.toFixed(2)} + w, a);
      c = mix(c, ePupil, eDark);
      // 小さい白い光: 瞳の上の横（見る側から。sns は左上、sheet は右上）
      vec3 g = normalize(vec3(lx + ${E.glintX.toFixed(2)}, 1.0, -(eLook.y + 0.27)));
      float ga = acos(clamp(dot(d, g), -1.0, 1.0));
      eGlint = ${E.glint.toFixed(1)} * (1.0 - smoothstep(0.08 - w, 0.08 + w, ga));
      // 顔に埋まる境目の近くの影（正面からの角が大きい所）
      eShade = smoothstep(${(E.rim - 0.55).toFixed(2)}, ${(E.rim + 0.12).toFixed(2)}, acos(clamp(d.y, -1.0, 1.0)));
      eBack = ${E.gloss ? '1.0' : '0.0'} * smoothstep(${(E.rim + 0.15).toFixed(2)}, ${(E.rim + 0.55).toFixed(2)}, acos(clamp(d.y, -1.0, 1.0)));
      // まぶた: 横の軸のまわりの角で、上から下りる（境目は目の両端を通る大きい円 = 球に沿う）。境目のすぐ下に細い影
      float phi = atan(-d.z, d.y), lw = fwidth(phi) + 0.006, edge = mix(3.3, -1.75, eLid);
      float lidM = smoothstep(edge - lw, edge + lw, phi);
      eLidM = lidM;
      c *= 1.0 - 0.3 * (1.0 - lidM) * smoothstep(edge - 0.22, edge, phi) * step(0.001, eLid);
      c = mix(c, eLidCol, lidM);
      eDark *= 1.0 - lidM; eGlint *= 1.0 - lidM; eWhite *= 1.0 - lidM;
      diffuseColor.rgb = c;
    }`)
      // 白目は白く（光の色に染まりすぎない）。境目は薄い青紫の影。瞳は黒いまま（部屋の映り込みを 8 割消す）。白い光は最後に載せる
      .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, max(outgoingLight, vec3(0.9)), ${E.gloss ? '0.75' : '0.0'} * eWhite);
    outgoingLight *= mix(vec3(1.0), vec3(0.6, 0.58, 0.8), eShade * ${E.gloss ? E.shade.toFixed(2) : '0.0'});
    // 顔の中に埋まっている側は、明るい淡い色に（体ごしに暗い玉が見えないように）
    outgoingLight = mix(outgoingLight, vec3(0.9, 0.87, 0.97), eBack);
    outgoingLight = mix(outgoingLight * (1.0 - 0.8 * eDark), vec3(1.0), eGlint);
    // まぶたは体の色に寄せる（白い映り込みで灰色に見えないように）
    outgoingLight = mix(outgoingLight, eLidCol * (0.82 + 0.5 * outgoingLight), 0.7 * eLidM);
    #include <opaque_fragment>`)
  }
  // 体の透過の下絵に入れない（入れると、体の面が屈折でずらして読むので、目のまわりに目の絵がにじむ）。three.js は transparent の物を下絵に入れず、体のあとに描く
  m.transparent = true
  m.customProgramCacheKey = () => 'purete-eye-v9-' + face
  return Object.assign(m, { eye: u })
}

export const lidMaterial = () => new MeshPhysicalMaterial({ color: '#8E93DC', roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.25 })
/** 鼻・口。目と同じ理由で transparent（体の透過の下絵に入れない。鼻の下に鼻の絵がにじむのを防ぐ） */
export const noseMaterial = () => new MeshStandardMaterial({ color: '#07060A', roughness: 0.12, transparent: true })
