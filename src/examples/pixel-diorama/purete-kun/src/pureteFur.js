// ピュルテくんの毛（重ねる毛 = シェル法）。体の網を面の向きへ少しずつ膨らませて何枚も重ねて描き、各層で「毛の断面」だけを残す。
// 参考: 3 面図（ref/purete-design-sheet.webp）と依頼主の参考画像（細かく密な毛・房のばらつき・輪郭が毛羽立つ・上がラベンダーで下が水色がかった紫・影は浅い）。
// 手法は Lengyel ほか「Real-Time Fur」（シェル法）。毛の位置は形の座標（骨で動かす前）から決めるので、動いても毛は体に付いたまま。
// 色はゼリー（pureteJelly.ts）と同じ値を共有する（上の色・下の色・変わる高さ）。重さは層の数（FUR.shells）でほぼ決まる。
// 軽くする工夫: 層は粗い体（glb の BodyFur。scripts/assets/purete-sheet/add_fur_lod.mjs）で描く・層は拡散光だけ・毛の無い画素は捨てる・揺れの面の向きは顔の向きだけ（pureteSoft の lite）
import { MeshLambertMaterial, MeshStandardMaterial, Vector4 } from 'three'

/** 毛の見た目【初期値】（長さはモデルの長さ。身長 約 1.75） */
export const FUR = {
  /** 層の数（重さはほぼこれに比例）。指で触る端末（スマホ・タブレット）は少なく */
  shells: typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 12 : 20,
  /** 毛の長さ */
  length: 0.05,
  /** 毛の細かさ（1 の長さに並ぶ本数） */
  density: 105,
  /** 長さのばらつきの細かさ */
  clump: 26,
  /** 房（毛の束。根元は広く先で尖る）の細かさ（1 の長さに並ぶ数）と、先の尖り方（大きいほど先が細い） */
  tuft: 34,
  tuftTip: 0.9,
  /** 先が下へ垂れる量（長さとの割合） */
  gravity: 0.6,
  /** 根元・先の明るさ（掛ける） */
  root: 0.7,
  tip: 1.06,
  /** 色を白へ寄せる割合（参考の毛は明るく淡い） */
  lift: 0.03,
  /** 下の色を明るい水色がかった紫（参考の下半分 #AFB9FA）へ寄せる割合 */
  lowLift: 0.4,
  /** 毛の中で散る光（影の側もほんのり明るい）の量 */
  scatter: 0.2,
  roughness: 0.85,
}
export const furMask = () => ({ eye: { value: new Vector4() }, nose: { value: new Vector4() }, mouth: { value: new Vector4() }, mouthMin: { value: 0.2 } })

const COMMON = /* glsl */ `
  uniform float fH; uniform float fLen; uniform float fGrav; uniform vec4 fEye; uniform vec4 fNose; uniform vec4 fMouth; uniform float fMouthMin;
  varying vec3 vFP; varying float vFMask;
  // 1 = 毛を生やす、0 = 生やさない（目・鼻・口のまわり）
  float fMaskOf(vec3 p) {
  float m = 1.0;
  if (fEye.w > 0.0) m *= smoothstep(fEye.w * 0.92, fEye.w * 1.12, length(vec3(abs(p.x), p.yz) - fEye.xyz));
  if (fNose.w > 0.0 && p.z > 0.0) m *= smoothstep(fNose.w * 0.55, fNose.w * 0.8, length(p.xy - fNose.xy));
  if (fMouth.w > 0.0) m *= mix(fMouthMin, 1.0, smoothstep(fMouth.w * 0.9, fMouth.w * 1.3, length(p - fMouth.xyz)));
  return m;
  }`

