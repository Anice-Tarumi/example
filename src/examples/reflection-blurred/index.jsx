import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { useControls } from 'leva'
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Box3, Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { makeBackgroundNode, makeStage } from './stage'
import { ShionDancer } from './ShionDancer'
import { FUR, PureteKun } from '../pixel-diorama/purete-kun/src'
import { pureteToWebGPU } from './pureteWebGPU'
import { createRippleField } from './ripples'
import { createController } from './controller'
import { ChargeEffect } from './ChargeEffect'

/*
 * R3F に WebGPURenderer を渡す。gl に非同期の関数を渡すと、R3F は init() を待ってから描き始める。
 * 床の反射（reflector）とぼかし（hashBlur）は TSL のノードなので、WebGLRenderer では描けない。
 */
async function createRenderer(props) {
  const renderer = new THREE.WebGPURenderer({ ...props, antialias: true })
  await renderer.init()
  return renderer
}

/** シオンの向き: 初めのカメラ（[-2.5, 2, 2.5]）の方を向く */
const FACE = -Math.PI / 4

/** ピュルテくん: シオンの頭に乗る相棒。sink = 髪の上端から沈める量（髪に少し埋まって座る）、back = 後ろへずらす量 */
const PURETE = {
  height: 0.13,
  sink: 0.04,
  back: 0.02,
  tone: 0.6,
  /** 毛の層の数（元は PC 20・スマホ 12）。頭に乗る大きさ（画面で 60 px ほど）では差が見えないので減らす。
   *  層は 1 枚ごとに描画 1 回で、床の反射でもう 1 回描く */
  shells: 8,
  /** 揺れのばね: 固さ（1 秒あたりの振動のもと）・減り方（1 = すぐ止まる）・傾きと伸び縮みの効き */
  stiff: 140,
  damp: 0.22,
  lean: 1.6,
  stretch: 0.6,
}

const _q = new Quaternion()
const _up = new Vector3()
const _top = new Vector3()
const _dev = new Vector3()

/**
 * ピュルテくん（毛あり）をシオンの頭に乗せる。毛・目は WebGL の差し込みで作られているので、置いた後に WebGPU 用（TSL）に替える。
 * 骨は使わない。頭のてっぺんを、肩に付いた点へばねで追わせ、遅れた分だけ体を傾け・伸び縮みさせる
 * （シオンが急に動くと遅れて揺れ、止まると揺れ戻る）
 */
function PureteOnHead({ vrm }) {
  const group = useRef(null)
  const body = useRef(null)
  const sim = useMemo(() => ({ p: new Vector3(), v: new Vector3(), ready: false }), [])
  // 座る所（頭の骨から見た位置）: 頭のまん中の上、髪の上端。読み込んだ直後（T ポーズ・動かす前）に測る
  const anchor = useMemo(() => {
    const head = vrm.humanoid.getNormalizedBoneNode('head')
    vrm.scene.updateMatrixWorld(true)
    const top = new Box3().setFromObject(vrm.scene).max.y
    const at = head.getWorldPosition(new Vector3())
    return new Vector3(0, top - at.y - PURETE.sink, -PURETE.back)
  }, [vrm])

  // 毛の層の数は PureteKun が組み立てるとき（描く前）に FUR から読む。組み立て終えたら戻す（ほかの example の毛に効かせない）
  useMemo(() => {
    sim.shells = FUR.shells
    FUR.shells = PURETE.shells
  }, [sim])
  useLayoutEffect(() => {
    FUR.shells = sim.shells
    const made = pureteToWebGPU(group.current, { tone: PURETE.tone })
    return () => made.forEach((m) => m.dispose())
  }, [sim])

  useFrame((_, dt) => {
    const g = group.current, b = body.current
    if (!g || !b) return
    const head = vrm.humanoid.getNormalizedBoneNode('head')
    head.updateWorldMatrix(true, false)
    // 座る所 = 頭の骨の向きで、頭の上
    g.position.copy(anchor).applyMatrix4(head.matrixWorld)
    head.getWorldQuaternion(_q)
    g.quaternion.copy(_q)
    g.scale.setScalar(1)
    // 頭のてっぺんの、ばねで追う点
    _up.set(0, 1, 0).applyQuaternion(_q)
    _top.copy(g.position).addScaledVector(_up, PURETE.height)
    if (!sim.ready) {
      sim.p.copy(_top)
      sim.ready = true
    }
    const d = Math.min(dt, 1 / 30)
    const k = PURETE.stiff, c = 2 * Math.sqrt(k) * PURETE.damp
    _dev.copy(_top).sub(sim.p).multiplyScalar(k).addScaledVector(sim.v, -c)
    sim.v.addScaledVector(_dev, d)
    sim.p.addScaledVector(sim.v, d)
    // 遅れ（体の向きで）: 横と前後のずれで傾け、上下のずれで伸び縮み
    _dev.copy(sim.p).sub(_top).applyQuaternion(_q.invert())
    const L = PURETE.height
    b.rotation.set(Math.atan2(_dev.z, L) * PURETE.lean, 0, -Math.atan2(_dev.x, L) * PURETE.lean)
    const sy = Math.min(1.15, Math.max(0.88, 1 + (_dev.y / L) * PURETE.stretch))
    b.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy))
  })

  return (
    <group ref={group}>
      <group ref={body}>
        {/* 触る（つつくとへこむ）・揺れは WebGPU に移していないので切る。クリックのたびの当たり判定も省ける */}
        <PureteKun look="fur" height={PURETE.height} touchable={false} wobble={0} />
      </group>
    </group>
  )
}

