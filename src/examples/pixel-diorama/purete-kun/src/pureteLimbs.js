import { Matrix4, Quaternion, Vector3 } from 'three'

/** 腕と耳の動き（glb に足した骨 {L,R}_PK_Arm_Root/Tip・{L,R}_PK_Ear_Base/Tip を回す。作り方 sinn-purete の scripts/assets/purete-sheet/add_limb_bones.mjs）
 * 角度はラジアン。向きはモデルの座標（正面 +z、L = +x）で決め、骨の座標に直して回す */
export const LIMBS = {
  /** 手を振る: 振る側（"R" = キャラクターの右手 = 見る人から左）、上げる速さ（1/秒）、
   * 肩（腕の上の端）から横へ上げる角度、少し前へ出す角度、肩から左右に振る幅、腕の中ほどから先が遅れてついてくる幅と遅れ、振る回数（回/秒）。
   * 腕と体は肩だけでつながり、肩より下はすき間で分けてある（sinn-purete の scripts/assets/purete-sheet/arm_shoulder.py）。
   * fill = 体の側面の、腕のふくらみの形のへこみを戻し始める・戻し終える上げ角度（ラジアン。腕を下ろすとへこみは腕で隠れる） */
  wave: { side: 'R', ease: 5, raise: 2.0, front: 0.2, swing: 0.25, follow: 0.35, lag: 0.9, rate: 2, fill: [0.2, 0.9] },
  /** 耳: ばねの固さ（揺れの回数/秒）と減り方（0〜1。小さいほど長く揺れる）、ぴょこの強さ（初めの速さ）、付け根と先の分け方、ひとりでに動く間隔（秒） */
  ear: { hz: 4.2, damp: 0.22, kick: 10, base: 0.55, tip: 0.75, every: [3.5, 8] },
}
const SIDES = ['L', 'R']
const Z = new Vector3(0, 0, 1), BACK = new Vector3(-1, 0, 0)
const qa = new Quaternion(), qb = new Quaternion(), va = new Vector3(), ONE = new Quaternion()
/** 決まった乱数（撮影で毎回同じになるように） */
const rand = (n) => {
  const x = Math.sin(n * 91.7 + 47.3) * 43758.5453
  return x - Math.floor(x)
}

/** 骨が無い glb（前の形など）では null */
export function makeLimbs(body) {
  const sk = body.skeleton
  const find = (name) => sk.bones.findIndex((b) => b.name === name)
  // 骨の親の、読み込む前の姿勢での向き（網目の座標）。回す軸を親の座標に直すのに使う。足した骨は親と同じ向きで置いてある
  const axisIn = (i, axis) => {
    const parent = sk.bones[i].parent
    const pi = sk.bones.indexOf(parent)
    const m = new Matrix4().copy(sk.boneInverses[pi]).invert()
    const r = new Quaternion()
    m.decompose(new Vector3(), r, new Vector3())
    return axis.clone().applyQuaternion(r.invert()).normalize()
  }
  const side = (s) => {
    const ids = ['Arm_Root', 'Arm_Tip', 'Ear_Base', 'Ear_Tip'].map((n) => find(`${s}_PK_${n}_jnt`))
    if (ids.some((i) => i < 0))
      return null
    const [aRoot, aTip, eBase, eTip] = ids.map((i) => sk.bones[i])
    // 肩の中心で、付け根の回転の途中まで回る骨（Mid1, Mid2…。腕と体の境目が縮んで折れないように。無い glb もある）
    const mids = []
    for (let k = 1, i = find(`${s}_PK_Arm_Mid1_jnt`); i >= 0; k++, i = find(`${s}_PK_Arm_Mid${k}_jnt`))
      mids.push(sk.bones[i]);
    // 外へ開く向きの回転軸（out）: 下を向いた腕は L（+x）なら +z まわりで外へ上がる。上を向いた耳はその逆まわりで外へ倒れる
    const out = Z.clone().multiplyScalar(s === 'L' ? 1 : -1)
    return {
      aRoot, aTip, eBase, eTip, mids,
      // 腕: 外へ開く軸と、前へ出す軸（-x まわりで、下を向いた腕が前へ出る。左右同じ）
      axOut: axisIn(ids[0], out), axUp: axisIn(ids[0], BACK),
      axBase: axisIn(ids[2], out.clone().negate()), axEarTip: axisIn(ids[3], out.clone().negate()),
      ear: { a: 0, v: 0 },
    }
  }
  const L = side('L'), R = side('R')
  if (!L || !R)
    return null
  const parts = { L, R }
  const state = { wave: 0, nextTwitch: LIMBS.ear.every[0], n: 0 }
  /** 体のへこみを戻す割合（0〜1。pureteSoft の pkFill に渡す） */
  const fill = { L: 0, R: 0 }

  const twitch = (s, power = 1) => {
    parts[s].ear.v += LIMBS.ear.kick * power
  }

  return {
    twitch,
    fill,
    /** 1 コマ進める */
    step(dt, t, opt) {
      const W = LIMBS.wave, E = LIMBS.ear
      state.wave += ((opt.wave ? 1 : 0) - state.wave) * (1 - Math.exp(-dt * W.ease))
      const w = state.wave * state.wave * (3 - 2 * state.wave)
      // 耳: ひとりでにときどき動く（どちらか片方、ときどき両方）
      if (opt.ears && t >= state.nextTwitch) {
        state.n += 1
        const r = rand(state.n)
        if (r < 0.2)
          (twitch('L', 0.8), twitch('R', 0.8))
        else
          twitch(r < 0.6 ? 'L' : 'R')
        state.nextTwitch = t + E.every[0] + (E.every[1] - E.every[0]) * rand(state.n + 0.37)
      }
      if (t < state.nextTwitch - E.every[1] - 1)
        state.nextTwitch = t + E.every[0]
      const K = (2 * Math.PI * E.hz) ** 2, C = 2 * E.damp * Math.sqrt(K)
      for (const s of SIDES) {
        const p = parts[s], e = p.ear
        // ばね（小さく刻んで安定させる）
        for (let k = 0, n = Math.ceil(dt / 0.008), h = dt / Math.max(1, n); k < n; k++) {
          e.v += (-K * e.a - C * e.v) * h
          e.a += e.v * h
        }
        p.eBase.quaternion.setFromAxisAngle(p.axBase, e.a * E.base)
        p.eTip.quaternion.setFromAxisAngle(p.axEarTip, e.a * E.tip)
        const on = s === W.side ? w : 0
        const ph = t * W.rate * Math.PI * 2
        // 付け根: 少し前へ出してから、横へ上げる・左右に振る（どちらも肩の座標の軸）
        const up = on * (W.raise + W.swing * Math.sin(ph))
        qa.setFromAxisAngle(p.axOut, up)
        const f = Math.min(1, Math.max(0, (up - W.fill[0]) / (W.fill[1] - W.fill[0])))
        fill[s] = f * f * (3 - 2 * f)
        qb.setFromAxisAngle(p.axUp, on * W.front)
        p.aRoot.quaternion.multiplyQuaternions(qa, qb)
        p.mids.forEach((b, k) => b.quaternion.slerpQuaternions(ONE, p.aRoot.quaternion, (k + 1) / (p.mids.length + 1)))
        // 先: 付け根と同じ「左右」の向きに遅れて振る（軸を付け根の回転のぶん戻して、先の骨の座標に直す）
        va.copy(p.axOut).applyQuaternion(qa.copy(p.aRoot.quaternion).invert())
        p.aTip.quaternion.setFromAxisAngle(va, on * W.follow * Math.sin(ph - W.lag))
      }
    },
  }
}
