import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { placeItem } from './rig'
import { skeletonVertexShader, skeletonFragmentShader } from './glsl/surface'

/**
 * 本文とボタンの骨組み。全部を 1 つの InstancedMesh で描く。
 *
 * 本文の文字までは 3D に写さない。行の矩形だけを棒にする。文字を写すと
 * フォントの差で窓の縁に 2 重の字が出るし、潜った後は読めなくてよい。
 * 「ページの裏にはこういう骨組みがある」と分かれば足りる。
 */
export function Skeleton({ dive, count, params }) {
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1)
    g.setAttribute('aShape', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(count, 1) * 4), 4))
    const glow = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(count, 1)), 1)
    glow.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aGlow', glow)
    return g
  }, [count])

  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: skeletonVertexShader,
    fragmentShader: skeletonFragmentShader,
    uniforms: {
      uInk: { value: new THREE.Color('#0b0b0c') },
      uGlowColor: { value: new THREE.Color('#cfe6ff') },
      uFogColor: { value: new THREE.Color() },
      uFogNear: { value: 1e5 },
      uFogFar: { value: 2e5 },
    },
    transparent: true,
    depthWrite: false,
  }), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => material.dispose(), [material])

  const mesh = useRef(null)
  const shaped = useRef(null)
  const at = useMemo(() => ({}), [])
  const m4 = useMemo(() => new THREE.Matrix4(), [])
  const pos = useMemo(() => new THREE.Vector3(), [])
  const scl = useMemo(() => new THREE.Vector3(), [])
  const rot = useMemo(() => new THREE.Quaternion(), [])

  useFrame(() => {
    const m = mesh.current
    const f = dive.frame
    if (!m || !f.active) return
    const bars = dive.layout.bars

    /*
     * 形は測り直したときだけ書く。**ジオメトリが作り直されたときも書く。**
     * 本数が変わると、測り直しの直後のフレームは古いジオメトリに書いてしまい、
     * 作り直した方は 0 のまま残る。
     */
    if (shaped.current?.layout !== dive.layout || shaped.current?.geometry !== geometry) {
      shaped.current = { layout: dive.layout, geometry }
      const a = geometry.attributes.aShape
      for (let i = 0; i < count; i++) {
        const b = bars[i]
        if (b) a.setXYZW(i, b.w, b.h, b.radius, b.fill)
      }
      a.needsUpdate = true
    }

    const glow = geometry.attributes.aGlow
    for (let i = 0; i < count; i++) {
      const b = bars[i]
      if (!b) continue
      placeItem(f, b, params.stagger, params.depth, at)
      pos.set(at.x, at.y, at.z)
      // 見えない物は潰す。InstancedMesh には 1 本ずつの visible が無い
      scl.set(at.visible ? b.w : 0, at.visible ? b.h : 0, 1)
      m.setMatrixAt(i, m4.compose(pos, rot, scl))
      glow.array[i] = at.t
    }
    m.instanceMatrix.needsUpdate = true
    glow.needsUpdate = true

    material.uniforms.uFogColor.value.copy(f.bg)
    material.uniforms.uFogNear.value = f.fogNear
    material.uniforms.uFogFar.value = f.fogFar
  })

  if (count === 0) return null
  return <instancedMesh ref={mesh} args={[geometry, material, count]} frustumCulled={false} />
}
