import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { getArtworks } from './art'
import { placeItem } from './rig'
import { surfaceVertexShader, cardFragmentShader, typeFragmentShader } from './glsl/surface'

/** 残像の最大枚数。leva の上限と揃える */
export const SLICE_MAX = 8
/** 残像の間隔（px）。潜り切ったとき */
const SLICE_GAP = 34

const INK = new THREE.Color('#0b0b0c')
const WHITE = new THREE.Color('#ffffff')

/** カードごとの傾き。毎回ばらばらだと、押すたびに別の場面に見える */
const TILTS = [
  [0.22, -0.38, 0.04], [-0.18, 0.3, -0.05], [0.3, 0.22, 0.03],
  [-0.26, -0.28, -0.04], [0.16, 0.42, 0.06], [-0.3, -0.2, 0.02],
]

function usePlanes() {
  const plane = useMemo(() => new THREE.PlaneGeometry(1, 1), [])
  const sliced = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1)
    const layers = Float32Array.from({ length: SLICE_MAX }, (_, i) => i)
    g.setAttribute('aLayer', new THREE.InstancedBufferAttribute(layers, 1))
    return g
  }, [])
  useEffect(() => () => { plane.dispose(); sliced.dispose() }, [plane, sliced])
  return { plane, sliced }
}

function fogUniforms() {
  return {
    uFogColor: { value: new THREE.Color() },
    uFogNear: { value: 1e5 },
    uFogFar: { value: 2e5 },
  }
}

function syncFog(u, frame) {
  u.uFogColor.value.copy(frame.bg)
  u.uFogNear.value = frame.fogNear
  u.uFogFar.value = frame.fogFar
}

function makePair(fragmentShader, extra, depthWrite = true) {
  const uniforms = () => ({ uSize: { value: new THREE.Vector2(1, 1) }, uMap: { value: null }, ...fogUniforms(), ...extra() })
  const main = new THREE.ShaderMaterial({
    vertexShader: surfaceVertexShader,
    fragmentShader,
    uniforms: uniforms(),
    transparent: true,
    depthWrite,
  })
  const slice = new THREE.ShaderMaterial({
    vertexShader: surfaceVertexShader,
    fragmentShader,
    defines: { SLICE: '' },
    uniforms: { ...uniforms(), uGap: { value: 0 }, uCount: { value: 1 }, uAmount: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  return { main, slice }
}

/**
 * 1 要素 = 本体の板 + 後ろの残像（インスタンス）。
 *
 * **描く順は「深度を書く板 → 加算の物」。** 加算の物（残像・格子・星）は深度を
 * 書かずに後から描けば、板の裏に回った分だけ深度で消え、手前の分は上に足される。
 * 逆順だと、手前にある格子の線が後から来た板に塗り潰される。
 * 置き場所は毎フレーム `dive.layout` から引く。ここで持つのは数だけ。
 */
function useSurfaceFrame(dive, kind, pairs, groups, slices, params, apply) {
  const at = useMemo(() => ({}), [])
  useFrame(() => {
    const f = dive.frame
    if (!f.active) return
    const items = dive.layout[kind]
    for (let i = 0; i < pairs.length; i++) {
      const it = items[i]
      const g = groups.current[i]
      if (!it || !g) continue
      placeItem(f, it, params.stagger, params.depth, at)
      g.visible = at.visible
      if (!at.visible) continue
      g.position.set(at.x, at.y, at.z)

      const { main, slice } = pairs[i]
      main.uniforms.uSize.value.set(it.w, it.h)
      slice.uniforms.uSize.value.set(it.w, it.h)
      slice.uniforms.uGap.value = SLICE_GAP * at.t * params.depth
      slice.uniforms.uCount.value = params.slices
      slice.uniforms.uAmount.value = at.t
      syncFog(main.uniforms, f)
      syncFog(slice.uniforms, f)
      const s = slices.current[i]
      if (s) {
        s.count = params.slices
        s.visible = params.slices > 0 && at.t > 0.01
      }
      // 種類ごとの上書きは最後に。共通の値で潰されないように
      apply(i, it, at, g)
    }
  })
}

function SurfaceGroups({ pairs, groups, slices, geometry }) {
  return pairs.map((p, i) => (
    <group key={i} ref={(g) => { groups.current[i] = g }}>
      <instancedMesh
        ref={(m) => { slices.current[i] = m }}
        args={[geometry.sliced, p.slice, SLICE_MAX]}
        frustumCulled={false}
        renderOrder={1}
      />
      <mesh geometry={geometry.plane} material={p.main} frustumCulled={false} />
    </group>
  ))
}

export function Cards({ dive, count, params }) {
  const geometry = usePlanes()
  const textures = useMemo(() => getArtworks().map(({ canvas }) => {
    const t = new THREE.CanvasTexture(canvas)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }), [])
  useEffect(() => () => textures.forEach((t) => t.dispose()), [textures])

  const pairs = useMemo(() => Array.from({ length: count }, () => makePair(cardFragmentShader, () => ({
    uRadius: { value: 0 },
    uGlow: { value: 0 },
    uRim: { value: new THREE.Color('#bfe0ff') },
  }))), [count])
  useEffect(() => () => pairs.forEach((p) => { p.main.dispose(); p.slice.dispose() }), [pairs])

  const groups = useRef([])
  const slices = useRef([])

  useSurfaceFrame(dive, 'cards', pairs, groups, slices, params, (i, it, at, g) => {
    const tilt = TILTS[it.index % TILTS.length]
    g.rotation.set(tilt[0] * at.t, tilt[1] * at.t, tilt[2] * at.t)
    // 潜り切った後も止めない。止まると写真を貼った板にしか見えない
    g.position.y += Math.sin(dive.frame.time * 0.7 + i * 1.3) * 14 * at.t
    const tex = textures[it.index % textures.length]
    for (const m of [pairs[i].main, pairs[i].slice]) {
      m.uniforms.uMap.value = tex
      m.uniforms.uRadius.value = it.radius
    }
    pairs[i].main.uniforms.uGlow.value = at.t
  })

  return <SurfaceGroups pairs={pairs} groups={groups} slices={slices} geometry={geometry} />
}

export function TypeLines({ dive, count, params }) {
  const geometry = usePlanes()
  /*
   * 見出しは深度を書かない。文字の縁の半透明な画素まで深度を書くと、後ろの
   * 残像がそこだけ消え、字の周りに黒い縁取りが出る。
   */
  const pairs = useMemo(() => Array.from({ length: count }, () => makePair(typeFragmentShader, () => ({
    uColor: { value: new THREE.Color() },
  }), false)), [count])
  useEffect(() => () => pairs.forEach((p) => { p.main.dispose(); p.slice.dispose() }), [pairs])

  const groups = useRef([])
  const slices = useRef([])

  useSurfaceFrame(dive, 'types', pairs, groups, slices, params, (i, it, at, g) => {
    // 見出しは傾けない。読めなくなると、ページから来た物だと分からない
    g.rotation.set(0, 0, 0)
    for (const m of [pairs[i].main, pairs[i].slice]) {
      m.uniforms.uMap.value = it.texture
      m.uniforms.uColor.value.copy(INK).lerp(WHITE, Math.min(1, at.t * 1.6))
    }
    // 字の残像は控えめに。強いと見出しが滲んで読めない
    pairs[i].slice.uniforms.uAmount.value = at.t * 0.55
  })

  return <SurfaceGroups pairs={pairs} groups={groups} slices={slices} geometry={geometry} />
}
