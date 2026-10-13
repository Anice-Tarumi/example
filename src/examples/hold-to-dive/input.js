import { useEffect } from 'react'
import { pressSpread, releaseSpread, setLocked } from './spread'

/** ここを押しても潜らない。押下はリンクやボタン本来の操作に譲る */
const INTERACTIVE = 'a, button, input, select, textarea, label, [role="button"]'

/** タッチは少し待ってから潜る。すぐ潜るとスクロールしようとした指まで拾う */
const TOUCH_HOLD_MS = 260
const TOUCH_SLOP = 8

/** 固定を切り替えた直後の押下は捨てる。ボタンを押した指がそのまま背景に落ちる */
const TOGGLE_COOLDOWN_MS = 500

/**
 * 長押しの入力。DOM のイベントだけで判定し、キャンバスは触らない。
 *
 * `dive.look` には視線の目標（-1〜1）を書く。押していない間も書いておくと、
 * 潜った瞬間に今のカーソル位置へ向き始める。
 */
export function useHoldInput(dive, { onPress, onLockChange }) {
  useEffect(() => {
    const root = dive.root.current
    if (!root) return
    const s = dive.spread
    let pending = null

    const local = (e) => {
      const r = root.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }
    }

    const begin = (p) => {
      const now = performance.now()
      if (now - s.toggledAt < TOGGLE_COOLDOWN_MS) return
      // 窓の中心は押した点。戻る途中に押し直したときも、新しい点から開き直す
      s.originX = p.x
      s.originY = p.y
      if (pressSpread(s, now)) onPress?.()
    }

    const cancelPending = () => {
      if (pending) clearTimeout(pending.timer)
      pending = null
    }

    const onPointerDown = (e) => {
      if (e.button !== 0 || e.target.closest(INTERACTIVE)) return
      const p = local(e)
      dive.look.x = (p.x / p.w) * 2 - 1
      dive.look.y = (p.y / p.h) * 2 - 1
      if (e.pointerType === 'mouse') {
        begin(p)
        return
      }
      cancelPending()
      pending = { id: e.pointerId, x: e.clientX, y: e.clientY, timer: setTimeout(() => { pending = null; begin(p) }, TOUCH_HOLD_MS) }
    }

    const onPointerMove = (e) => {
      if (pending && pending.id === e.pointerId
        && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > TOUCH_SLOP) cancelPending()
      // タッチは押している間だけ視線に使う。離れた指の座標は意味を持たない
      if (e.pointerType !== 'mouse' && !s.pressed) return
      const p = local(e)
      dive.look.x = Math.max(-1, Math.min(1, (p.x / p.w) * 2 - 1))
      dive.look.y = Math.max(-1, Math.min(1, (p.y / p.h) * 2 - 1))
    }

    const onPointerUp = () => {
      cancelPending()
      releaseSpread(s, performance.now())
    }

    /*
     * 潜っている間はスクロールさせない。指を動かすと視線が動く。
     * `touch-action` は押し始めに決まるので、途中からは touchmove を止めるしかない。
     */
    const onTouchMove = (e) => {
      if (s.pressed) e.preventDefault()
    }

    // 長押しで出る OS のメニューを止める
    const onContextMenu = (e) => e.preventDefault()

    const onKeyDown = (e) => {
      const active = document.activeElement
      const free = !active || active === document.body || active === document.documentElement
        || (root.contains(active) && !active.closest(INTERACTIVE))
      if (e.code === 'Space' && !e.repeat && free) {
        e.preventDefault()
        const r = root.getBoundingClientRect()
        s.originX = r.width / 2
        s.originY = r.height / 2
        setLocked(s, !s.locked, performance.now())
        onLockChange?.(s.locked)
        if (s.locked) onPress?.()
      } else if (e.key === 'Escape' && s.locked) {
        e.preventDefault()
        setLocked(s, false, performance.now())
        onLockChange?.(false)
      }
    }

    root.addEventListener('pointerdown', onPointerDown)
    root.addEventListener('touchmove', onTouchMove, { passive: false })
    root.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    // ウィンドウの外で離されると pointerup が来ないことがある
    window.addEventListener('blur', onPointerUp)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      cancelPending()
      root.removeEventListener('pointerdown', onPointerDown)
      root.removeEventListener('touchmove', onTouchMove)
      root.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      window.removeEventListener('blur', onPointerUp)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [dive, onPress, onLockChange])
}
