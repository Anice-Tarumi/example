import { Canvas } from '@react-three/fiber'
import { useControls, folder, button } from 'leva'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { createSpread } from '../hold-to-dive/spread'
import { useHoldInput } from '../hold-to-dive/input'
import { BOARD, TOGGLES } from './level'
import { createBall } from './sim'
import { createPeekCamera } from './camera'
import { World } from './world'
import { Rig, Composite } from './pipeline'
import { Page, Hint } from './page'
import { PRESETS, PRESET_OPTIONS, DEFAULT_PRESET, DEFAULTS } from './presets'
import './styles.css'

/** 盤面の左右に残す余白（マス） */
const MARGIN_X = 2

/**
 * 案内の 1 行に譲る高さ（px、上下とも）。ページは中央から動かさずに縮める。
 * 中央からずらすと、3D の原点（盤面の中心）と画面の中央がずれる。
 */
const HINT_RESERVE = 48

function fitBoard(w, h) {
  const s = Math.max(1, Math.min(w / (BOARD.w + MARGIN_X), (h - HINT_RESERVE * 2) / BOARD.h))
  return { s, sw: w, sh: h, left: (w - BOARD.w * s) / 2, top: (h - BOARD.h * s) / 2 }
}

export default function BehindThePage() {
  const { variant } = useControls({
    variant: { value: DEFAULT_PRESET, options: PRESET_OPTIONS, label: 'Variant' },
  })

  // ボタンは schema を作る時点では関数がまだ無いので、ref 越しに呼ぶ
  const resetRef = useRef(null)

  const [params, setParams] = useControls(() => ({
    Ball: folder({
      speed: { value: DEFAULTS.speed, min: 1, max: 10, step: 0.5 },
      slowmo: { value: DEFAULTS.slowmo, min: 0.05, max: 1, step: 0.05, label: 'peek time' },
    }),
    Peek: folder({
      orbit: { value: DEFAULTS.orbit, min: 0.5, max: 3, step: 0.1, label: 'drag turn' },
      fovTo: { value: DEFAULTS.fovTo, min: 50, max: 90, step: 1, label: 'fov to' },
      durationIn: { value: DEFAULTS.durationIn, min: 100, max: 2000, step: 50, label: 'in (ms)' },
      durationOut: { value: DEFAULTS.durationOut, min: 100, max: 2000, step: 50, label: 'out (ms)' },
      leadIn: { value: DEFAULTS.leadIn, min: 0, max: 800, step: 25, label: 'window lead' },
      electric: { value: DEFAULTS.electric, min: 0, max: 2, step: 0.05 },
      wobble: { value: DEFAULTS.wobble, min: 0, max: 0.4, step: 0.01 },
    }),
    reset: button(() => resetRef.current?.()),
  }))

  useEffect(() => {
    const preset = PRESETS[variant]
    if (preset) setParams(preset.params)
  }, [variant, setParams])

  /*
   * 毎フレーム書き換える値は React の外に置く。
   * root / spread / look は hold-to-dive の useHoldInput がそのまま読む。
   */
  const game = useMemo(() => ({
    root: { current: null },
    ballEl: { current: null },
    spread: createSpread(),
    look: { x: 0, y: 0 },
    orbit: { x0: 0, y0: 0, yaw: 0, pitch: 0, pivot: new THREE.Vector3() },
    ball: createBall(),
    // トグルの入切（目標）と、その進み具合（0〜1。Rig が進める）
    toggles: Object.fromEntries(TOGGLES.map((k) => [k, false])),
    progress: Object.fromEntries(TOGGLES.map((k) => [k, 0])),
    camera: createPeekCamera(),
    view: fitBoard(1, 1),
    frame: {
      active: false, entering: true, t: 0, reveal: 0, time: 0,
      originX: 0, originY: 0, bg: new THREE.Color('#ffffff'),
    },
  }), [])

  const [view, setView] = useState(game.view)
  const [toggles, setToggles] = useState(game.toggles)
  const [reached, setReached] = useState([])

  useLayoutEffect(() => {
    const root = game.root.current
    if (!root) return
    const fit = () => {
      const next = fitBoard(root.clientWidth, root.clientHeight)
      game.view = next
      setView(next)
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(root)
    return () => ro.disconnect()
  }, [game])

  resetRef.current = () => {
    Object.assign(game.ball, createBall())
    for (const k of TOGGLES) game.toggles[k] = false
    setToggles({ ...game.toggles })
    setReached([])
  }

  const onToggle = useCallback((key) => {
    game.toggles[key] = !game.toggles[key]
    setToggles({ ...game.toggles })
  }, [game])

  const onGoal = useCallback((id) => setReached((r) => (r.includes(id) ? r : [...r, id])), [])

  /*
   * 押した瞬間に、回転の中心と、ドラッグの起点を決める。中心は押した点の
   * 真下にあるページ面（z = 0）の点。そこを掴んで回すように見える。
   */
  const onPress = useCallback(() => {
    const s = game.spread
    const v = game.view
    game.orbit.pivot.set((s.originX - v.sw / 2) / v.s, (v.sh / 2 - s.originY) / v.s, 0)
    game.orbit.x0 = game.look.x
    game.orbit.y0 = game.look.y
    game.orbit.yaw = 0
    game.orbit.pitch = 0
  }, [game])

  useHoldInput(game, { onPress })

  return (
    <div className="btp" ref={(el) => { game.root.current = el }}>
      <Page
        view={view}
        ballRef={(el) => { game.ballEl.current = el }}
        toggles={toggles}
        reached={reached}
        onToggle={onToggle}
      />

      {/* R3F は外枠の div に pointer-events: auto を書くので、Canvas にも none を渡す */}
      <div className="btp__canvas">
        <Canvas flat dpr={[1, 2]} gl={{ antialias: false }} style={{ pointerEvents: 'none' }}>
          <Rig game={game} params={params} onGoal={onGoal} />
          <World game={game} toggles={toggles} reached={reached} />
          <Composite game={game} params={params} />
        </Canvas>
      </div>

      <Hint reached={reached} />
    </div>
  )
}