function Scene() {
  const [shion, setShion] = useState(null)
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)
  const field = useMemo(() => createRippleField(), [])
  const stage = useMemo(() => makeStage({ field }), [field])

  // 元の example と同じ色の調子。R3F の既定（ACES）を上書きする
  useEffect(() => {
    gl.toneMapping = THREE.NeutralToneMapping
    gl.toneMappingExposure = 1.3
  }, [gl])

  useEffect(() => {
    scene.backgroundNode = makeBackgroundNode()
    return () => {
      scene.backgroundNode = null
    }
  }, [scene])

  useEffect(() => () => {
    stage.floor.geometry.dispose()
    stage.floor.material.dispose()
    stage.reflection.reflector.dispose?.()
  }, [stage])

  // 読み込めたら、長押しの進行役を作る（姿勢・虹の輪を 1 つの時間軸で動かす）
  const onLoad = useCallback((vrm, poser) => setShion({ vrm, controller: createController(poser, field) }), [field])
  const onPose = useCallback((vrm, dt) => shion?.controller.pose(vrm, dt), [shion])

  useControls('Reflection', {
    roughness: { value: 0.9, min: 0, max: 1, step: 0.01, onChange: (v) => void (stage.roughness.value = v) },
    radius: { value: 0.2, min: 0, max: 1, step: 0.01, onChange: (v) => void (stage.radius.value = v) },
    resolution: {
      value: 0.5, min: 0.25, max: 1, step: 0.05, label: 'resolution scale',
      onChange: (v) => void (stage.reflection.reflector.resolutionScale = v),
    },
  }, [stage])

  return (
    <>
      <hemisphereLight args={[0xffffff, 0x0066ff, 10]} />
      <primitive object={stage.floorLight} />
      <primitive object={stage.reflection.target} />
      <primitive object={stage.floor} />
      <group rotation-y={FACE}>
        <ShionDancer onLoad={onLoad} onPose={onPose} />
      </group>
      {shion && <PureteOnHead vrm={shion.vrm} />}
      {shion && <ChargeEffect controller={shion.controller} stage={stage} />}
    </>
  )
}

export default function ReflectionBlurred() {
  return (
    <Canvas
      gl={createRenderer}
      dpr={[1, 2]}
      camera={{ fov: 50, near: 0.25, far: 30, position: [-2.5, 2, 2.5] }}
    >
      <Suspense fallback={null}>
        <Scene />
      </Suspense>
      <OrbitControls
        makeDefault
        target={[0, 0.8, 0]}
        minDistance={1}
        maxDistance={10}
        maxPolarAngle={Math.PI / 2}
      />
    </Canvas>
  )
}
