// シオンの体: 読み込んだ後の直し（色・線・頭）、毎フレームのポーズ（腕・指・頭・目線）、手に持つボトル
import { CylinderGeometry, Euler, Group, MathUtils, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import { MOVE, SPOTS } from './shionMove'
import { HIPS_REST, poseStand, rememberPose, restorePose } from './shionStand'
import { CAST, LIVE, num } from './stage'
import { SPRAY } from './usePressControls'

/** ドットにすると顔が潰れるので: 頭を少し大きく（ドット絵の誇張）、顔は暗くしすぎない、顔を上げてピュルテくんへ向ける */
export const FACE = { scale: num('hs', 1.2), dim: num('fk', 0.85), pitch: num('hp', -0.22), yaw: num('hy', -0.3) }
/** 顔と髪のメッシュ（Tripo 由来の VRM。名前は読み込んで確かめた） */
export const FACE_MESH = /^(head_00036001$|Hair$)/
/** ミストを吹く右腕: 肩から体の前へ腕を出す。座る動きの胴の向きに左右されないよう、場面の向きから的を決める。
 *  toward = 体の正面からピュルテくんの頭の方へ寄せる割合、down = 下へ傾ける角度（ラジアン）、stretch = 腕の長さのどこまで伸ばすか */
export const ARM = { toward: num('at', 0.35), down: num('ad', 0.12), stretch: num('as', 0.93) }

/** 商品へ手を伸ばす右腕: 手のひらの中心を商品の握る所（底から 7 cm。TrainProduct.jsx の GRIP）へ。
 *  lean = 前かがみ（spine と chest のそれぞれの X 回り。ラジアン）、stretch = 腕の長さのどこまで伸ばすか（1 で伸び切り。肘が反らないよう手前で止める） */
const REACH = { grip: 0.07, lean: num('rl', 0.3), stretch: 0.98 }

/** シオンの読み込み後: 色を下げる・髪の揺れを止める */
export function prepShion(vrm) {
  dimShion(vrm)
  // 髪の揺れ（spring bone）は、場面に合わせて小さくすると当たり判定が合わず髪が飛び出す。ピクセルでは揺れも見えないので止める
  vrm.springBoneManager = undefined
  // 顔と髪は中の折れ目の線を描かない（細い線が目元を塗りつぶす）。外形の線は残す（層 2）
  vrm.scene.traverse((o) => void (FACE_MESH.test(o.name) && o.layers.set(2)))
  // 頭の骨を大きくする（VRM の更新は骨の回転だけを写すので、大きさは残る）
  vrm.humanoid.getRawBoneNode('head')?.scale.setScalar(FACE.scale)
  // 立ったときの腰の位置（まだ動きを当てていないので、T ポーズの値）
  const hips = vrm.humanoid.getNormalizedBoneNode('hips')
  if (hips)
    HIPS_REST.copy(hips.position)
  // 目線をピュルテくんの頭へ
  if (vrm.lookAt) {
    vrm.lookAt.target = LOOK_TARGET
    vrm.lookAt.autoUpdate = true
  }
}
const LOOK_TARGET = new Object3D()

/** 毎フレームのポーズ（正規化した骨。VRM に反映する前）: 立ち姿と歩き（shionStand.ts）→ 右腕 → 指 → 頭 → 目線 → ボトル。
 *  右腕は、押している間（SPRAY.w）か商品へ手を伸ばす間（MOVE.reach）だけ、ミストを向けるポーズへ寄せる */
const qa = new Quaternion(), ea = new Euler(), vn = new Vector3()
export function poseShion(vrm, dt) {
  SPRAY.w = MathUtils.damp(SPRAY.w, SPRAY.on ? 1 : 0, SPRAY.on ? 9 : 4, dt)
  restorePose(vrm)
  poseStand(vrm)
  if (SPRAY.w > 0.001) {
    // 座る動きの右肩のすくみと手首の反りを、吹いている間は戻す
    for (const name of ['rightShoulder', 'rightHand'])
      vrm.humanoid.getNormalizedBoneNode(name)?.quaternion.slerp(qa.identity(), SPRAY.w)
    aimArm(vrm, SPRAY.w, 0, ARM.stretch, sprayAt)
  }
  if (MOVE.reach > 0)
    aimArm(vrm, MOVE.reach, REACH.lean, REACH.stretch, gripAt)
  gripFingers(vrm)
  // 座っているときだけ、顔を上げてピュルテくんへ向ける
  const sit = 1 - MOVE.stand
  vrm.humanoid.getNormalizedBoneNode('head')?.quaternion.multiply(qa.setFromEuler(ea.set(FACE.pitch * sit, FACE.yaw * sit, 0)))
  // 目線: 座っていればピュルテくん、立っていれば進む先（手を伸ばしている間は商品）
  if (MOVE.reachT >= 0)
    vn.copy(SPOTS.product)
  else
    vn.set(Math.sin(MOVE.yaw), 0, Math.cos(MOVE.yaw)).multiplyScalar(0.3).add(MOVE.pos).setY(MOVE.pos.y + 0.24)
  LOOK_TARGET.position.lerpVectors(LIVE.head, vn, MOVE.stand)
  LOOK_TARGET.updateMatrixWorld()
  holdBottle(vrm)
  vrm.humanoid.getRawBoneNode('hips')?.getWorldPosition(LIVE.hips)
  rememberPose(vrm)
}

/** 右腕の手のひらを的へ向ける（k = 寄せる度合い 0〜1、lean = 前かがみ、at = 的を決める関数）。上腕と前腕の 2 本で解く:
 *  肩から的までの長さで肘の曲げを決め（余弦定理）、曲げた腕の手先が的を向くよう上腕を回す。肘は +Y 回りで前へ曲がる（正規化した骨。T ポーズで右腕は -X） */
const vS = new Vector3(), vE = new Vector3(), vH = new Vector3(), vF = new Vector3(), vT = new Vector3(), vL = new Vector3()
const qp = new Quaternion(), qu = new Quaternion(), ql = new Quaternion()
function aimArm(vrm, k, lean, stretch, at) {
  const h = vrm.humanoid
  const up = h.getNormalizedBoneNode('rightUpperArm'), lo = h.getNormalizedBoneNode('rightLowerArm')
  const hand = h.getNormalizedBoneNode('rightHand'), mid = h.getNormalizedBoneNode('rightMiddleProximal')
  if (!up || !lo || !hand)
    return
  for (const name of ['spine', 'chest'])
    h.getNormalizedBoneNode(name)?.quaternion.multiply(qa.setFromEuler(ea.set(lean * k, 0, 0)))
  up.parent.updateWorldMatrix(true, false)
  up.getWorldPosition(vS)
  lo.getWorldPosition(vE)
  const l1 = vS.distanceTo(vE), l2 = vE.distanceTo(palmOf(hand, mid, vH))
  at(vS, l1 + l2, vT).sub(vS)
  const d = Math.min(vT.length(), (l1 + l2) * stretch)
  const bend = Math.PI - Math.acos(MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1))
  ql.setFromEuler(ea.set(0, bend, 0))
  vL.set(-l1 - l2 * Math.cos(bend), 0, l2 * Math.sin(bend)).normalize()
  up.parent.getWorldQuaternion(qp).invert()
  qu.setFromUnitVectors(vL, vF.copy(vT).normalize().applyQuaternion(qp))
  // 手のひらは前腕の延長線から外れているので、解いた形で手のひらを測り、上腕の向きを 2 回直す
  q0u.copy(up.quaternion)
  q0l.copy(lo.quaternion)
  up.quaternion.copy(qu)
  lo.quaternion.copy(ql)
  for (let i = 0; i < 2; i++) {
    up.updateWorldMatrix(false, true)
    palmOf(hand, mid, vH).sub(vS).applyQuaternion(qp).normalize()
    up.quaternion.premultiply(qa.setFromUnitVectors(vH, vF))
  }
  // 肘を下・やや外へ向ける: 肩から手のひらへの軸の周りで上腕をひねる（手のひらの位置は変わらない）
  up.updateWorldMatrix(false, true)
  palmOf(hand, mid, vH).sub(vS).normalize()
  lo.getWorldPosition(vE).sub(vS)
  vE.addScaledVector(vH, -vE.dot(vH))
  vF.set(-Math.cos(MOVE.yaw), 0, Math.sin(MOVE.yaw)).multiplyScalar(0.5).add(vD.set(0, -1, 0))
  vF.addScaledVector(vH, -vF.dot(vH))
  if (vE.lengthSq() > 1e-12 && vF.lengthSq() > 1e-12) {
    const twist = Math.atan2(vD.crossVectors(vE, vF).dot(vH), vE.dot(vF))
    up.quaternion.premultiply(qa.setFromAxisAngle(vH.applyQuaternion(qp), twist))
  }
  qu.copy(up.quaternion)
  up.quaternion.copy(q0u).slerp(qu, k)
  lo.quaternion.copy(q0l).slerp(ql, k)
}
const q0u = new Quaternion(), q0l = new Quaternion()
/** 商品の握る所 */
const gripAt = (_s, _len, out) => out.copy(SPOTS.product).setY(SPOTS.product.y + REACH.grip * CAST.shion.height / 1.5)
/** ミストを吹く手の的: 肩から、体の正面とピュルテくんの頭の方の間へ、少し下げて、腕の長さの stretch 倍 */
const vD = new Vector3()
const sprayAt = (s, len, out) => {
  vD.set(LIVE.head.x - s.x, 0, LIVE.head.z - s.z).normalize()
  out.set(Math.sin(MOVE.yaw), 0, Math.cos(MOVE.yaw)).lerp(vD, ARM.toward).normalize()
  out.multiplyScalar(Math.cos(ARM.down)).setY(-Math.sin(ARM.down))
  return out.multiplyScalar(len * ARM.stretch).add(s)
}
/** 手のひらの中心（手首と中指の付け根の間）。holdBottle と同じ所 */
const vM = new Vector3()
function palmOf(hand, mid, out) {
  hand.getWorldPosition(out)
  return mid ? out.lerp(mid.getWorldPosition(vM), 0.6) : out
}

