import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { AnimationMixer, LoopOnce, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MToonMaterialLoaderPlugin, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { MToonNodeMaterial } from '@pixiv/three-vrm/nodes'
import { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy, createVRMAnimationClip } from '@pixiv/three-vrm-animation'
import shionUrl from '../pixel-diorama/assets/shion.vrm?url'
import danceUrl from './assets/dance-arm-swings.vrma?url'
import { createPoser } from './pose'

/** シオンの材質の色に掛ける値（1 = そのまま） */
const SHION_TONE = 0.5
/** ループの継ぎ目で重ねる秒数 */
const FADE = 0.8
/** 腰の水平移動のうち「移動」とみなす遅い動き（この秒数の移動平均） */
const TRAVEL_WINDOW = 1.6

/**
 * 踊っている間の靴の底の高さ（接地している時）。シオンの VRM は踊ると靴の底が原点より約 7 cm 下に来る。
 * 立ち姿勢（T ポーズ）では足の向きが違い、さらに 7 cm 下になるので、立ち姿勢では測れない。
 * 踊りを 0.5 秒刻みで当て、各瞬間の「足・つま先の骨に付いた頂点の一番低い点」の真ん中の値を返す
 */
function danceSoleHeight(vrm, mixer, action, duration) {
  const feet = new Set(['leftFoot', 'rightFoot', 'leftToes', 'rightToes'].map((n) => vrm.humanoid.getRawBoneNode(n)).filter(Boolean))
  // 足の骨にいちばん強く付いている頂点を拾っておく
  const parts = []
  vrm.scene.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible) return
    const { position: pos, skinIndex, skinWeight } = o.geometry.attributes
    const isFoot = o.skeleton.bones.map((b) => feet.has(b))
    const ids = []
    for (let i = 0; i < pos.count; i++) {
      let best = 0
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k
      if (isFoot[skinIndex.getComponent(i, best)]) ids.push(i)
    }
    if (ids.length) parts.push({ mesh: o, ids })
  })
  if (!parts.length || !duration) return 0
  const v = new Vector3()
  const lows = []
  action.play()
  for (let t = 0; t < duration; t += 0.5) {
    mixer.setTime(t)
    vrm.humanoid.update()
    vrm.scene.updateMatrixWorld(true)
    let min = Infinity
    for (const { mesh, ids } of parts) {
      mesh.skeleton.update()
      for (const i of ids) min = Math.min(min, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y)
    }
    lows.push(min)
  }
  action.stop()
  mixer.setTime(0)
  lows.sort((x, y) => x - y)
  return lows[Math.floor(lows.length / 2)]
}

/**
 * ダンスの移動を消す。腰の水平位置から遅い動き（移動平均）を引き、その場の揺れ・ステップだけ残す。
 * 元のダンス（21 秒）は踊りながら最大 0.8 m ほど歩き、終わりは頭から 0.7 m ずれた所で終わる。
 * そのままループすると瞬間移動して見え、隣のピュルテくんにも重なる
 */
function removeTravel(clip, hipsName) {
  const track = clip.tracks.find((t) => t.name === `${hipsName}.position`)
  if (!track) return
  const { times, values } = track
  const out = values.slice()
  const half = TRAVEL_WINDOW / 2
  let lo = 0, hi = 0, sx = 0, sz = 0
  for (let i = 0; i < times.length; i++) {
    while (hi < times.length && times[hi] <= times[i] + half) {
      sx += values[hi * 3]
      sz += values[hi * 3 + 2]
      hi++
    }
    while (times[lo] < times[i] - half) {
      sx -= values[lo * 3]
      sz -= values[lo * 3 + 2]
      lo++
    }
    const n = hi - lo
    out[i * 3] = values[i * 3] - sx / n + values[0]
    out[i * 3 + 2] = values[i * 3 + 2] - sz / n + values[2]
  }
  track.values = out
}

/*
 * シオン（VRM 1.0）を WebGPU で描き、踊らせる（VRMA）。
 *
 * MToon は既定だと WebGL 用のシェーダー（ShaderMaterial）で作られ、WebGPURenderer では描けない。
 * 読み込みの時点で材質の型を MToonNodeMaterial（TSL 版）に差し替える。
 *
 * 大きさは変えない（1 単位 = 1 m のまま）。縮めると揺れもの（spring bone）の当たり判定が
 * ずれて髪が浮くため、カメラの側で合わせる。
 */
