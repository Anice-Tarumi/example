// 草原の廃線のベンチで、シオンがピュルテくんにミストを吹きかける夕暮れのジオラマ（SINN PURETÉ の作品から移した。README.md）。
// 3D を小さく描いてピクセルアートにする（pixelPipeline.js）。背景は Tripo の 1 体の模型から 2 人を切り取ったもの。
// 2 人は手元の部品（purete-kun・シオンの VRM）に差し替えた。
// 押し続けるとシオンがミストを吹く（usePressControls.js）。押してすぐ動かすと視点が回る。
// シオンは歩き回れる（キー・タップ。shionMove.js）。E でベンチに座る・立つ、電車の床のミスト（商品）を取る。
// 分け方: stage.js = 座標と URL の値、shionRig.js = シオンの体、pixelView.jsx = 描き方とカメラ、sceneParts.jsx = 光と模型、effects.jsx = 光る粒
import { Canvas } from '@react-three/fiber'
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BasicShadowMap } from 'three'
import { PureteKun } from './purete-kun/src'
import { Fireflies, MIST_HIT, Mist } from './effects'
import { InteractButton } from './InteractButton'
import { Pixel, usePixelGrid } from './pixelView'
import { useMistReaction } from './pureteReaction'
import { Diorama, Lights } from './sceneParts'
import { SprayFlowers } from './SprayFlowers'
import { SOUND } from './sound'
import { ShionActor } from './ShionActor'
import { resetMove } from './shionMove'
import { BOTTLE } from './shionRig'
import { CAST, FACING, LIVE, VIEW, num } from './stage'
import { TrainProduct } from './TrainProduct'
import { SPRAY, usePressControls } from './usePressControls'
import './pixelDiorama.css'

/** look = ピクセルの見た目の設定（look.js） */
export function PixelDioramaView({ look }) {
  // 場面の状態はモジュールの中にあるので、開き直したら最初へ戻す
  useState(() => {
    resetMove()
    Object.assign(MIST_HIT, { last: -10, total: 0 })
    Object.assign(SPRAY, { on: false, w: 0 })
    LIVE.followK = 0
  })
  // 描く枠の大きさ（showcase では画面の一部）
  const root = useRef(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(root.current)
    return () => ro.disconnect()
  }, [])
  const g = usePixelGrid(look.px, box)
  const view = useMemo(() => ({ yaw: num('yaw', VIEW.yaw), elev: num('elev', VIEW.elev), zoom: num('zoom', 1) }), [])
  const press = usePressControls(view, { yaw: [VIEW.yaw - VIEW.yawSpan, VIEW.yaw + VIEW.yawSpan], elev: [8, 60], zoom: [0.7, 4] })

  return (
    <div ref={root} className="pxd-root" {...press}>
      {box.w > 0 && (
        <div className="pxd-stage" style={{ width: g.W * g.s, height: g.H * g.s, imageRendering: look.pixelated ? 'pixelated' : 'auto' }}>
          <Canvas
            dpr={1 / g.s}
            flat
            linear
            shadows="basic"
            gl={{ antialias: false, alpha: false, powerPreference: 'high-performance' }}
            onCreated={({ gl }) => {
              gl.autoClear = false
              gl.shadowMap.type = BasicShadowMap
              gl.shadowMap.autoUpdate = false
            }}
          >
            <Pixel W={g.W} H={g.H} view={view} look={look} />
            <Lights />
            <Suspense fallback={null}>
              <Diorama />
              <Purete />
              <ShionActor view={view} />
              <TrainProduct />
              <SprayFlowers />
              <primitive object={BOTTLE} />
            </Suspense>
            <Mist />
            <Fireflies />
          </Canvas>
        </div>
      )}
      <InteractButton />
      <SoundToggle />
    </div>
  )
}

/** ピュルテくん（ミストを浴びると反応する。pureteReaction.js） */
function Purete() {
  const ref = useRef(null)
  const mouth = useMistReaction(ref)
  return <PureteKun ref={ref} look="matte" height={CAST.purete.height} position={CAST.purete.at.toArray()} rotationY={FACING} wobble={1} mouth={mouth} />
}

/** 音の入り切り（右下）。最初に押したときから鳴る（sound.js） */
function SoundToggle() {
  const [muted, setMuted] = useState(SOUND.muted)
  useEffect(() => () => SOUND.stop(), [])
  return (
    <button
      type="button"
      className="pxd-sound"
      onPointerDown={(e) => {
        e.stopPropagation()
        SOUND.start()
      }}
      onClick={() => {
        SOUND.setMuted(!muted)
        setMuted(!muted)
      }}
    >
      {muted ? '音 切' : '音 入'}
    </button>
  )
}