/** 右手の指を、ボトルを握る形に曲げる（正規化した骨は T ポーズで指が -X、手のひらが下。+Z 回りで手のひら側へ曲がる）。
 *  人差し指は吹き口に掛けるので浅く */
const CURL = { Index: 0.35, Middle: 1.15, Ring: 1.2, Little: 1.25 }
const JOINTS = ['Proximal', 'Intermediate', 'Distal']
function gripFingers(vrm) {
  for (const [f, c] of Object.entries(CURL))
    JOINTS.forEach((j, i) => {
      const n = vrm.humanoid.getNormalizedBoneNode(`right${f}${j}`)
      if (n)
        n.quaternion.setFromEuler(ea.set(0, 0, c * (i === 2 ? 0.7 : 1)))
    });
}

/** ボトルを手のひらの中心（手首と中指の付け根の間）に置き、まっすぐ立てて、吹き口をピュルテくんの頭へ向ける。
 *  手の骨に付けると、手首の向きで横倒しになるので、位置だけ手に合わせて向きは場面の中で決める */
const vh = new Vector3(), vm = new Vector3(), vs = new Vector3()
function holdBottle(vrm) {
  const hand = vrm.humanoid.getRawBoneNode('rightHand'), mid = vrm.humanoid.getRawBoneNode('rightMiddleProximal')
  if (!hand || !mid)
    return
  hand.getWorldPosition(vh)
  mid.getWorldPosition(vm)
  const k = vrm.scene.getWorldScale(vs).x // VRM の 1 m が場面でいくつか
  BOTTLE.position.lerpVectors(vh, vm, 0.6)
  BOTTLE.scale.setScalar(k)
  // 座っていれば吹き口をピュルテくんへ、立っていれば体の向きへ
  vn.subVectors(LIVE.head, BOTTLE.position)
  BOTTLE.rotation.set(0, MOVE.stand > 0.5 ? MOVE.yaw : Math.atan2(vn.x, vn.z), 0)
  BOTTLE.updateMatrixWorld()
  LIVE.nozzle.copy(BOTTLE_NOZZLE).applyMatrix4(BOTTLE.matrixWorld)
}

