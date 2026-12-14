import { Vector3 } from 'three'

/*
 * 長押しの演出の進行役。段階は 踊る → ためる（押している間）→ 跳ぶ（離した瞬間から）→ 着地 → 踊る。
 * 1 つの時間軸で、シオンの姿勢（pose.js）・虹の輪（ripples.js）・足もとの光・画面の揺れを同時に動かす。
 */

/** 調整値（leva から書き換える） */
export const CHARGE = {
  /** 何秒でためが満タンになるか */
  fill: 1.5,
  /** 踊りからしゃがみへ重ねる秒数 */
  blendIn: 0.3,
  /** 跳ぶ高さ（m）: ためが空・満タンのとき */
  minHeight: 0.12,
  maxHeight: 0.38,
  /** 画面の揺れの強さ（画素） */
  shake: 10,
}

/** 左右がこの秒数以内に続けて着いたら、虹の輪は 1 本にまとめる（2 本出すと少しずれて二重に見える） */
const STEP_MERGE = 0.25

/** 着地を拾うしきい値（足首の高さ、m）。上げた: これより上、着いた: これより下。踊りの 48 秒の計測から */
const STEP_UP = 0.13
const STEP_DOWN = 0.105
/** 蹴り出しの秒数・着地で沈んで戻る秒数・踊りへ戻し始める/戻し終える秒数 */
const PUSH = 0.12
const ABSORB_DOWN = 0.09
const ABSORB_UP = 0.4
const BACK = [0.25, 0.65]
/** 腕を振り上げきる秒数（離してから）。前を通る間が長いと、正面のカメラからは腕が縮んで見える */
const ARM_SWING = 0.2
const G = 9.8
/** 押した瞬間の姿勢から、しゃがみへ移す秒数（着地の途中で押しても跳ばない） */
const SNAP_FADE = 0.25

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const mix = (a, b, t) => a + (b - a) * t

function lerpDir(out, a, b, t) {
  return out.copy(a).lerp(b, t).normalize()
}

