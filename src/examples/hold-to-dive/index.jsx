import { Canvas } from '@react-three/fiber'
import { useControls, folder, button } from 'leva'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Site } from './site'
import { Rig, Composite } from './pipeline'
import { Cards, TypeLines, SLICE_MAX } from './surfaces'
import { Skeleton } from './skeleton'
import { Lattice } from './lattice'
import { createSpread, setLocked } from './spread'
import { createDiveCamera } from './rig'
import { measureLayout, disposeLayout } from './layout'
import { useHoldInput } from './input'
import { PRESETS, PRESET_OPTIONS, DEFAULT_PRESET, DEFAULTS, ORIGINS, FX_ON, FX_OFF } from './presets'
import './styles.css'

const EMPTY_LAYOUT = { cards: [], types: [], bars: [], signature: '' }

/** 縁のぼかしを切ったときの幅。0 にすると縁がギザギザになる */
const HARD_EDGE = 0.004

/**
 * スイッチを数値に畳む。切った効果は 0 にして渡すので、描く側は
 * スイッチの存在を知らなくてよい。
 */
function applyEffects(p) {
  return {
    ...p,
    softness: p.fxSoft ? p.softness : HARD_EDGE,
    wobble: p.fxWobble ? p.wobble : 0,
    electric: p.fxElectric ? p.electric : 0,
    warp: p.fxWarp ? p.warp : 0,
    chroma: p.fxChroma ? p.chroma : 0,
    blur: p.fxBlur ? p.blur : 0,
    vignette: p.fxVignette ? p.vignette : 0,
    stagger: p.fxStagger ? p.stagger : 0,
  }
}

