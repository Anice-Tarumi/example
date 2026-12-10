// 画面の押し方: 押してすぐ動かす = 視点を回す、動かさずに押し続ける = ミストを吹く（座っているときだけ。離すまで）、
// 短く押して離す = そこへ歩く（shionMove.ts の TAP）。ホイール = 寄る・引く。
import { MathUtils } from 'three'
import { useEffect, useRef } from 'react'
import { MOVE, TAP } from './shionMove'
import { SOUND } from './sound'

/** ミストを吹いているか（on）と、腕を上げる度合い（w: 0〜1。シオンの毎フレームの処理で on に寄せる） */
export const SPRAY = { on: false, w: 0 }

/** これだけ動かさずに押し続けたら吹く（ミリ秒） / これより動いたら視点を回す（画面の画素） */
const HOLD_MS = 220
const MOVE_PX = 8

export function usePressControls(view, limits) {
  const press = useRef(null)
  const end = () => {
    if (press.current)
      clearTimeout(press.current.timer)
    press.current = null
    SPRAY.on = false
  }
  useEffect(() => end, [])
  return {
    onPointerDown: (e) => {
      SOUND.start() // ブラウザは操作があるまで音を出せない
      end()
      e.currentTarget.setPointerCapture?.(e.pointerId)
      const p = { x: e.clientX, y: e.clientY, yaw: view.yaw, elev: view.elev, mode: 'wait', timer: 0 }
      p.timer = window.setTimeout(() => {
        if (press.current !== p || p.mode !== 'wait')
          return
        p.mode = 'spray'
        SPRAY.on = MOVE.mode === 'sit'
      }, HOLD_MS)
      press.current = p
    },
    onPointerMove: (e) => {
      const p = press.current
      if (!p)
        return
      const dx = e.clientX - p.x, dy = e.clientY - p.y
      if (p.mode === 'wait' && Math.hypot(dx, dy) > MOVE_PX) {
        clearTimeout(p.timer)
        p.mode = 'drag'
      }
      if (p.mode !== 'drag')
        return
      view.yaw = MathUtils.clamp(p.yaw - dx * 0.3, ...limits.yaw)
      view.elev = MathUtils.clamp(p.elev + dy * 0.2, ...limits.elev)
    },
    onPointerUp: (e) => {
      if (press.current?.mode === 'wait')
        TAP.req = { x: e.clientX, y: e.clientY }
      end()
    },
    onPointerCancel: end,
    onPointerLeave: end,
    // スマホの長押しで出るメニューを止める
    onContextMenu: (e) => e.preventDefault(),
    onWheel: (e) => void (view.zoom = MathUtils.clamp(view.zoom * (e.deltaY > 0 ? 0.9 : 1.1), ...limits.zoom)),
  }
}
