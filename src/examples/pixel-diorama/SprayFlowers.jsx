// 吹き続けると、ベンチの前の地面にラベンダー色の小さな花が 1 本ずつ咲く（ミストが頭に届いていた時間の合計で決まる）。
// 小さすぎて線を引くと塗りつぶされるので、光は当てるが線は引かない層（3）に描く
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, Color, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { MIST_HIT } from './effects'
import { useGround } from './ground'
import { SCENT } from './shionMove'
import { SOUND } from './sound'
import { BENCH_MID } from './stage'

/** 本数、最初の 1 本が咲くまでの時間、次が咲くまでの間（秒。ミストが届いていた時間）、伸びる速さ（秒）。花と茎の大きさ（場面の単位） */
const FLOWERS = { n: 24, first: 0.8, every: 0.32, grow: 0.5, head: 0.008, stem: [0.014, 0.026] }
const COLORS = ['#c4a8f0', '#ece6f4', '#9a6ad8', '#d9c4ee']

/** 決まった乱数（毎回同じ場所に咲く） */
const rand = (n) => {
  const x = Math.sin(n * 91.7 + 17.3) * 43758.5453
  return x - Math.floor(x)
}

export function SprayFlowers() {
  const ground = useGround()
  // ベンチの前の、歩ける地面の上に置く（ベンチから 0.07〜0.22 の扇形）
  const spots = useMemo(() => {
    const out = []
    for (let n = 0; out.length < FLOWERS.n && n < 600; n++) {
      const a = (rand(n) - 0.5) * 2.4, r = 0.07 + rand(n + 0.5) * 0.15
      const x = BENCH_MID.x + Math.sin(a) * r, z = BENCH_MID.z + 0.04 + Math.cos(a) * r
      const f = ground.floor(x, z)
      if (f === null)
        continue
      const h = FLOWERS.stem[0] + rand(n + 0.25) * (FLOWERS.stem[1] - FLOWERS.stem[0])
      out.push({ p: new Vector3(x, f, z), h, c: new Color(COLORS[out.length % COLORS.length]) })
    }
    return out
  }, [ground])
  const [heads, stems] = useMemo(() => {
    const h = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshStandardMaterial({ roughness: 0.7 }), spots.length)
    const s = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ color: '#4f6b3a', roughness: 0.9 }), spots.length)
    spots.forEach((f, i) => h.setColorAt(i, f.c))
    for (const m of [h, s]) {
      m.layers.set(3)
      m.frustumCulled = false
    }
    return [h, s]
  }, [spots])
  useEffect(() => () => [heads, stems].forEach((m) => (m.geometry.dispose(), m.material.dispose())), [heads, stems])
  const bloomed = useMemo(() => ({ n: 0 }), [])
  const m = useMemo(() => new Matrix4(), []), q = useMemo(() => new Quaternion(), []), v = useMemo(() => new Vector3(), []), sc = useMemo(() => new Vector3(), [])
  useFrame(() => {
    spots.forEach((f, i) => {
      const k = Math.min(1, Math.max(0, (MIST_HIT.total - FLOWERS.first - i * FLOWERS.every) / FLOWERS.grow))
      if (k > 0 && i >= bloomed.n) {
        // 咲くときの色 = 今持っているミストの香りの花
        heads.setColorAt(i, f.c.set(SCENT.flowers[i % SCENT.flowers.length]))
        if (heads.instanceColor)
          heads.instanceColor.needsUpdate = true
        SOUND.bloom(i)
        bloomed.n = i + 1
      }
      // 少し行き過ぎて戻る伸び方
      const g = k <= 0 ? 0 : 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2
      const h = f.h * Math.min(1, k * 1.6)
      stems.setMatrixAt(i, m.compose(v.copy(f.p).setY(f.p.y + h / 2), q, sc.set(0.0016, Math.max(1e-5, h), 0.0016)))
      heads.setMatrixAt(i, m.compose(v.copy(f.p).setY(f.p.y + h), q, sc.setScalar(Math.max(1e-5, FLOWERS.head * g))))
    })
    heads.instanceMatrix.needsUpdate = stems.instanceMatrix.needsUpdate = true
  })
  return (<>
    <primitive object={stems}/>
    <primitive object={heads}/>
  </>)
}
