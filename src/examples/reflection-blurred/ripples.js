import { Vector4 } from 'three'
import { Fn, Loop, float, uniformArray, max, abs, pow } from 'three/tsl'

/*
 * 床の虹の輪。元の example は床の中心から一定の間隔で輪が広がり続けるが、ここでは輪を 1 本ずつ
 * 「中心・半径・明るさ」で持ち、着地のたびに足もとから出す。床の画素ごとに全部の輪を足し合わせて描く。
 * 長押しの「縮んで吸い込まれる」は半径を減らすだけで書ける。吸い込む前の中心・半径を覚えておき、
 * 離したら行き過ぎてから（ばね）そこへ戻す。
 */

/** 同時に持つ輪の最大数。床の 1 画素ごとに全部を足すので、増やすほど重い */
export const MAX_RINGS = 24

/** 輪の調整値（leva から書き換える） */
export const RIPPLE = {
  /** 着地の輪の広がる速さ（m/s）・消える速さ（秒） */
  stepSpeed: 0.9,
  rainbowLife: 3.5,
  /** 長押しで縮む速さ（1 秒あたり、半径に対する比）・中心が足もとへ寄る速さ */
  pull: 2.6,
  /** 離したとき、元の半径より余計に広がる量（m。ためが満タンのとき）・戻るばね（減り方・振動の速さ） */
  boom: 1.4,
  returnDamp: 3.2,
  returnFreq: 7,
}

/** 戻るのにかける秒数（これを過ぎたら普通に広がる）・「ぶわん」の山が来る秒数 */
const RETURN_TIME = 1.3
const BOOM_PEAK = 0.22

/**
 * 輪を管理する（CPU 側）。毎フレーム update() で動かし、uniform の配列に書き込む。
 * 1 本の輪 = { x, z, r, rainbow（明るさ）, rainbow0, speed, age,
 *   mode: 'out'（広がる）| 'pull'（足もとへ縮む）| 'return'（元の所へ戻る）, origin: 縮む前の { x, z, r } }
 */
export function createRippleField() {
  const shape = Array.from({ length: MAX_RINGS }, () => new Vector4())
  const uShape = uniformArray(shape, 'vec4') // (中心 x, 中心 z, 半径, 明るさ)
  const rings = []

  function add(ring) {
    if (rings.length >= MAX_RINGS) {
      // いちばん暗い輪を捨てる
      let weakest = 0
      for (let i = 1; i < rings.length; i++) if (rings[i].rainbow < rings[weakest].rainbow) weakest = i
      rings.splice(weakest, 1)
    }
    const g = { age: 0, mode: 'out', origin: null, boost: 1, ...ring }
    rings.push(g)
    return g
  }

  return {
    rings,
    uShape,
    /** 着地の輪。speed = 足の下向きの速さ（m/s）。強く踏むほど明るい */
    step(x, z, speed) {
      const rainbow0 = Math.min(1.5, Math.max(0.6, speed / 1.2))
      return add({ x, z, r: 0, rainbow: rainbow0, rainbow0, speed: RIPPLE.stepSpeed })
    },
    /** 離した。縮めた輪を、元の所へ（行き過ぎてから）戻し始める。charge = ためた量（0〜1） */
    release(charge) {
      for (const g of rings) {
        if (g.mode !== 'pull') continue
        g.mode = 'return'
        g.t = 0
        g.from = { x: g.x, z: g.z, r: g.r }
        g.boom = RIPPLE.boom * (0.35 + 0.65 * charge)
      }
    },
    /**
     * dt 秒進める。pulling = 長押し中、target = 輪が縮む先 {x, z}。
     * 吸い込まれた輪の明るさの合計を返す（光の芯を強める量）
     */
    update(dt, pulling, target) {
      let absorbed = 0
      for (let i = rings.length - 1; i >= 0; i--) {
        const g = rings[i]
        if (pulling && g.mode !== 'pull') {
          // 縮み始め: 元の所を覚える（戻る途中で押し直したら、覚えた所はそのまま）
          if (g.mode === 'out') g.origin = { x: g.x, z: g.z, r: g.r }
          g.mode = 'pull'
          g.held = false
        }
        if (g.mode === 'pull') {
          // 縮んでいる間は年を取らない（戻ったとき、縮む前と同じ明るさで続く）
          const a = 1 - Math.exp(-RIPPLE.pull * 2 * dt)
          g.x += (target.x - g.x) * a
          g.z += (target.z - g.z) * a
          // 大きい輪ほど速く縮む（どの輪もほぼ同じ時間で足もとに着く）
          g.r = Math.max(0, g.r - (0.15 + g.r) * RIPPLE.pull * dt)
          if (g.r <= 0.02) {
            g.r = 0
            g.x = target.x
            g.z = target.z
            if (!g.held) absorbed += g.rainbow
            g.held = true
          }
          g.boost = 1
          continue
        }
        if (g.mode === 'return') {
          // ばね: 0 → 1 を行き過ぎながら近づく。半径はさらに「ぶわん」と一度大きく膨らんでから戻る
          g.t += dt
          const p = 1 - Math.exp(-RIPPLE.returnDamp * g.t) * Math.cos(RIPPLE.returnFreq * g.t)
          const o = g.origin, fr = g.from
          g.x = fr.x + (o.x - fr.x) * p
          g.z = fr.z + (o.z - fr.z) * p
          const u = g.t / BOOM_PEAK
          g.r = Math.max(0, fr.r + (o.r - fr.r) * p + g.boom * u * Math.exp(1 - u))
          g.boost = 1 + 1.2 * Math.exp(-g.t / 0.35)
          if (g.t >= RETURN_TIME) {
            g.mode = 'out'
            g.origin = null
          }
          continue
        }
        g.age += dt
        g.r += g.speed * dt
        g.boost = 1
        g.rainbow = g.rainbow0 * Math.exp(-g.age / RIPPLE.rainbowLife)
        if (g.rainbow < 0.03) {
          rings.splice(i, 1)
          continue
        }
      }
      for (let i = 0; i < MAX_RINGS; i++) {
        const g = rings[i]
        if (g) shape[i].set(g.x, g.z, g.r, g.rainbow * g.boost)
        else shape[i].set(0, 0, 0, 0)
      }
      return absorbed
    },
    clear() {
      rings.length = 0
    },
  }
}

/**
 * 床の点 p（xz）での、虹の輪の明るさの合計（TSL）。1 本の形は元の example の床の輪（shadertoy 3tdSRn）と同じ:
 * 輪からの距離 x（元の式の単位。1 = 2 m）で、明るさ = (0.5 / |x|)^0.8 × 0.01 × max(0.8 − |x|, 0)
 */
export function makeRainbowRings(field) {
  return Fn(([p]) => {
    const sum = float(0).toVar()
    Loop(MAX_RINGS, ({ i }) => {
      const sh = field.uShape.element(i)
      const d = p.sub(sh.xy).length()
      const x = max(abs(d.sub(sh.z).mul(0.5)), 0.002)
      // できたて（半径が小さい）の点が光の玉にならないよう、半径 0.1 m までは弱める
      const grow = sh.z.div(0.1).clamp(0, 1)
      sum.addAssign(pow(float(0.5).div(x), 0.8).mul(0.01).mul(max(float(0.8).sub(x), 0)).mul(sh.w).mul(grow))
    })
    return sum
  })
}
