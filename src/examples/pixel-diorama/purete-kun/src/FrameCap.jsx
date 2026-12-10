// 描く回数の上限（端末の発熱・電池を抑える）。Canvas を frameloop="demand" にして、ここで決めた間隔でだけ描かせる。
// 触っている間（指・カーソル・ホイール）は FRAME.active 回 / 秒、触らずに FRAME.idleAfter 秒たったら FRAME.idle 回 / 秒（息の揺れは 30 回でもなめらか）。
// 画面の更新が 1 秒 120 回の端末でも、上限より多くは描かない
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect } from 'react'

/** 描く回数の上限【初期値】（回 / 秒）と、触っていないとみなすまでの秒数 */
export const FRAME = { active: 60, idle: 30, idleAfter: 3 }
/** いまの上限と、実際に描いたコマの時刻（表示用。新しい方から最大 240 個） */
export const frameNow = { cap: FRAME.active, stamps: [] }
if (typeof window !== 'undefined')
  Object.assign(window, { __frameNow: frameNow })

/** 描いたコマの時刻を残す（表示用）。上限なし（?cap=0）のときはこれだけ置く */
export function FrameStamp() {
  useFrame(() => {
    frameNow.stamps.push(performance.now())
    if (frameNow.stamps.length > 240)
      frameNow.stamps.shift()
  })
  return null
}

export function FrameCap() {
  const invalidate = useThree((s) => s.invalidate)
  useFrame(() => {
    frameNow.stamps.push(performance.now())
    if (frameNow.stamps.length > 240)
      frameNow.stamps.shift()
  })
  useEffect(() => {
    let raf = 0, last = 0, input = performance.now()
    const touch = () => void (input = performance.now())
    const events = ['pointerdown', 'pointermove', 'wheel', 'keydown']
    events.forEach((n) => window.addEventListener(n, touch, { passive: true }))
    const tick = (t) => {
      frameNow.cap = t - input < FRAME.idleAfter * 1000 ? FRAME.active : FRAME.idle
      // 画面の更新の時刻は少し揺れるので、間隔の 1 割手前から描いてよい
      if (t - last >= (1000 / frameNow.cap) * 0.9) {
        last = t
        invalidate()
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      events.forEach((n) => window.removeEventListener(n, touch))
    }
  }, [invalidate])
  return null
}