/** ミスト（Hair & Body Mist 80mL のラベンダー）。実物の寸法（m。直径 約 3.6cm・高さ 約 13cm）で作り、場面では VRM と同じ倍率にする。
 *  原点 = 握る所（胴の中ほど）、+Y = 上、吹き口は +Z を向く */
export const BOTTLE_NOZZLE = new Vector3(0, 0.066, 0.012)
/** 最初に持っているラベンダーのボトル（電車の商品を取ると隠す。TrainProduct.tsx） */
export const BOTTLE_LAVENDER = new Group()
export const BOTTLE = (() => {
  const g = new Group()
  g.add(BOTTLE_LAVENDER)
  const glass = new MeshStandardMaterial({ color: '#d4c2f4', roughness: 0.45, emissive: '#2e2248' })
  const purple = new MeshStandardMaterial({ color: '#8a52d0', roughness: 0.4 })
  const part = (r, h, y, m) => {
    const mesh = new Mesh(new CylinderGeometry(r, r, h, 12), m)
    mesh.position.y = y
    return mesh
  }
  // 胴（ガラス） / 首 / 押す頭（紫）
  BOTTLE_LAVENDER.add(part(0.018, 0.092, -0.004, glass), part(0.007, 0.014, 0.049, purple), part(0.011, 0.016, 0.064, purple))
  return g
})()

/** VRM の材質（MToon）は暗い光でも明るく残り、夕暮れの場面から浮く。明るい側と影の側の色を下げる */
function dimShion(vrm) {
  // 材質は複数の部品で共有されているので、1 つの材質に 1 回だけかける
  const done = new Set()
  vrm.scene.traverse((o) => {
    const k = o.name === 'head_00036001' ? FACE.dim : num('sk', 0.55)
    const mats = (o.material ? [].concat(o.material) : [])
    for (const m of mats) {
      if (done.has(m))
        continue
      done.add(m)
      m.color?.multiplyScalar(k)
      m.shadeColorFactor?.multiplyScalar(k)
      m.emissive?.multiplyScalar(k)
    }
  })
}
