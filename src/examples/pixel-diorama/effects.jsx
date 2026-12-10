// 光る粒の効果: ミスト（押している間だけ出る）とホタル
import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, MathUtils, Points, PointsMaterial, Vector3 } from 'three'
import { SCENT } from './shionMove'
import { SOUND } from './sound'
import { LIVE } from './stage'
import { SPRAY } from './usePressControls'

/** 光らない点で描く効果（層 1、輪郭の後）。update(t, pos) で毎フレーム位置を書く */
/** layer: 1 = 光がにじむ、4 = にじまない（pixelPipeline.ts の層） */
export function usePoints(n, color, opacity, update, layer = 1) {
  const pts = useMemo(() => {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3))
    const p = new Points(geo, new PointsMaterial({ color, size: 1, sizeAttenuation: false, transparent: true, opacity, depthWrite: false, blending: AdditiveBlending }))
    p.frustumCulled = false
    p.layers.set(layer)
    return p
  }, [n, color, opacity, layer])
  useFrame(({ clock }) => {
    const a = pts.geometry.attributes.position
    update(clock.elapsedTime, a.array)
    a.needsUpdate = true
  })
  return pts
}

/** ミスト: ボトルの口からピュルテくんの頭へ、広がりながら流れる小さな光る粒。頭の上で少し漂って消える。
 *  押している間（腕が上がりきってから）だけ粒を出す。離しても、出た粒は最後まで飛ぶ。
 *  粒が多く、にじみが重なって広がりすぎるので、にじまない層（4）に描き、少しだけ暗くする */
/** pump = 1 プッシュの間（秒。「シュッ」の音の間） */
const MIST = { n: 120, life: 2.6, pump: 0.42 }
/** ミストが頭に届いた時刻（last。時計の秒）と、届いていた時間の合計（total。秒）。ピュルテくんの反応と、花が咲くのに使う */
export const MIST_HIT = { last: -10, total: 0 }
/** 決まった乱数（描くたびに変わらない。0〜1） */
const rand = (n) => {
  const x = Math.sin(n * 91.7 + 17.3) * 43758.5453
  return x - Math.floor(x)
}
const MIST_COLOR = new Color(1.25, 1.08, 1.6)
const FLY_COLOR = new Color(2.2, 2.0, 0.6)

export function Mist() {
  const ps = useMemo(() => Array.from({ length: MIST.n }, (_, i) => ({ born: -1, a: rand(i), b: rand(i + 0.5), from: new Vector3() })), [])
  const em = useMemo(() => ({ last: 0, acc: 0, next: 0, pump: -10 }), [])
  const pts = usePoints(MIST.n, MIST_COLOR, 0.9, (t, p) => {
    const dt = Math.min(0.1, Math.max(0, t - em.last))
    em.last = t
    const rate = MIST.n / MIST.life
    if (SPRAY.on && SPRAY.w > 0.85) {
      if (t - em.pump > MIST.pump) {
        SOUND.spray()
        em.pump = t
      }
      em.acc += dt * rate
      while (em.acc >= 1) {
        em.acc -= 1
        const q = ps[em.next]
        em.next = (em.next + 1) % MIST.n
        q.born = t - em.acc / rate
        q.from.copy(LIVE.nozzle)
      }
    }
    else
      em.acc = 0
    // 色は持っているミストの香り（電車の商品を取るとオレンジ）
    pts.material.color.copy(SCENT.mist)
    let arriving = false
    ps.forEach(({ born, a, b, from }, i) => {
      const k = born < 0 ? 1 : (t - born) / MIST.life
      if (k > 0.6 && k < 0.8)
        arriving = true
      if (k >= 1) {
        p[i * 3 + 1] = -50 // 画面の外（カメラの奥行きの範囲外）
        return
      }
      const go = Math.min(1, k * 1.4)
      const r = 0.002 + go * 0.022
      p[i * 3] = MathUtils.lerp(from.x, LIVE.head.x, go) + Math.cos(a * 40) * r
      p[i * 3 + 1] = MathUtils.lerp(from.y, LIVE.head.y, go) + Math.sin(b * 40) * r * 0.6 + go * 0.015 - Math.max(0, k - 0.7) * 0.04
      p[i * 3 + 2] = MathUtils.lerp(from.z, LIVE.head.z, go) + Math.sin(a * 40) * r
    })
    if (arriving) {
      MIST_HIT.last = t
      MIST_HIT.total += dt
    }
  }, 4)
  return <primitive object={pts}/>
}

/** ホタル: 草の上をゆっくり漂う暖色の点 */
export function Fireflies() {
  const flies = useMemo(() => Array.from({ length: 28 }, (_, i) => [rand(i + 300) * 0.8 - 0.45, 0.4 + rand(i + 300.25) * 0.2, rand(i + 300.5) * 0.3, rand(i + 300.75) * 6]), [])
  // ミストを浴びている間、半分ほどのホタルがピュルテくんの頭のまわりへ寄ってくる（離れると戻る）
  const near = useMemo(() => ({ k: 0, last: 0 }), [])
  const pts = usePoints(28, FLY_COLOR, 1, (t, p) => {
    near.k = MathUtils.damp(near.k, t - MIST_HIT.last < 1 ? 1 : 0, 0.8, Math.min(0.1, t - near.last))
    near.last = t
    flies.forEach((f, i) => {
      const k = i % 2 ? near.k * 0.85 : 0
      const x = f[0] + Math.sin(t * 0.4 + f[3]) * 0.03, y = f[1] + Math.sin(t * 0.7 + f[3] * 2) * 0.02, z = f[2] + Math.cos(t * 0.5 + f[3]) * 0.03
      const a = f[3] + t * 0.6
      p[i * 3] = MathUtils.lerp(x, LIVE.head.x + Math.cos(a) * 0.05, k)
      p[i * 3 + 1] = MathUtils.lerp(y, LIVE.head.y + 0.02 + Math.sin(a * 1.3) * 0.02, k)
      p[i * 3 + 2] = MathUtils.lerp(z, LIVE.head.z + Math.sin(a) * 0.05, k)
    })
  })
  return <primitive object={pts}/>
}