/**
 * onLoad(vrm, poser) = 読み込めたら呼ぶ（頭に乗せる物が骨を読む。poser = 姿勢を重ねる道具、pose.js）
 * onPose(vrm, dt) = 毎フレーム、踊りを再生した直後・VRM を更新する前に呼ぶ（しゃがみ・ジャンプを重ねる）
 */
export function ShionDancer({ onLoad, onPose }) {
  const [state, setState] = useState(null)
  const poseRef = useRef(onPose)
  useEffect(() => {
    poseRef.current = onPose
  }, [onPose])
  /** いま主に再生している方（actions の 0 / 1） */
  const cur = useRef(0)

  useEffect(() => {
    let dead = false
    const loader = new GLTFLoader()
    loader.register((parser) => new VRMLoaderPlugin(parser, {
      mtoonMaterialPlugin: new MToonMaterialLoaderPlugin(parser, { materialType: MToonNodeMaterial }),
    }))
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser))

    Promise.all([loader.loadAsync(shionUrl), loader.loadAsync(danceUrl)]).then(([gltf, anim]) => {
      const vrm = gltf.userData.vrm
      if (dead) {
        VRMUtils.deepDispose(vrm.scene)
        return
      }
      VRMUtils.removeUnnecessaryVertices(gltf.scene)
      VRMUtils.combineSkeletons(gltf.scene)
      vrm.scene.traverse((o) => {
        o.frustumCulled = false
        // 元の場面は強さ 10 の半球光で照らす。白い服と肌がそのままだと飽和して色が抜けるので、
        // シオンの材質の色（明るい面・影の面）だけを落とす
        for (const m of [o.material].flat()) {
          if (!m?.isMToonNodeMaterial) continue
          m.color.multiplyScalar(SHION_TONE)
          m.shadeColorFactor.multiplyScalar(SHION_TONE)
        }
      })
      // 視線の動きを VRMA から受ける部品。無いと createVRMAnimationClip が警告して自分で作る
      if (vrm.lookAt) {
        const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt)
        proxy.name = 'lookAtQuaternionProxy'
        vrm.scene.add(proxy)
      }
      // 骨の休みの位置（腰の高さ・脚の長さ）は、踊りが動かす前に測る
      const poser = createPoser(vrm)
      const mixer = new AnimationMixer(vrm.scene)
      const vrmAnimation = anim.userData.vrmAnimations?.[0]
      const clip = vrmAnimation && createVRMAnimationClip(vrmAnimation, vrm)
      if (clip) removeTravel(clip, vrm.humanoid.getNormalizedBoneNode('hips').name)
      const actions = clip ? [mixer.clipAction(clip), mixer.clipAction(clip.clone())] : []
      // 踊ると靴の底が床より約 7 cm 下に来る（そのままだと踊り・しゃがみとも足が床に埋まる）。測ってその分持ち上げる
      if (clip) vrm.scene.position.y = -danceSoleHeight(vrm, mixer, actions[0], clip.duration)
      for (const a of actions) {
        a.setLoop(LoopOnce, 1)
        a.clampWhenFinished = true
      }
      actions[0]?.play()
      setState({ vrm, mixer, actions, duration: clip?.duration ?? 0 })
      onLoad?.(vrm, poser)
    })
    return () => {
      dead = true
    }
    // onLoad は読み込みのきっかけにしない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => {
    if (!state) return
    state.mixer.stopAllAction()
    VRMUtils.deepDispose(state.vrm.scene)
  }, [state])

  useFrame((_, dt) => {
    if (!state) return
    const d = Math.min(dt, 1 / 20)
    // ループの継ぎ目: 終わりの FADE 秒で、もう 1 本を頭から始めて重ねて移す（同じ 1 本を巻き戻すと、終わりと頭の姿勢の差で跳ぶ）
    const { actions } = state
    const now = actions[cur.current]
    if (now && now.time >= state.duration - FADE) {
      const next = actions[1 - cur.current]
      next.reset().play()
      next.crossFadeFrom(now, FADE, false)
      cur.current = 1 - cur.current
    }
    state.mixer.update(d)
    poseRef.current?.(state.vrm, d)
    state.vrm.update(d)
  }, -1) // 肩に乗せる物より先に骨を動かす（負の順番なら R3F の自動の描画はそのまま）

  return state ? <primitive object={state.vrm.scene} /> : null
}
