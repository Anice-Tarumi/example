import { Matrix4, Quaternion, Vector3 } from 'three'

/*
 * シオンの「しゃがんでためる・跳ぶ・着地する」姿勢を、骨の向きから組み立てる（素材のモーションは使わない）。
 * 踊り（VRMA）を再生した後の正規化した骨に、重み w で重ねる（slerp）。w = 0 なら踊りのまま。
 *
 * 座標はシオンの体の向き（VRM 1.0: 前 = +Z、左 = +X、上 = +Y）。単位は m。
 * - 脚: 2 本の骨の IK。足首の位置を決めると、膝を前（少し外）に出して太もも・すねの向きを解く。
 *   膝の曲がる軸を太ももとすねでそろえる（ねじれない）
 * - 胴・首・頭: 前へ丸める角度（X 軸まわり）
 * - 腕: 上腕・前腕を向ける方向。前腕は上腕からの最小の回転で向ける（ひじがねじれない）
 */

const _m = new Matrix4()
const _q = new Quaternion()
const _q2 = new Quaternion()
const _v = new Vector3()
const _a = new Vector3()
const _b = new Vector3()
const _x = new Vector3()
const _y = new Vector3()
const _z = new Vector3()
const _n = new Vector3()
const _bend = new Vector3()
const _hip = new Vector3()
const _knee = new Vector3()
const _thigh = new Vector3()
const _shin = new Vector3()
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)

const TORSO = ['spine', 'chest', 'upperChest', 'neck', 'head']

/** 角度 a（ラジアン）だけ X 軸まわり（前へ丸める向き = 正）に回した回転 */
function rotX(out, a) {
  return out.setFromAxisAngle(X, a)
}

