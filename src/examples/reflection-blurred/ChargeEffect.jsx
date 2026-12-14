import { useFrame, useThree } from '@react-three/fiber'
import { useControls } from 'leva'
import { useEffect, useRef } from 'react'
import { CHARGE } from './controller'
import { RIPPLE } from './ripples'

/** 押してからためを始めるまでの秒数・その間にこれ以上動かしたら視点を回す操作とみなす（画素） */
const HOLD_DELAY = 0.15
const DRAG_PX = 6
/** 足もとの点光源の強さ（光の芯 1 あたり） */
const FOOT_LIGHT = 3

/**
 * 長押しの受け付けと、毎フレームの虹の輪・光の芯・足もとの光・画面の揺れ。
 * 姿勢を重ねるのはシオンの側（ShionDancer の onPose）で、ここはその後に動く。
 */
export function ChargeEffect({ controller, stage }) {
  const gl = useThree((s) => s.gl)
  const controls = useThree((s) => s.controls)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const light = useRef(null)
  const input = useRef({ down: false, at: 0, x: 0, y: 0, charging: false, shaking: false })

  useControls('Rings', {
    speed: { value: RIPPLE.stepSpeed, min: 0.1, max: 2, step: 0.05, onChange: (v) => void (RIPPLE.stepSpeed = v) },
    life: { value: RIPPLE.rainbowLife, min: 0.5, max: 8, step: 0.1, onChange: (v) => void (RIPPLE.rainbowLife = v) },
  })
  useControls('Charge (hold)', {
    fill: { value: CHARGE.fill, min: 0.3, max: 4, step: 0.1, label: 'charge time', onChange: (v) => void (CHARGE.fill = v) },
    boom: { value: RIPPLE.boom, min: 0, max: 3, step: 0.05, label: 'ring boom', onChange: (v) => void (RIPPLE.boom = v) },
    jump: { value: CHARGE.maxHeight, min: 0.1, max: 0.9, step: 0.05, label: 'jump height', onChange: (v) => void (CHARGE.maxHeight = v) },
    shake: { value: CHARGE.shake, min: 0, max: 30, step: 1, onChange: (v) => void (CHARGE.shake = v) },
  })

  // 押す・離す。押してすぐ動かしたら視点の回転（OrbitControls）に任せ、動かさずに HOLD_DELAY 秒たったらためる
  useEffect(() => {
    const el = gl.domElement
    const s = input.current
    const down = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return
      s.down = true
      s.at = performance.now()
      s.x = e.clientX
      s.y = e.clientY
    }
    const move = (e) => {
      if (s.down && !s.charging && Math.hypot(e.clientX - s.x, e.clientY - s.y) > DRAG_PX) s.down = false
    }
    const up = () => {
      s.down = false
      if (!s.charging) return
      s.charging = false
      controller.release()
      if (controls) controls.enabled = true
    }
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (controls) controls.enabled = true
    }
  }, [gl, controls, controller])

  useFrame((_, dt) => {
    const s = input.current
    if (s.down && !s.charging && performance.now() - s.at >= HOLD_DELAY * 1000) {
      s.down = false
      if (controller.press()) {
        s.charging = true
        // ためている間は視点を動かさない（押したまま指がずれても回らない）
        if (controls) controls.enabled = false
      }
    }

    const d = Math.min(dt, 1 / 20)
    const at = controller.update(d)
    const st = controller.state
    stage.core.set(at.x, at.z, st.glow, 0)
    if (light.current) {
      light.current.position.set(at.x, 0.06, at.z)
      light.current.intensity = st.glow * FOOT_LIGHT
    }

    // 画面の揺れ: 投影をずらす（カメラ自体は動かさないので OrbitControls とぶつからない。床の映り込みも同じ投影で描かれる）
    const amp = st.shake * CHARGE.shake
    if (amp > 0.3) {
      const t = performance.now() / 1000
      const dx = amp * (Math.sin(t * 61) * 0.7 + Math.sin(t * 97) * 0.3)
      const dy = amp * (Math.sin(t * 53 + 1) * 0.7 + Math.sin(t * 89) * 0.3)
      camera.setViewOffset(size.width, size.height, dx, dy, size.width, size.height)
      s.shaking = true
    } else if (s.shaking) {
      camera.clearViewOffset()
      s.shaking = false
    }
  })

  return (
    <pointLight ref={light} color={0x8fdcff} intensity={0} distance={2.5} decay={2} />
  )
}