/** 1 層の材質。h = 層の高さ（0 = 体の面 = 毛の根元の暗い面、1 = 毛の先） */
export function furLayer(u, mask, h) {
  // 毛の層は拡散光だけ（MeshLambertMaterial。つや・環境の映り込みの計算を省く = 層の数だけ効く）。根元の面だけ MeshStandardMaterial
  const m = h > 0 ? new MeshLambertMaterial({ color: 0xffffff }) : new MeshStandardMaterial({ color: 0xffffff, roughness: FUR.roughness, metalness: 0 })
  if (h > 0) {
    // 層は半透明で重ねる（内から外の順。PureteKun が renderOrder を付ける）。遠目では毛が平均の色に溶ける = ざらつかない
    m.transparent = true
    m.depthWrite = false
  }
  const own = {
    fH: { value: h },
    fLen: { value: FUR.length },
    fGrav: { value: FUR.gravity },
    fDen: { value: FUR.density },
    fClump: { value: FUR.clump },
    fTuft: { value: FUR.tuft },
    fTuftTip: { value: FUR.tuftTip },
    fRoot: { value: FUR.root },
    fTip: { value: FUR.tip },
    fLift: { value: FUR.lift },
    fLowLift: { value: FUR.lowLift },
    fScatter: { value: FUR.scatter },
  }
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own, { jThick: u.jThick, jThickLo: u.jThickLo, jGrad: u.jGrad, fEye: mask.eye, fNose: mask.nose, fMouth: mask.mouth, fMouthMin: mask.mouthMin })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${COMMON}`).replace('#include <begin_vertex>', 
    /* glsl */ `#include <begin_vertex>
    vFP = position;
    vFMask = fMaskOf(position);
    // 面の向きへ膨らませ、先ほど下へ垂らす。向きは元の形の法線（objectNormal はこの時点で顔の向き・骨の変形を済ませた後。
    // ここで足した点はこのあと同じ変形をもう一度通るので、objectNormal だと二重に回り、首を大きく回すと毛が体に埋まる）
    transformed += (normal * fH + vec3(0.0, -fGrav * fH * fH, 0.0)) * fLen * vFMask;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 
    /* glsl */ `#include <common>\n${COMMON}
    uniform float fDen; uniform float fClump; uniform float fTuft; uniform float fTuftTip; uniform float fRoot; uniform float fTip; uniform float fLift; uniform float fLowLift; uniform float fScatter; uniform vec3 jThick; uniform vec3 jThickLo; uniform vec2 jGrad;
    vec3 fHash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
    float fNoise(vec3 p) {
      vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(fHash3(i).x, fHash3(i + vec3(1, 0, 0)).x, f.x), mix(fHash3(i + vec3(0, 1, 0)).x, fHash3(i + vec3(1, 1, 0)).x, f.x), f.y),
           mix(mix(fHash3(i + vec3(0, 0, 1)).x, fHash3(i + vec3(1, 0, 1)).x, f.x), mix(fHash3(i + vec3(0, 1, 1)).x, fHash3(i + vec3(1, 1, 1)).x, f.x), f.y), f.z);
    }
    // 格子を体の軸から斜めに回す（軸にそろうと、面を切った所に段が並んで編み物のように見える）
    const mat3 fRotA = mat3( 0.6124, 0.6124, -0.5, -0.3536, 0.7071, 0.6124, 0.7071, -0.3536, 0.6124 );
    const mat3 fRotB = mat3( 0.4330, -0.75, 0.5, 0.8839, 0.4677, 0.0, -0.1768, 0.4677, 0.8660 );
    // 1 本の毛: 格子の 1 マスに 1 本。毛の中心はマスの中でばらす。長さ（0〜1）より上の層には無い。先ほど細い。
    // aa = 縁のぼかし幅（マスの単位）。画面で毛が細かいほど広げる
    float fStrand(vec3 q, float lenK, float aa) {
      vec3 c = floor(q), r = fHash3(c);
      float len = (0.45 + 0.55 * r.x) * lenK;
      float rad = 0.62 * (1.0 - fH / max(len, 1e-3));
      return fH > len ? 0.0 : 1.0 - smoothstep(rad - aa, rad + aa, length(fract(q) - (0.22 + 0.56 * r)));
    }`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 
    /* glsl */ `vec3 fCol = mix( mix( mix( jThickLo, vec3( 0.43, 0.49, 0.96 ), fLowLift ), jThick, smoothstep( jGrad.x, jGrad.y, vFP.y ) ), vec3( 1.0 ), fLift );
    float fA = 1.0;
    if ( fH > 0.0 ) {
      // 房: ゆるいばらつきで毛の長さを変える（毛のかたまりに見せる）
      float lenK = ( 0.45 + 0.75 * fNoise( vFP * fClump ) ) * vFMask;
      vec3 q = fRotA * vFP * fDen;
      // 画面の 1 画素あたりのマスの数。毛が画素に近い細かさになったら、1 本ずつ描くのをやめて、その層の平均の濃さへ寄せる（遠目のざらつき止め）
      float px = length( fwidth( q ) );
      float aa = clamp( 0.12 + 0.6 * px, 0.12, 0.6 );
      float one = max( fStrand( q, lenK, aa ), fStrand( q * 1.37 + 17.3, lenK, aa * 1.37 ) );
      float avg = 0.6 * pow( max( 0.0, 1.0 - fH / max( 0.8 * lenK, 1e-3 ) ), 1.2 );
      fA = mix( one, avg, smoothstep( 0.7, 1.5, px ) );
      // 房: 毛の束。根元は広く、先ほど細く尖る（束の先で毛がまとまる）。束ごとに長さを変える。房は大きいので遠目でも残る
      vec3 qt = fRotB * vFP * fTuft;
      vec3 ct = floor( qt ), rt = fHash3( ct + 5.1 );
      float tl = 0.55 + 0.45 * rt.y;
      float rT = 0.95 * ( 1.0 - pow( clamp( fH / tl, 0.0, 1.0 ), fTuftTip ) );
      float aaT = clamp( 0.1 + 0.6 * length( fwidth( qt ) ), 0.1, 0.5 );
      fA *= 1.0 - smoothstep( rT - aaT, rT + aaT, length( fract( qt ) - ( 0.25 + 0.5 * rt ) ) );
      // 毛の無い画素は光の計算の前に捨てる（重さ対策）
      if ( fA < 0.01 ) discard;
    }
    vec4 diffuseColor = vec4( diffuse * fCol * mix( fRoot, fTip, fH ), opacity * fA );`)
      // 毛の中で散る光: 光の向きに関係なく、毛の色でほんのり明るくする（先ほど多い）
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * fScatter * ( 0.4 + 0.6 * fH );')
  }
  // 層ごとに値が違うだけでプログラムは同じ
  m.customProgramCacheKey = () => (h > 0 ? 'purete-fur-shell' : 'purete-fur-base')
  return m
}