export function createController(poser, field) {
  const P = poser
  const stand = P.restHips.y
  const st = {
    phase: 'dance', t: 0, w: 0, charge: 0, height: 0, v0: 0,
    flashDone: false, flash: 0, shake: 0, flare: 0, glow: 0, snapT: Infinity,
  }
  const params = {
    hips: new Vector3(),
    lean: 0,
    curl: [0, 0, 0, 0, 0],
    ankles: [new Vector3(), new Vector3()],
    toe: 0,
    arms: [0, 1].map(() => ({ upper: new Vector3(), lower: new Vector3() })),
  }
  // 足（ワールド）: 着地の検出と、両足の真ん中（虹の輪の出る所）を求める
  const feet = [0, 1].map(() => ({ pos: new Vector3(), y: 0, armed: false, ready: false }))
  // 両足の真ん中（シオンの真下）: 虹の輪の出る所・縮む先・光の芯の位置
  const center = { pos: new Vector3() }
  const step = { clock: 0, lastAt: -1, last: null }
  const _v = new Vector3()
  const _w = new Vector3()

  // 姿勢の部品（左右は s = ±1 を掛けて使う）
  const HUG_UP = new Vector3(0.3, -0.5, 0.85)
  const HUG_LOW = new Vector3(-0.5, -0.25, 0.85)
  const V_UP = new Vector3(0.5, 0.85, 0.15)
  // 跳ぶときの腕の通り道: 抱える → 真下へ伸ばす → 前・斜め上 → 上に V（腕は伸ばしたまま、下を通って前から振り上げる。
  // 前で水平に止まるとゾンビの手に見えるので、前の点は斜め上に置く）
  const STRAIGHT_DOWN = new Vector3(0.2, -1, 0.3)
  const FORWARD = new Vector3(0.3, 0.55, 0.8)
  const OPEN_UP = new Vector3(0.5, -0.65, 0.55)
  const OPEN_LOW = new Vector3(0.35, -0.7, 0.6)
  const DOWN_UP = new Vector3(0.8, -0.4, 0.3)
  const DOWN_LOW = new Vector3(0.6, -0.5, 0.45)
  const _d = [new Vector3(), new Vector3()]

  /** 向きの列 keys を t（0〜1）でたどる（左右は s で反転） */
  function path(out, keys, s, t) {
    const n = keys.length - 1
    const i = Math.min(n - 1, Math.floor(t * n))
    return lerpDir(out, mirror(keys[i], s), mirror(keys[i + 1], s, 1), t * n - i)
  }

  function setArms(fn) {
    params.arms.forEach((arm, i) => {
      const s = i === 0 ? 1 : -1
      fn(arm, s)
    })
  }
  /** 左右を反転した向き。slot = 一時の置き場（同じ式で 2 つ使うときは 0 と 1 に分ける） */
  function mirror(v, s, slot = 0) {
    return _d[slot].set(v.x * s, v.y, v.z)
  }
  function stance(y = P.ankleY, forward = 0.03) {
    params.ankles[0].set(0.15, y, P.restHips.z + forward)
    params.ankles[1].set(-0.15, y, P.restHips.z + forward)
  }

  /** しゃがんでためる姿勢。c = ため（0〜1）、time = 震えの時刻 */
  function crouch(c, time) {
    // 震え: 遅い揺れ（息）と速い揺れ（力み）を 8:1 の周期で重ね、ためるほど強く
    const slow = Math.sin(time * 2.6) * 0.004
    const fast = (Math.sin(time * 21) + Math.sin(time * 33.7) * 0.6) * 0.0018 * c
    params.hips.set(P.restHips.x + fast, stand - (0.34 + 0.1 * c) + slow + fast, P.restHips.z - 0.06)
    params.lean = 0.5 + 0.12 * c
    params.curl = [0.22, 0.22, 0.15, 0.25 + 0.1 * c, 0.12]
    stance()
    params.toe = 0
    setArms((arm, s) => {
      arm.upper.copy(mirror(HUG_UP, s))
      arm.lower.copy(mirror(HUG_LOW, s))
    })
  }

  /** 抱える → 真下 → 前・斜め上 → V を ARM_SWING 秒で（終わりは減速） */
  function swingArms(u) {
    const a = 1 - (1 - Math.min(1, u / ARM_SWING)) ** 2
    setArms((arm, s) => {
      path(arm.upper, [HUG_UP, STRAIGHT_DOWN, FORWARD, V_UP], s, a)
      path(arm.lower, [HUG_LOW, STRAIGHT_DOWN, FORWARD, V_UP], s, a)
    })
  }

  function jump(u) {
    const c = st.charge
    if (u < PUSH) {
      // 蹴り出し: しゃがみから一気に伸びる（加速するので 2 乗）
      const e = (u / PUSH) ** 2
      crouch(c, st.t)
      params.hips.y = mix(params.hips.y, stand + 0.03, e)
      params.lean = mix(params.lean, -0.08, e)
      params.curl = params.curl.map((a, i) => mix(a, [-0.05, -0.05, 0, -0.12, -0.12][i], e))
      params.toe = mix(0, 0.6, e)
      swingArms(u)
      return
    }
    // 宙: 重力どおりの放物線
    const tf = u - PUSH
    const air = (2 * st.v0) / G
    const prog = Math.min(1, tf / air)
    const y = stand + 0.03 + st.v0 * tf - 0.5 * G * tf * tf
    if (tf > 0.05 && y <= stand) {
      st.phase = 'land'
      st.t = 0
      return land(0, true)
    }
    params.hips.set(P.restHips.x, y, P.restHips.z)
    params.lean = mix(-0.08, 0.15, prog)
    params.curl = [mix(-0.05, 0.05, prog), mix(-0.05, 0.05, prog), 0, mix(-0.12, 0.1, prog), mix(-0.12, 0, prog)]
    // 膝を引き上げる（宙の真ん中でいちばん）
    const tuck = 0.2 * Math.sin(Math.PI * prog) * (0.5 + st.height)
    const hipY = y + P.sides[0].hipOffset.y
    params.ankles[0].set(0.12, hipY - P.legLen * 0.98 + tuck, P.restHips.z + 0.04 + tuck * 0.4)
    params.ankles[1].set(-0.12, hipY - P.legLen * 0.98 + tuck, P.restHips.z + 0.04 + tuck * 0.4)
    params.toe = mix(0.6, 0.1, smooth(0.5, 1, prog))
    // 腕: 振り上げて V、落ち始めたら前・斜め下へ下ろす（着地の釣り合い。真横を通すと T ポーズに見える）
    swingArms(u)
    const down = smooth(0.45, 0.9, prog)
    setArms((arm, s) => {
      if (down > 0) {
        lerpDir(arm.upper, arm.upper, mirror(OPEN_UP, s, 1), down)
        lerpDir(arm.lower, arm.lower, mirror(OPEN_LOW, s, 1), down)
      }
    })
  }

  function land(ul, first = false) {
    const D = 0.08 + 0.14 * st.height
    const off = ul < ABSORB_DOWN
      ? D * Math.sin((Math.PI / 2) * (ul / ABSORB_DOWN))
      : D * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, (ul - ABSORB_DOWN) / ABSORB_UP)))
    params.hips.set(P.restHips.x, stand - off, P.restHips.z)
    params.lean = 0.08 + off * 1.8
    // 首と頭で前傾・丸めを打ち消し、顔は少し下（0.15 rad）を向く程度に保つ（沈むたびに顔が床を向くと、髪で顔が隠れる）
    const back = 0.15 - params.lean - 2 * (0.05 + off)
    params.curl = [0.05 + off, 0.05 + off, 0, back * 0.5, back * 0.5]
    stance()
    params.toe = 0
    const open = smooth(0, 0.3, ul)
    setArms((arm, s) => {
      lerpDir(arm.upper, mirror(OPEN_UP, s), mirror(DOWN_UP, s, 1), open)
      lerpDir(arm.lower, mirror(OPEN_LOW, s), mirror(DOWN_LOW, s, 1), open)
    })
    if (first) {
      // 着地: 足もとの真ん中から虹の輪を 1 本
      field.step(center.pos.x, center.pos.z, 2.5)
      st.shake = Math.max(st.shake, 0.35 + 0.3 * st.charge)
    }
  }

  return {
    state: st,
    /** 押した（ためを始める）。踊り中・着地中だけ受け付ける */
    press() {
      if (st.phase !== 'dance' && st.phase !== 'land') return false
      // 着地の途中で押すと、重ねる姿勢が着地からしゃがみへ一度に替わる。今の姿勢を写し、そこから移す
      if (st.phase === 'land') {
        P.snapshot()
        st.snapT = 0
      }
      st.phase = 'charge'
      st.t = 0
      st.charge = 0
      return true
    },
    /** 離した（跳ぶ） */
    release() {
      if (st.phase !== 'charge') return
      st.phase = 'jump'
      st.t = 0
      st.height = mix(CHARGE.minHeight, CHARGE.maxHeight, st.charge)
      st.v0 = Math.sqrt(2 * G * st.height)
      st.flashDone = false
      // 吸い込んだ虹の輪を、元の所へ（ぶわんと行き過ぎてから）戻す
      field.release(st.charge)
    },

    /** 踊りを再生した直後・VRM を更新する前に呼ぶ。姿勢を重ね、足の位置を拾う */
    pose(vrm, dt) {
      st.t += dt
      if (st.phase === 'charge') {
        st.charge = Math.min(1, st.t / CHARGE.fill)
        st.w = Math.min(1, st.w + dt / CHARGE.blendIn)
        crouch(st.charge, st.t)
      } else if (st.phase === 'jump') {
        st.w = Math.min(1, st.w + dt / 0.12)
        jump(st.t)
      } else if (st.phase === 'land') {
        land(st.t)
        st.w = 1 - smooth(BACK[0], BACK[1], st.t)
        if (st.t >= BACK[1]) {
          st.phase = 'dance'
          st.w = 0
        }
      } else {
        st.w = Math.max(0, st.w - dt / CHARGE.blendIn)
      }
      if (st.w > 0) {
        P.build(params)
        P.apply(st.w * st.w * (3 - 2 * st.w))
      }
      if (st.snapT < SNAP_FADE) {
        st.snapT += dt
        P.fromSnapshot(smooth(0, SNAP_FADE, st.snapT))
      }

      // 足の位置（ワールド）: 足首とつま先の中点
      step.clock += dt
      let stepped = 0
      for (let i = 0; i < 2; i++) {
        const sd = P.sides[i]
        const f = feet[i]
        sd.foot.getWorldPosition(_v)
        if (sd.toes) _v.add(sd.toes.getWorldPosition(_w)).multiplyScalar(0.5)
        // 足首の高さは、シオンを持ち上げた分（ShionDancer）を引いて比べる（しきい値は持ち上げる前に測った）
        const footY = sd.foot.getWorldPosition(_w).y - vrm.scene.position.y
        // 着地: 踊っている間だけ拾う（しゃがみ・ジャンプの間は拾わない）
        if (st.phase === 'dance' && st.w < 0.05 && f.ready) {
          if (footY > STEP_UP) f.armed = true
          else if (f.armed && footY < STEP_DOWN) {
            f.armed = false
            stepped = Math.max(stepped, (f.y - footY) / Math.max(dt, 1e-3))
          }
        } else {
          f.armed = false
        }
        f.pos.copy(_v)
        f.y = footY
        f.ready = true
      }
      center.pos.addVectors(feet[0].pos, feet[1].pos).multiplyScalar(0.5)
      // 着地の虹の輪: 真ん中から。左右が続けて着いたら 1 本にまとめ、その分明るくする
      if (stepped > 0) {
        if (step.last && step.clock - step.lastAt < STEP_MERGE && step.last.mode === 'out') {
          step.last.rainbow0 = Math.min(1.8, step.last.rainbow0 + 0.3)
        } else {
          step.last = field.step(center.pos.x, center.pos.z, stepped)
          step.lastAt = step.clock
        }
      }

      // 解放の光と画面の揺れ: 蹴り出しのいちばん強い所で
      if (st.phase === 'jump' && !st.flashDone && st.t >= PUSH * 0.6) {
        st.flashDone = true
        st.flash = 1
        st.shake = 1
      }
      void vrm
    },

    /** 毎フレーム（姿勢の後）: 虹の輪を進め、光の芯・揺れを決める */
    update(dt) {
      const pulling = st.phase === 'charge'
      const absorbed = field.update(dt, pulling, center.pos)
      // 光の芯は真ん中に 1 つ（虹の輪が縮んで集まる所）。吸い込んだ輪の分だけ一瞬強く光る
      st.flare = st.flare * Math.exp(-dt * 5) + absorbed * 0.35
      const flick = 0.75 + 0.25 * Math.sin(st.t * 23) * Math.sin(st.t * 2.9)
      const hold = pulling ? st.charge * flick : 0
      st.glow = Math.min(3, hold + st.flare + st.flash * 1.6)
      st.flash *= Math.exp(-dt * 7)
      st.shake *= Math.exp(-dt * 10)
      // 光の芯の位置（stage の core と足もとの点光源）
      return center.pos
    },
  }
}