export default function HoldToDive() {
  const { variant } = useControls({
    variant: { value: DEFAULT_PRESET, options: PRESET_OPTIONS, label: 'Variant' },
  })

  // ボタンは schema を作る時点では set がまだ無いので、ref 越しに呼ぶ
  const setRef = useRef(null)

  const [params, setParams] = useControls(() => ({
    Effects: folder({
      'all on': button(() => setRef.current?.(FX_ON)),
      'all off': button(() => setRef.current?.(FX_OFF)),
      fxSoft: { value: DEFAULTS.fxSoft, label: 'soft edge' },
      fxWobble: { value: DEFAULTS.fxWobble, label: 'wobble' },
      fxElectric: { value: DEFAULTS.fxElectric, label: 'electric' },
      fxWarp: { value: DEFAULTS.fxWarp, label: 'barrel' },
      fxChroma: { value: DEFAULTS.fxChroma, label: 'aberration' },
      fxBlur: { value: DEFAULTS.fxBlur, label: 'edge blur' },
      fxVignette: { value: DEFAULTS.fxVignette, label: 'vignette' },
      fxStagger: { value: DEFAULTS.fxStagger, label: 'stagger' },
    }),
    Timing: folder({
      durationIn: { value: DEFAULTS.durationIn, min: 100, max: 4000, step: 50, label: 'in (ms)' },
      durationOut: { value: DEFAULTS.durationOut, min: 100, max: 4000, step: 50, label: 'out (ms)' },
      leadIn: { value: DEFAULTS.leadIn, min: 0, max: 1500, step: 25, label: 'window lead' },
    }),
    Window: folder({
      origin: { value: DEFAULTS.origin, options: ORIGINS },
      softness: { value: DEFAULTS.softness, min: 0.005, max: 0.5, step: 0.005 },
      wobble: { value: DEFAULTS.wobble, min: 0, max: 0.6, step: 0.01 },
      electric: { value: DEFAULTS.electric, min: 0, max: 2, step: 0.05 },
      band: { value: DEFAULTS.band, min: 0.04, max: 0.5, step: 0.01, label: 'band width' },
      edgeColor: { value: DEFAULTS.edgeColor, label: 'edge col' },
      sweepColor: { value: DEFAULTS.sweepColor, label: 'sweep col' },
    }),
    Lens: folder({
      chroma: { value: DEFAULTS.chroma, min: 0, max: 0.08, step: 0.001, label: 'aberration' },
      blur: { value: DEFAULTS.blur, min: 0, max: 0.5, step: 0.01, label: 'edge blur' },
      warp: { value: DEFAULTS.warp, min: 0, max: 0.8, step: 0.01, label: 'barrel' },
      vignette: { value: DEFAULTS.vignette, min: 0, max: 1, step: 0.01 },
    }),
    World: folder({
      depth: { value: DEFAULTS.depth, min: 0, max: 2.5, step: 0.05 },
      dolly: { value: DEFAULTS.dolly, min: 0, max: 0.7, step: 0.01 },
      fov: { value: DEFAULTS.fov, min: 50, max: 110, step: 1, label: 'fov to' },
      look: { value: DEFAULTS.look, min: 0, max: 2, step: 0.05, label: 'look around' },
      stagger: { value: DEFAULTS.stagger, min: 0, max: 0.8, step: 0.01 },
      slices: { value: DEFAULTS.slices, min: 0, max: SLICE_MAX, step: 1 },
      latticeColor: { value: DEFAULTS.latticeColor, label: 'lattice' },
      gold: { value: DEFAULTS.gold, min: 0, max: 1, step: 0.01, label: 'gold tint' },
    }),
    /*
     * 折り畳み（`collapsed: true`）にはしない。leva は畳む遷移の transitionend で
     * パネルを `scrollIntoView` し、狭い画面ではステージごと上へずれる。
     */
    Debug: folder({
      scrub: { value: DEFAULTS.scrub, label: 'freeze' },
      at: { value: DEFAULTS.at, min: 0, max: 1, step: 0.005, label: 'spread' },
    }),
  }))

  setRef.current = setParams
  const fx = useMemo(() => applyEffects(params), [params])

  useEffect(() => {
    const preset = PRESETS[variant]
    if (preset) setParams(preset.params)
  }, [variant, setParams])

  /*
   * 毎フレーム書き換える値は React の外に置く。state にすると、押すたびに
   * Canvas の中身ごと描き直しになる。
   */
  const dive = useMemo(() => ({
    root: { current: null },
    scroller: { current: null },
    spread: createSpread(),
    look: { x: 0, y: 0, sx: 0, sy: 0, yaw: 0, pitch: 0 },
    layout: EMPTY_LAYOUT,
    camera: createDiveCamera(),
    frame: {
      active: false, entering: true, t: 0, reveal: 0, time: 0,
      W: 1, H: 1, diag: 1, scroll: 0, originX: 0, originY: 0,
      dist: 1, fogNear: 1e5, fogFar: 2e5, bg: new THREE.Color('#ffffff'),
    },
  }), [])

  // 数（板・棒の本数、見出しの中身）が変わったときだけ React に知らせる
  const [layout, setLayout] = useState(EMPTY_LAYOUT)
  const [locked, setLockedView] = useState(false)
  const pageRef = useRef(null)

  const measure = useCallback(() => {
    const root = dive.root.current
    const scroller = dive.scroller.current
    if (!root || !scroller) return
    const next = measureLayout(root, scroller, dive.layout)
    const changed = next.signature !== dive.layout.signature
    dive.layout = next
    if (changed) setLayout(next)
  }, [dive])

  useEffect(() => {
    measure()
    const ro = new ResizeObserver(() => measure())
    if (dive.root.current) ro.observe(dive.root.current)
    if (pageRef.current) ro.observe(pageRef.current)
    let alive = true
    document.fonts?.ready.then(() => { if (alive) measure() })
    return () => {
      alive = false
      ro.disconnect()
      disposeLayout(dive.layout)
      dive.layout = EMPTY_LAYOUT
    }
  }, [dive, measure])

  useHoldInput(dive, { onPress: measure, onLockChange: setLockedView })

  // 元サイトのカプセルに当たるボタン。押した所から窓を開く
  const toggleLock = useCallback((e) => {
    const s = dive.spread
    const root = dive.root.current.getBoundingClientRect()
    const r = e.currentTarget.getBoundingClientRect()
    s.originX = r.left + r.width / 2 - root.left
    s.originY = r.top + r.height / 2 - root.top
    const next = !s.locked
    if (next) measure()
    setLocked(s, next, performance.now())
    setLockedView(next)
  }, [dive, measure])

  return (
    <div className={`htd${locked ? ' is-locked' : ''}`} ref={(el) => { dive.root.current = el }}>
      <Site scrollerRef={(el) => { dive.scroller.current = el }} pageRef={pageRef} />

      {/*
        * R3F は Canvas の外枠の div に `pointer-events: auto` を直に書く。親で
        * none にしても子で戻され、リンクもスクロールもキャンバスに奪われる。
        * Canvas 自身にも none を渡す。
        */}
      <div className="htd__canvas">
        <Canvas flat dpr={[1, 2]} gl={{ antialias: false }} style={{ pointerEvents: 'none' }}>
          <Rig dive={dive} params={fx} />
          <Cards dive={dive} count={layout.cards.length} params={fx} />
          <TypeLines dive={dive} count={layout.types.length} params={fx} />
          <Skeleton dive={dive} count={layout.bars.length} params={fx} />
          <Lattice dive={dive} params={fx} />
          <Composite dive={dive} params={fx} />
        </Canvas>
      </div>

      <button type="button" className="htd__dive" onClick={toggleLock}>
        {locked ? 'Surface' : 'Dive'}
        <kbd>{locked ? 'Esc' : 'Space'}</kbd>
      </button>
    </div>
  )
}
