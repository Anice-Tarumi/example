import * as THREE from 'three/webgpu'
import {
  Fn, uniform, vec3, vec4, mat3, float, select, fract, floor, dot, mix, smoothstep, length, max, min, abs,
  normalize, acos, atan, clamp, sign, step, fwidth, Discard, varying, output, color,
  positionGeometry, positionLocal, normalLocal,
} from 'three/tsl'
import { FACES } from '../pixel-diorama/purete-kun/src/pureteFace'

/*
 * ピュルテくん（purete-kun）を WebGPURenderer で描くための材質の差し替え。
 *
 * purete-kun の毛・目・体の色は、WebGL の材質に GLSL を差し込んで（onBeforeCompile）作っている。
 * WebGPURenderer は差し込みを無視するので、そのままだと毛・色・目が消えて真っ白になる。
 * 置いた後に材質を見て、毛の層・毛の根元・目を、同じ式の TSL 版に替える。
 *
 * - 式と値は purete-kun の pureteFur.js・pureteFace.js（eyeMaterial）と同じ。正本は sinn-purete の packages/purete-kun。
 *   向こうの式や値を変えたら、ここも合わせる
 * - 値（色・まぶた・視線など）は、元の材質の onBeforeCompile を空の入れ物に一度呼んで受け取る。
 *   同じ物を参照するので、PureteKun が毎フレーム書き換える値（まばたき・視線）もそのまま効く
 * - 移していないもの: 体の揺れ・つつくとへこむ動き・顔を向ける動き（どれも頂点の差し込み。pureteSoft.js）。
 *   骨の動き（idle）は WebGPU の骨の変形で動く
 */

/** 元の材質の onBeforeCompile から uniform を受け取る */
function harvest(material) {
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>\n#include <beginnormal_vertex>\n#include <skinning_vertex>',
    fragmentShader: '#include <common>\nvec4 diffuseColor = vec4( diffuse, opacity );\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <opaque_fragment>',
  }
  material.onBeforeCompile(shader, null)
  return shader.uniforms
}

/** 数（毎フレーム差し替わる { value: number }）を、描く前に読み直す uniform にする */
const live = (u) => uniform(u.value).onRenderUpdate(() => u.value)

// ---- 毛（pureteFur.js の furLayer と同じ式） ----

const fHash3 = Fn(([p0]) => {
  const p = fract(p0.mul(vec3(0.1031, 0.1030, 0.0973))).toVar()
  p.addAssign(dot(p, p.yxz.add(33.33)))
  return fract(p.xxy.add(p.yxx).mul(p.zyx))
})

const fNoise = Fn(([p]) => {
  const i = floor(p)
  const f0 = fract(p)
  const f = f0.mul(f0).mul(f0.mul(-2).add(3))
  const h = (x, y, z) => fHash3(i.add(vec3(x, y, z))).x
  return mix(
    mix(mix(h(0, 0, 0), h(1, 0, 0), f.x), mix(h(0, 1, 0), h(1, 1, 0), f.x), f.y),
    mix(mix(h(0, 0, 1), h(1, 0, 1), f.x), mix(h(0, 1, 1), h(1, 1, 1), f.x), f.y),
    f.z,
  )
})

// 格子を体の軸から斜めに回す（GLSL の mat3 と同じく列の順）
const fRotA = mat3(0.6124, 0.6124, -0.5, -0.3536, 0.7071, 0.6124, 0.7071, -0.3536, 0.6124)
const fRotB = mat3(0.4330, -0.75, 0.5, 0.8839, 0.4677, 0.0, -0.1768, 0.4677, 0.8660)

/** 1 本の毛（格子の 1 マスに 1 本。長さより上の層には無い。先ほど細い） */
const fStrand = Fn(([q, lenK, aa, fH]) => {
  const r = fHash3(floor(q))
  const len = r.x.mul(0.55).add(0.45).mul(lenK)
  const rad = fH.div(max(len, 1e-3)).oneMinus().mul(0.62)
  const v = smoothstep(rad.sub(aa), rad.add(aa), length(fract(q).sub(r.mul(0.56).add(0.22)))).oneMinus()
  return select(fH.greaterThan(len), float(0), v)
})

