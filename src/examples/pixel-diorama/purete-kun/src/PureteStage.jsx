// 撮影台: ピュルテくんを正式な見た目（毛・ゼリーのつや・透け）で見せる光と場面。<Canvas {...PURETE_CANVAS}> の中に、PureteKun と一緒に置く。
// 中身: トーンマッピング（Neutral）、映り込みの光の箱の部屋（環境の絵）、主の光（左上の手前・影を落とす）、裏からの光（右奥の上）、霧、なだらかな背景と淡い床。
// 自分の場面に置くときは、背景と床を外して（backdrop={false} floor={false}）、光と環境だけ使える。光の値は STAGE（PureteKun の backLight には PURETE_BACK_LIGHT を渡す）
import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { Fog, NeutralToneMapping } from 'three'
import { FAR_COLOR, studioBackdrop, studioEnvironment, studioFloor } from './pureteStudio'

/** 指で触る端末（スマホ・タブレット）: 描画の解像度の上限を 1.5 倍に、影の細かさを半分に、毛の層を 12 枚に（発熱・電池を抑える） */
export const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** Canvas に渡す設定（実機で確かめた軽さの設定）: 描くのは FrameCap が決めた回数だけ（frameloop "demand"）、解像度の上限、柔らかい影、MSAA */
export const PURETE_CANVAS = {
  frameloop: 'demand',
  dpr: [1, COARSE ? 1.5 : 2],
  shadows: 'percentage',
  gl: { antialias: true, powerPreference: 'high-performance' },
}

/** 光と環境の値: 主の光（左上の手前）と、裏からの光（右奥の上。ゼリーの薄い所を通って光る・輪郭につやを出す）、環境の強さ、霧（近く・遠く） */
export const STAGE = {
  key: { pos: [-2.4, 4.2, 3.6], intensity: 2.4, color: '#FFF8F0' },
  back: { pos: [2.6, 2.8, -3.8], color: '#FFF1E6', intensity: 2.6 },
  envIntensity: 0.5,
  fog: { color: FAR_COLOR, near: 10, far: 26 },
}
/** PureteKun の backLight に渡す値（ゼリーの裏からの透け。STAGE.back と同じ光） */
export const PURETE_BACK_LIGHT = { dir: STAGE.back.pos, color: STAGE.back.color, intensity: STAGE.back.intensity }

/** backdrop・floor = 背景と床（false で置かない。Mesh を渡すと、それを使う = 呼ぶ側が大きさを変えられる） */
export function PureteStage({ backdrop = true, floor = true }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const back = useMemo(() => (backdrop === true ? studioBackdrop() : backdrop || null), [backdrop])
  const ground = useMemo(() => (floor === true ? studioFloor() : floor || null), [floor])
  useEffect(() => {
    gl.toneMapping = NeutralToneMapping
    // 環境の光と映り込み: 光の箱を置いた部屋（pureteStudio.ts。three.js 付属の RoomEnvironment と同じ作り方）
    const env = studioEnvironment(gl)
    scene.environment = env
    scene.environmentIntensity = STAGE.envIntensity
    // 床だけは環境の光を弱く受ける（光の箱が明るいので、そのままだと床が白く飛んで影が見えない。場面の環境の強さは材質ごとに変えられないので、床の材質に直に渡す）
    if (ground) {
      ground.material.envMap = env
      ground.material.needsUpdate = true
    }
    scene.background = null
    scene.fog = new Fog(STAGE.fog.color, STAGE.fog.near, STAGE.fog.far)
    return () => {
      env.dispose()
      scene.environment = null
      scene.fog = null
    }
  }, [gl, scene, ground])
  return (<>
    <directionalLight position={STAGE.key.pos} intensity={STAGE.key.intensity} color={STAGE.key.color} castShadow shadow-mapSize={COARSE ? [1024, 1024] : [2048, 2048]} shadow-camera-left={-2} shadow-camera-right={2} shadow-camera-top={2.4} shadow-camera-bottom={-1} shadow-camera-near={1} shadow-camera-far={12} shadow-bias={-0.0004} shadow-radius={6} shadow-intensity={0.55}/>
    <directionalLight position={STAGE.back.pos} intensity={STAGE.back.intensity} color={STAGE.back.color}/>
    {/* 背景（なだらかな色 + ぼけた色の丸）と、淡い色の床: 体ごしに透けて見える物 */}
    {back && <primitive object={back}/>}
    {ground && <primitive object={ground}/>}
  </>)
}
