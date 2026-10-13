/**
 * 潜り具合の状態機械。React の外に置き、毎フレーム `stepSpread` で進める。
 *
 * 値は 2 本ある。
 * - `progress` … 潜り具合。カメラ・配置・背景色が全部これで動く
 * - `reveal`   … 窓の開き具合。入りも戻りも `lead` ぶん先に終える
 *
 * 入りで窓が先に開き切らないと、潜り終えた空間の端がまだ DOM に隠れていて、
 * 最後の数百 ms が「窓の向こうを覗いている」だけに見える。
 *
 * 戻りは元サイトだと窓と潜り具合が同時に終わる。それだと窓が大きいうちに
 * 背景だけ白へ戻り始め、灰色に濁った円が残る。**窓を先に閉じ切り**、残りの
 * 浮上は DOM の下で済ませる。
 */

const clamp01 = (v) => Math.min(1, Math.max(0, v))

export const EASE = {
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutQuad: (t) => 1 - (1 - t) * (1 - t),
}

export function createSpread() {
  return {
    pressed: false,
    locked: false,
    target: 0,
    start: 0,
    from: 0,
    fromReveal: 0,
    progress: 0,
    reveal: 0,
    // 窓の中心。ステージ左上原点の px
    originX: 0,
    originY: 0,
    // 固定を切り替えた直後の押下を無視するための時刻
    toggledAt: -Infinity,
  }
}

/**
 * **今の値から**出直す。0 や 1 から出直すと、途中で離したときに跳ぶ。
 * 元サイトも `transitionFrom = spreadProgress` で同じことをしている。
 */
function retarget(s, target, now) {
  s.from = s.progress
  s.fromReveal = s.reveal
  s.target = target
  s.start = now
}

export function pressSpread(s, now) {
  if (s.locked || s.pressed) return false
  s.pressed = true
  retarget(s, 1, now)
  return true
}

export function releaseSpread(s, now) {
  if (s.locked || !s.pressed) return false
  s.pressed = false
  retarget(s, 0, now)
  return true
}

/** 固定の切り替え。固定中は押している扱いにして、離しても戻らない */
export function setLocked(s, locked, now) {
  if (s.locked === locked) return
  s.locked = locked
  s.pressed = locked
  s.toggledAt = now
  retarget(s, locked ? 1 : 0, now)
}

export function stepSpread(s, now, cfg) {
  const entering = s.target === 1
  const duration = entering ? cfg.durationIn : cfg.durationOut
  const ease = entering ? EASE.easeInOutCubic : EASE.easeOutQuad
  const k = duration > 0 ? clamp01((now - s.start) / duration) : 1

  s.progress = clamp01(s.from + (s.target - s.from) * ease(k))

  const lead = Math.min(cfg.leadIn, duration) / Math.max(duration, 1)
  const m = clamp01(k / Math.max(0.15, 1 - lead))
  let r = s.fromReveal + (s.target - s.fromReveal) * ease(m)
  // 端の端は丸める。0.999 のまま残ると、窓の縁の 1px だけが永遠に描かれる
  if (r < 0.005) r = 0
  if (r > 0.995) r = 1
  s.reveal = r
}