/** 1 = 毛を生やす、0 = 生やさない（目・鼻・口のまわり） */
function furMaskOf(p, U) {
  const fEye = uniform(U.fEye.value)
  const fNose = uniform(U.fNose.value)
  const fMouth = uniform(U.fMouth.value)
  const fMouthMin = live(U.fMouthMin)
  const eye = select(fEye.w.greaterThan(0),
    smoothstep(fEye.w.mul(0.92), fEye.w.mul(1.12), length(vec3(abs(p.x), p.y, p.z).sub(fEye.xyz))), float(1))
  const nose = select(fNose.w.greaterThan(0).and(p.z.greaterThan(0)),
    smoothstep(fNose.w.mul(0.55), fNose.w.mul(0.8), length(p.xy.sub(fNose.xy))), float(1))
  const mouth = select(fMouth.w.greaterThan(0),
    mix(fMouthMin, 1, smoothstep(fMouth.w.mul(0.9), fMouth.w.mul(1.3), length(p.sub(fMouth.xyz)))), float(1))
  return eye.mul(nose).mul(mouth)
}

function furMaterial(old, tone) {
  const U = harvest(old)
  const h = U.fH.value
  const fH = float(h)
  const n = (k) => float(U[k].value)
  const jThick = uniform(U.jThick.value)
  const jThickLo = uniform(U.jThickLo.value)
  const jGrad = uniform(U.jGrad.value)

  const m = h > 0 ? new THREE.MeshLambertNodeMaterial() : new THREE.MeshStandardNodeMaterial({ roughness: old.roughness, metalness: 0 })
  m.transparent = old.transparent
  m.depthWrite = old.depthWrite

  // 頂点: 面の向きへ膨らませ、先ほど下へ垂らす（毛の無い所は膨らませない）
  const mask = furMaskOf(positionGeometry, U)
  if (h > 0) {
    m.positionNode = positionLocal.add(
      normalLocal.mul(fH).add(vec3(0, n('fGrav').negate().mul(fH).mul(fH), 0)).mul(n('fLen')).mul(mask),
    )
  }
  const vMask = varying(mask)
  const p = positionGeometry // 形の座標（骨で動かす前）。毛の位置はこれで決めるので、動いても体に付いたまま

  const fCol = mix(
    mix(mix(jThickLo, vec3(0.43, 0.49, 0.96), n('fLowLift')), jThick, smoothstep(jGrad.x, jGrad.y, p.y)),
    vec3(1), n('fLift'),
  )
  const base = fCol.mul(mix(n('fRoot'), n('fTip'), fH)).mul(tone)
  m.colorNode = base
  m.emissiveNode = base.mul(n('fScatter')).mul(fH.mul(0.6).add(0.4))

  if (h > 0) {
    m.opacityNode = Fn(() => {
      const lenK = fNoise(p.mul(n('fClump'))).mul(0.75).add(0.45).mul(vMask)
      const q = fRotA.mul(p.mul(n('fDen')))
      // 毛が画素より細かくなったら、1 本ずつ描くのをやめて層の平均の濃さへ寄せる
      const px = length(fwidth(q))
      const aa = clamp(px.mul(0.6).add(0.12), 0.12, 0.6)
      const one = max(fStrand(q, lenK, aa, fH), fStrand(q.mul(1.37).add(17.3), lenK, aa.mul(1.37), fH))
      const avg = max(0, fH.div(max(lenK.mul(0.8), 1e-3)).oneMinus()).pow(1.2).mul(0.6)
      const fA = mix(one, avg, smoothstep(0.7, 1.5, px)).toVar()
      // 房（毛の束。根元は広く、先ほど細く尖る）
      const qt = fRotB.mul(p.mul(n('fTuft')))
      const rt = fHash3(floor(qt).add(5.1))
      const tl = rt.y.mul(0.45).add(0.55)
      const rT = clamp(fH.div(tl), 0, 1).pow(n('fTuftTip')).oneMinus().mul(0.95)
      const aaT = clamp(length(fwidth(qt)).mul(0.6).add(0.1), 0.1, 0.5)
      fA.mulAssign(smoothstep(rT.sub(aaT), rT.add(aaT), length(fract(qt).sub(rt.mul(0.5).add(0.25)))).oneMinus())
      Discard(fA.lessThan(0.01))
      return fA
    })()
  }
  return m
}

// ---- 目（pureteFace.js の eyeMaterial と同じ式。顔 "sheet" = 正面 +z の球） ----

