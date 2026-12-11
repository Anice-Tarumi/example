import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useState } from 'react'
import { AnimationMixer, Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { VRMAnimationLoaderPlugin, createVRMAnimationClip } from '@pixiv/three-vrm-animation'
import shionUrl from './assets/shion.vrm?url'
import sitBenchUrl from './assets/sit-bench.vrma?url'

/** 相棒キャラ 雲井シオン（Charakuru で作った VRM 1.0）と、座って待つ動き（VRMA） */
export const SHION_SRC = shionUrl
export const SHION_SIT_SRC = sitBenchUrl

/** シオンを読み込んで置く。height = 立ったときの身長（場面の単位）に合わせて大きさを変える。motion = VRMA（無ければ T ポーズのまま） */
/** onFrame = 毎フレーム、動き（VRMA）を当てた後・VRM に反映する前に呼ぶ（腕だけ別のポーズにするなど） */
export function Shion({ height, motion = SHION_SIT_SRC, onLoad, onFrame, ...props }) {
  const [vrm, setVrm] = useState(null)
  const [scale, setScale] = useState(1)
  const mixer = useMemo(() => ({ m: null }), [])

  useEffect(() => {
    let dead = false
    const loader = new GLTFLoader()
    loader.register((p) => new VRMLoaderPlugin(p))
    loader.register((p) => new VRMAnimationLoaderPlugin(p))
    loader.loadAsync(SHION_SRC).then(async (gltf) => {
      if (dead)
        return
      const v = gltf.userData.vrm
      VRMUtils.removeUnnecessaryVertices(gltf.scene)
      VRMUtils.combineSkeletons(gltf.scene)
      v.scene.traverse((o) => void (o.frustumCulled = false))
      // 身長は T ポーズのときの高さで測る
      const size = new Box3().setFromObject(v.scene).getSize(new Vector3())
      setScale(height / size.y)
      if (motion) {
        const anim = (await loader.loadAsync(motion)).userData.vrmAnimations?.[0]
        if (anim && !dead) {
          const m = new AnimationMixer(v.scene)
          m.clipAction(createVRMAnimationClip(anim, v)).play()
          mixer.m = m
        }
      }
      if (!dead) {
        setVrm(v)
        onLoad?.(v)
      }
    })
    return () => {
      dead = true
      mixer.m = null
    }
    // onLoad は読み込みのきっかけにしない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, motion, mixer])

  useFrame((_, dt) => {
    if (!vrm)
      return
    const d = Math.min(dt, 1 / 20)
    mixer.m?.update(d)
    onFrame?.(vrm, d)
    vrm.update(d)
  })

  if (!vrm)
    return null
  return (<group {...props}>
    <group scale={scale}>
    <primitive object={vrm.scene}/>
    </group>
  </group>)
}