export function createPoser(vrm) {
  const h = vrm.humanoid
  const node = (n) => h.getNormalizedBoneNode(n)
  const hips = node('hips')
  const restHips = hips.position.clone()
  const torso = TORSO.map(node).filter(Boolean)
  const sides = [
    { s: 1, p: 'left' },
    { s: -1, p: 'right' },
  ].map(({ s, p }) => {
    const upperLeg = node(`${p}UpperLeg`), lowerLeg = node(`${p}LowerLeg`), foot = node(`${p}Foot`)
    const upperArm = node(`${p}UpperArm`), lowerArm = node(`${p}LowerArm`), hand = node(`${p}Hand`)
    return {
      s, upperLeg, lowerLeg, foot, toes: node(`${p}Toes`),
      shoulder: node(`${p}Shoulder`), upperArm, lowerArm, hand,
      hipOffset: upperLeg.position.clone(),
      L1: lowerLeg.position.length(),
      L2: foot.position.length(),
      restThigh: lowerLeg.position.clone().normalize(),
      restUpperArm: lowerArm.position.clone().normalize(),
      restLowerArm: hand.position.clone().normalize(),
    }
  })
  // 立った時の足首の高さ（T ポーズの各骨の長さから）
  const ankleY = restHips.y + sides[0].hipOffset.y + sides[0].lowerLeg.position.y + sides[0].foot.position.y
  const legLen = sides[0].L1 + sides[0].L2

  // 組み立てた姿勢（骨ごとのローカル回転）
  const target = new Map()
  const hipsPos = new Vector3()
  const worldOf = new Map()

  function setLocal(bone, worldQ) {
    // ローカル = 親のワールドの逆 × 自分のワールド（親が組み立て済みの骨でなければ、親は回っていない扱い）
    const pw = worldOf.get(bone.parent)
    const local = target.get(bone) ?? new Quaternion()
    local.copy(worldQ)
    if (pw) local.premultiply(_q2.copy(pw).invert())
    target.set(bone, local)
    worldOf.set(bone, (worldOf.get(bone) ?? new Quaternion()).copy(worldQ))
  }
  function setLocalDirect(bone, localQ) {
    const local = target.get(bone) ?? new Quaternion()
    local.copy(localQ)
    target.set(bone, local)
    const pw = worldOf.get(bone.parent)
    const w = worldOf.get(bone) ?? new Quaternion()
    w.copy(localQ)
    if (pw) w.premultiply(pw)
    worldOf.set(bone, w)
  }

  /** X 軸（膝・ひじの曲がる軸）と骨の向き（子へ向かう方向）から、骨のワールドの回転を作る（骨は −Y 向き） */
  function legBasis(out, hinge, dir) {
    _y.copy(dir).negate()
    _z.crossVectors(hinge, _y)
    _m.makeBasis(hinge, _y, _z)
    return out.setFromRotationMatrix(_m)
  }

  /**
   * 姿勢を組み立てる。p:
   * - hips: Vector3（腰の位置）・lean（腰の前傾）・curl（背骨〜頭の丸め、TORSO の順の配列）
   * - ankles: [左, 右] の足首の位置・toe: つま先を伸ばす角度（正 = 下へ伸ばす）
   * - arms: [左, 右] の { upper, lower }（向ける方向。左右とも体の座標で渡す）
   */
  function build(p) {
    worldOf.clear()
    hipsPos.copy(p.hips)
    const hipsQ = rotX(_q, p.lean)
    setLocalDirect(hips, hipsQ)
    torso.forEach((b, i) => setLocalDirect(b, rotX(_q, p.curl[i] ?? 0)))

    for (let i = 0; i < 2; i++) {
      const sd = sides[i]
      // 股関節の位置
      _hip.copy(sd.hipOffset).applyQuaternion(worldOf.get(hips)).add(hipsPos)
      const ankle = p.ankles[i]
      _n.subVectors(ankle, _hip)
      const d = Math.min(Math.max(_n.length(), Math.abs(sd.L1 - sd.L2) + 1e-3), sd.L1 + sd.L2 - 1e-4)
      _n.normalize()
      // 膝を出す向き: 前、少し外。股関節〜足首の線に垂直にする
      _bend.set(sd.s * 0.28, 0, 1).normalize()
      _bend.addScaledVector(_n, -_bend.dot(_n)).normalize()
      const cosA = (sd.L1 * sd.L1 + d * d - sd.L2 * sd.L2) / (2 * sd.L1 * d)
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA))
      _thigh.copy(_n).multiplyScalar(cosA).addScaledVector(_bend, sinA)
      _knee.copy(_hip).addScaledVector(_thigh, sd.L1)
      _shin.copy(_hip).addScaledVector(_n, d).sub(_knee).normalize()
      // 曲がる軸 = 曲げの面の法線（太もも・すねで共通）
      _x.crossVectors(_bend, _n).normalize()
      setLocal(sd.upperLeg, legBasis(_q, _x, _thigh))
      setLocal(sd.lowerLeg, legBasis(_q, _x, _shin))
      // 足: 床と平行（膝の向きに少し合わせてつま先を外へ）＋ つま先を伸ばす角度
      _q.setFromAxisAngle(Y, sd.s * 0.18).multiply(rotX(_q2, p.toe ?? 0))
      setLocal(sd.foot, _q)
      if (sd.toes) setLocalDirect(sd.toes, _q.identity())
    }

    for (let i = 0; i < 2; i++) {
      const sd = sides[i]
      const arm = p.arms[i]
      if (sd.shoulder) setLocalDirect(sd.shoulder, _q.identity())
      // 上腕: 休みの向き（T ポーズの横）から、向けたい方向への最小の回転
      _a.copy(arm.upper).normalize()
      setLocal(sd.upperArm, _q.setFromUnitVectors(sd.restUpperArm, _a))
      // 前腕: 上腕のまっすぐ先から、向けたい方向への最小の回転を、上腕の回転に重ねる
      _b.copy(sd.restLowerArm).applyQuaternion(worldOf.get(sd.upperArm))
      _v.copy(arm.lower).normalize()
      _q.setFromUnitVectors(_b, _v).multiply(worldOf.get(sd.upperArm))
      setLocal(sd.lowerArm, _q)
      setLocalDirect(sd.hand, _q.identity())
    }
  }

  // 写し（snapshot）: ある瞬間の姿勢を覚え、そこから今の姿勢へ移す（段階が急に変わったときに跳ばないように）
  const posed = [hips, ...torso]
  for (const sd of sides) {
    for (const b of [sd.upperLeg, sd.lowerLeg, sd.foot, sd.toes, sd.shoulder, sd.upperArm, sd.lowerArm, sd.hand]) if (b) posed.push(b)
  }
  const snap = { quats: posed.map(() => new Quaternion()), hips: new Vector3() }

  /** 今の骨の向き（前のフレームで最後に決まった姿勢）を写す */
  function snapshot() {
    posed.forEach((b, i) => snap.quats[i].copy(b.quaternion))
    snap.hips.copy(hips.position)
  }
  /** 写しから今の姿勢へ k（0 = 写しのまま、1 = 今の姿勢）だけ移す */
  function fromSnapshot(k) {
    if (k >= 1) return
    posed.forEach((b, i) => b.quaternion.copy(_q.copy(snap.quats[i]).slerp(b.quaternion, k)))
    hips.position.lerpVectors(snap.hips, hips.position, k)
  }

  /** 踊りの姿勢に、組み立てた姿勢を重み w で重ねる */
  function apply(w) {
    if (w <= 0) return
    for (const [bone, q] of target) bone.quaternion.slerp(q, w)
    hips.position.lerp(hipsPos, w)
  }

  return { build, apply, snapshot, fromSnapshot, restHips, ankleY, legLen, sides, hips }
}
