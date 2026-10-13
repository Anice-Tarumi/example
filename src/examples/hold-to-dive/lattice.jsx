import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { latticeVertexShader, latticeFragmentShader, starVertexShader, starFragmentShader } from './glsl/lattice'

/** 格子の 1 マス（px）。画面の奥行き方向も同じ間隔で切る */
const CELL = 180
const LAYER = 300
const Z_NEAR = 300
const Z_FAR = -2700
/** 格子がスクロールに付いてくる割合。1 だとページと同じ速さ */
const PARALLAX = 0.5

/**
 * 格子の線。各層に縦横の線、層をまたいで奥行きの線を張る。
 * 見回しても端が見えないよう、画面の 1.7 倍まで張る。
 */
function buildLattice(W, H) {
  const nx = Math.ceil((W * 1.7) / CELL)
  // スクロールでずらす 1 マスぶん、上下に余らせる
  const ny = Math.ceil((H * 1.7) / CELL) + 1
  const x0 = -nx * CELL
  const x1 = nx * CELL
  const y0 = -ny * CELL
  const y1 = ny * CELL
  const pts = []
  for (let z = Z_FAR; z <= Z_NEAR; z += LAYER) {
    for (let j = -ny; j <= ny; j++) pts.push(x0, j * CELL, z, x1, j * CELL, z)
    for (let i = -nx; i <= nx; i++) pts.push(i * CELL, y0, z, i * CELL, y1, z)
  }
  // 奥行きの線は 1 つおき。全部張ると正面の格子が潰れて見える
  for (let i = -nx; i <= nx; i += 2) {
    for (let j = -ny; j <= ny; j += 2) pts.push(i * CELL, j * CELL, Z_FAR, i * CELL, j * CELL, Z_NEAR)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  return g
}

function buildStars(W, H, count) {
  const pos = new Float32Array(count * 3)
  const size = new Float32Array(count)
  const seed = new Float32Array(count)
  // 乱数は固定。サイズを変えるたびに星空が入れ替わると落ち着かない
  let s = 1234567
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() * 2 - 1) * W * 1.6
    pos[i * 3 + 1] = (rnd() * 2 - 1) * H * 1.6
    pos[i * 3 + 2] = Z_FAR + rnd() * (Z_NEAR - Z_FAR)
    seed[i] = rnd()
    size[i] = seed[i] > 0.86 ? 26 + rnd() * 22 : 5 + rnd() * 7
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
  return g
}

export function Lattice({ dive, params }) {
  const size = useThree((s) => s.size)
  const dpr = useThree((s) => s.viewport.dpr)
  const group = useRef(null)

  const lines = useMemo(() => buildLattice(size.width, size.height), [size.width, size.height])
  const stars = useMemo(() => buildStars(size.width, size.height, 520), [size.width, size.height])
  useEffect(() => () => lines.dispose(), [lines])
  useEffect(() => () => stars.dispose(), [stars])

  const lineMat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: latticeVertexShader,
    fragmentShader: latticeFragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uSpread: { value: 0 },
      uAlpha: { value: 0 },
      uGold: { value: 0 },
      uColor: { value: new THREE.Color() },
      uFogNear: { value: 1e5 },
      uFogFar: { value: 2e5 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }), [])
  const starMat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: starVertexShader,
    fragmentShader: starFragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: 1 },
      uAlpha: { value: 0 },
      uFogNear: { value: 1e5 },
      uFogFar: { value: 2e5 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }), [])
  useEffect(() => () => { lineMat.dispose(); starMat.dispose() }, [lineMat, starMat])

  useFrame(() => {
    const f = dive.frame
    const g = group.current
    if (!g || !f.active) return
    const t = f.t
    /*
     * 背景が暗くなってから出す。遠くにいる間に見せると、層が詰まって網の
     * 壁になる。
     */
    const alpha = THREE.MathUtils.smoothstep(t, 0.2, 0.75)
    g.visible = alpha > 0.002

    /*
     * 奥から迫ってくる。止まった格子の前でページが遠のくだけだと、
     * 潜ったのではなく引いたように見える。
     */
    g.position.z = THREE.MathUtils.lerp(-700, 0, t)
    g.position.y = (f.scroll * PARALLAX) % CELL

    const u = lineMat.uniforms
    u.uTime.value = f.time
    u.uSpread.value = t
    u.uAlpha.value = alpha
    u.uGold.value = params.gold
    u.uColor.value.set(params.latticeColor)
    /*
     * 格子は霧を近くに置く。遠い層まで見えると、層ごとの線が透視でずれて
     * 重なり、格子ではなく縞の壁になる。手前の数層だけ見えれば奥行きは出る。
     */
    u.uFogNear.value = f.dist - 300
    u.uFogFar.value = f.dist + 1500

    const s = starMat.uniforms
    s.uTime.value = f.time
    s.uAlpha.value = alpha
    // 点の大きさは px で決める。画面の縦が見込む角度から 1 単位の px を出す
    s.uScale.value = (dpr * f.H) / (2 * Math.tan(THREE.MathUtils.degToRad(dive.camera.fov) / 2))
    s.uFogNear.value = f.fogNear
    s.uFogFar.value = f.fogFar
  })

  return (
    <group ref={group} visible={false}>
      <lineSegments geometry={lines} material={lineMat} frustumCulled={false} renderOrder={1} />
      <points geometry={stars} material={starMat} frustumCulled={false} renderOrder={1} />
    </group>
  )
}
