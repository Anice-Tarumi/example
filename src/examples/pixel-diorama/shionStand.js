// シオンの立ち姿と歩き: 座る動き（VRMA）の上から、MOVE.stand の割合で骨を立ち姿＋歩きの形へ寄せる（正規化した骨。VRM に反映する前）。
// 歩きの動きの素材は無いので、脚・腕を周期（MOVE.phase）で振る。VRM 1.0 の正規化した骨は T ポーズで回転なし、体は +Z を向き、左手が +X
import { Euler, Quaternion, Vector3 } from 'three'
import { MOVE, WALK_SPEED } from './shionMove'

/** 振りの大きさ（ラジアン）: 脚の前後、膝、腕の前後、腕を下ろす角度、肘 */
const GAIT = { leg: 0.42, knee: 0.75, arm: 0.32, armDown: 1.22, elbow: 0.28, bob: 0.012 }
/** 立ったときの腰の位置（正規化した骨。読み込んだ直後の値） */
export const HIPS_REST = new Vector3()
const kept = new Map()
const bones = (vrm) => Object.values(vrm.humanoid.normalizedHumanBones).map((b) => b?.node).filter((n) => !!n)
export function restorePose(vrm) {
  for (const n of bones(vrm)) {
    const k = kept.get(n)
    if (!k) {
      kept.set(n, { sit: n.quaternion.clone(), last: new Quaternion(), sitPos: n.position.clone(), lastPos: new Vector3() })
      continue
    }
    if (n.quaternion.equals(k.last))
      n.quaternion.copy(k.sit)
    else
      k.sit.copy(n.quaternion)
    if (n.position.equals(k.lastPos))
      n.position.copy(k.sitPos)
    else
      k.sitPos.copy(n.position)
  }
}
export function rememberPose(vrm) {
  for (const n of bones(vrm)) {
    const k = kept.get(n)
    if (!k)
      continue
    k.last.copy(n.quaternion)
    k.lastPos.copy(n.position)
  }
}

const q = new Quaternion(), q2 = new Quaternion(), e = new Euler(), v = new Vector3()
export function poseStand(vrm) {
  const s = MOVE.stand
  if (s < 0.001)
    return
  const h = vrm.humanoid
  const w = Math.min(1, MOVE.speed / WALK_SPEED) // 歩いている度合い
  const p = MOVE.phase, sin = Math.sin(p), cos = Math.cos(p)
  const to = (name, x, y = 0, z = 0) => {
    const n = h.getNormalizedBoneNode(name)
    if (n)
      n.quaternion.slerp(q.setFromEuler(e.set(x, y, z)), s)
  }
  // 腰: 立った高さへ。1 歩ごとに少し沈む
  const hips = h.getNormalizedBoneNode('hips')
  if (hips) {
    hips.position.lerp(v.copy(HIPS_REST).setY(HIPS_REST.y - GAIT.bob * w * Math.abs(cos)), s)
    hips.quaternion.slerp(q.setFromEuler(e.set(0, 0.06 * w * sin, 0)), s)
  }
  to('spine', 0.04 * w)
  to('chest', 0)
  to('upperChest', 0)
  to('neck', 0)
  to('head', 0)
  // 脚: +X 回りで足先が後ろへ。膝は前へ振る間だけ曲げる
  to('leftUpperLeg', -GAIT.leg * w * sin)
  to('rightUpperLeg', GAIT.leg * w * sin)
  to('leftLowerLeg', 0.05 + GAIT.knee * w * Math.max(0, cos))
  to('rightLowerLeg', 0.05 + GAIT.knee * w * Math.max(0, -cos))
  to('leftFoot', 0)
  to('rightFoot', 0)
  // 腕: 下ろしてから（Z 回り）、脚と逆に前後へ振る（親の向きの X 回り）
  const arm = (name, side, swing) => {
    const n = h.getNormalizedBoneNode(name)
    if (!n)
      return
    q.setFromEuler(e.set(swing, 0, 0)).multiply(q2.setFromEuler(e.set(0, 0, -side * GAIT.armDown)))
    n.quaternion.slerp(q, s)
  }
  arm('leftUpperArm', 1, GAIT.arm * w * sin)
  arm('rightUpperArm', -1, -GAIT.arm * w * sin)
  to('leftLowerArm', 0, -GAIT.elbow)
  to('rightLowerArm', 0, GAIT.elbow)
}