function eyeMaterial(old, E, tone) {
  const U = harvest(old)
  const eCenter = uniform(U.eCenter.value)
  const eLook = uniform(U.eLook.value)
  const eIris = uniform(U.eIris.value)
  const ePupil = uniform(U.ePupil.value)
  const eLidCol = uniform(U.eLidCol.value)
  const eLid = live(U.eLid)

  const m = new THREE.MeshPhysicalNodeMaterial({
    color: E.white, roughness: 0.3,
    clearcoat: E.gloss ? 1 : 0.35, clearcoatRoughness: E.gloss ? 0.03 : 0.08, envMapIntensity: E.gloss ? 0.9 : 0.35,
  })
  m.transparent = true

  // 向きは「+y が正面・+x が右・-z が上」にそろえる。正面 +z の形は、左右を x の符号で分ける
  const p = positionGeometry
  const side = E.front === 'z' ? sign(p.x) : float(0)
  const eD = E.front === 'z' ? p.sub(vec3(side.mul(eCenter.x), eCenter.y, eCenter.z)) : p.sub(eCenter)
  const dir = E.front === 'z' ? vec3(eD.x, eD.z, eD.y.negate()) : eD

  const lx0 = eLook.x.sub(side.mul(E.cross).mul(min(1, abs(eLook.x).div(0.3)).oneMinus()))
  const lx = select(side.notEqual(0), side.negate().mul(min(side.negate().mul(lx0), E.inMax)), lx0)
  const d = normalize(dir)
  const f = normalize(vec3(lx, 1, eLook.y.negate()))
  const a = acos(clamp(dot(d, f), -1, 1))
  const w = fwidth(a).add(0.004)
  const irisEdge = smoothstep(w.negate().add(E.iris), w.add(E.iris), a)
  let c = mix(color(E.white), eIris.mul(smoothstep(E.pupil, E.iris, a).mul(0.25).add(0.75)), irisEdge.oneMinus())
  c = c.mul(float(1).sub(smoothstep(E.iris - 0.07, E.iris, a).mul(irisEdge.oneMinus()).mul(0.45 * E.limbus)))
  const eWhite0 = irisEdge
  const eDark0 = smoothstep(w.negate().add(E.pupil), w.add(E.pupil), a).oneMinus()
  c = mix(c, ePupil, eDark0)
  const g = normalize(vec3(lx.add(E.glintX), 1, eLook.y.add(0.27).negate()))
  const ga = acos(clamp(dot(d, g), -1, 1))
  const eGlint0 = smoothstep(w.negate().add(0.08), w.add(0.08), ga).oneMinus().mul(E.glint)
  const front = acos(clamp(d.y, -1, 1))
  const eShade = smoothstep(E.rim - 0.55, E.rim + 0.12, front)
  const eBack = smoothstep(E.rim + 0.15, E.rim + 0.55, front).mul(E.gloss ? 1 : 0)
  // まぶた: 横の軸のまわりの角で上から下りる
  const phi = atan(d.z.negate(), d.y)
  const lw = fwidth(phi).add(0.006)
  const edge = mix(3.3, -1.75, eLid)
  const lidM = smoothstep(edge.sub(lw), edge.add(lw), phi)
  c = c.mul(float(1).sub(lidM.oneMinus().mul(smoothstep(edge.sub(0.22), edge, phi)).mul(step(0.001, eLid)).mul(0.3)))
  c = mix(c, eLidCol, lidM)
  const eDark = eDark0.mul(lidM.oneMinus())
  const eGlint = eGlint0.mul(lidM.oneMinus())
  const eWhite = eWhite0.mul(lidM.oneMinus())
  m.colorNode = c.mul(tone)

  // 光を当てた後の直し: 白目は白く、境目は薄い青紫の影、埋まった側は淡く、瞳は黒く、白い光を最後に、まぶたは体の色に
  m.outputNode = Fn(() => {
    const o = output.rgb.toVar()
    o.assign(mix(o, max(o, vec3(0.9)), eWhite.mul(E.gloss ? 0.75 : 0)))
    o.mulAssign(mix(vec3(1), vec3(0.6, 0.58, 0.8), eShade.mul(E.gloss ? E.shade : 0)))
    o.assign(mix(o, vec3(0.9, 0.87, 0.97), eBack))
    o.assign(mix(o.mul(eDark.mul(-0.8).add(1)), vec3(1), eGlint))
    o.assign(mix(o, eLidCol.mul(o.mul(0.5).add(0.82)), lidM.mul(0.7)))
    return vec4(o, output.a)
  })()
  return m
}

/**
 * root（PureteKun を入れた組）の中の材質を WebGPU 用に替える。face = PureteKun の顔の種類（v2 の glb は "sheet"）。
 * tone = 色に掛ける値（この場面の強い半球光で飽和しないように）。替えた材質を返す（片付け用）
 */
export function pureteToWebGPU(root, { face = 'sheet', tone = 1 } = {}) {
  const made = []
  const E = FACES[face].eye
  root.traverse((o) => {
    if (!o.isMesh || !o.material?.onBeforeCompile) return
    const old = o.material
    const names = Object.keys(harvest(old))
    let next = null
    if (names.includes('fH')) next = furMaterial(old, tone)
    else if (names.includes('eIris')) next = eyeMaterial(old, E, tone)
    if (!next) return
    o.material = next
    made.push(next)
  })
  return made
}
