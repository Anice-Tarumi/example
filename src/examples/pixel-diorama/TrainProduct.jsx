// 電車の床に置いた商品（HOUSE OF ヘア&ボディミスト PISTACHIO ORANGE。public/assets/mist-orange.glb、実寸 m、原点 = 底）。
// 近くで E（またはタップ）すると、シオンが手を伸ばして取る（shionMove.ts）。取ると手のボトルがこれに替わり、ミストと花がオレンジになる。
// 小さくて暗い電車の中では見つけにくいので、上に光る粒を少し瞬かせる
import { useFrame, useLoader } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { Color } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { usePoints } from './effects'
import { BOTTLE, BOTTLE_LAVENDER, BOTTLE_NOZZLE } from './shionRig'
import { MOVE, SPOTS } from './shionMove'
import { CAST } from './stage'
import mistOrangeUrl from './assets/mist-orange.glb?url'

const SRC = mistOrangeUrl
/** 場面で 1 m がいくつか（シオンの身長 0.281 = 約 1.5 m） */
const M = CAST.shion.height / 1.5
/** 握る所（底から 7 cm）と吹き口（握る所から。+Z を向く前提） */
const GRIP = 0.07
const NOZZLE = [0, 0.077, 0.012]
const LAVENDER_NOZZLE = [0, 0.066, 0.012]

export function TrainProduct() {
  const gltf = useLoader(GLTFLoader, SRC)
  const [onFloor, inHand] = useMemo(() => {
    const prep = (o) => {
      // 小さいので線を引かず、光だけ当てる（層 3）
      o.traverse((c) => {
        c.layers.set(3)
        if (c.isMesh)
          c.castShadow = true
      })
      return o
    }
    const a = prep(gltf.scene.clone(true))
    a.position.copy(SPOTS.product)
    a.rotation.y = 0.6
    a.scale.setScalar(M)
    // 手の中: BOTTLE（実寸 m、原点 = 握る所）の子にする
    const b = prep(gltf.scene.clone(true))
    b.position.y = -GRIP
    b.visible = false
    return [a, b]
  }, [gltf])
  useEffect(() => {
    BOTTLE.add(inHand)
    return () => void BOTTLE.remove(inHand)
  }, [inHand])

  const glint = usePoints(6, useMemo(() => new Color(2.4, 1.7, 0.8), []), 1, (t, p) => {
    for (let i = 0; i < 6; i++) {
      const a = i * 1.7 + t * 0.8, on = MOVE.held !== 'orange' && Math.sin(t * 2.2 + i * 2.1) > 0.55
      p[i * 3] = SPOTS.product.x + Math.cos(a) * 0.012
      p[i * 3 + 1] = on ? SPOTS.product.y + 0.02 + ((t * 0.02 + i * 0.006) % 0.03) : -50
      p[i * 3 + 2] = SPOTS.product.z + Math.sin(a) * 0.012
    }
  })

  // 持っているミストに合わせて、電車の床・手の中・吹き口を毎フレームそろえる（開き直すと最初のラベンダーに戻る）
  useFrame(() => {
    const has = MOVE.held === 'orange'
    onFloor.visible = !has
    inHand.visible = has
    BOTTLE_LAVENDER.visible = !has
    BOTTLE_NOZZLE.set(...(has ? NOZZLE : LAVENDER_NOZZLE))
  })

  return (
    <>
      <primitive object={onFloor} />
      <primitive object={glint} />
    </>
  )
}
