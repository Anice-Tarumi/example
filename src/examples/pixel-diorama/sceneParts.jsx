// 場面の物: 光、Tripo の模型、座面の跡を隠す板
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { useEffect, useMemo } from 'react'
import { DirectionalLight, PointLight, Vector3 } from 'three'
import { BENCH_MID, DIORAMA_SRC, FACING, LAMP_AT, LIVE, num, onBench } from './stage'

/** シオンの足を切り取った跡で、ベンチの前の床に空いた穴（x 0.01〜0.10・z 0.12〜0.19。ground-mask.py の地図で見つけた）を、床の色の板でふさぐ */
export function FloorPatch() {
  return (<mesh position={[0.056, 0.2695, 0.154]} rotation={[0, FACING, 0]} receiveShadow>
    <boxGeometry args={[0.11, 0.004, 0.085]}/>
    <meshStandardMaterial color="#38332e" roughness={0.95}/>
  </mesh>)
}

/** 切り取った後の座面に残る、Tripo のピュルテくんの跡（紫）を、座面と同じ色の板で隠す */
export function SeatPatch() {
  const at = onBench(0.08, 0.0, -0.002)
  return (<mesh position={at.toArray()} rotation={[0, FACING, 0]} castShadow receiveShadow>
    <boxGeometry args={[0.15, 0.006, 0.06]}/>
    <meshStandardMaterial color="#3a2a22" roughness={0.95}/>
  </mesh>)
}

/** 夕暮れ: 青緑の空の光、夕焼けの側からの低い暖色、縁の光、街灯、ミスト。主光と縁の光はカメラと一緒に回る（農場と同じ） */
export function Lights() {
  const camera = useThree((s) => s.camera)
  const key = useMemo(() => {
    const l = new DirectionalLight(0xffd8c4, num('key', 0.75))
    l.castShadow = true
    l.shadow.mapSize.set(1024, 1024)
    Object.assign(l.shadow.camera, { left: -0.8, right: 0.8, top: 0.8, bottom: -0.8, near: 0.1, far: 6 })
    l.shadow.bias = -0.002
    return l
  }, [])
  const rim = useMemo(() => new DirectionalLight(0x5ad0ff, num('rim', 0.9)), [])
  const lamp = useMemo(() => {
    const l = new PointLight(0xffa850, num('lamp', 0.7), 0.32, 1.6)
    l.position.copy(LAMP_AT)
    return l
  }, [])
  const mist = useMemo(() => {
    const l = new PointLight(0xb070ff, num('mist', 0), 0.22, 1.5)
    return l
  }, [])
  const camR = useMemo(() => new Vector3(), []), camF = useMemo(() => new Vector3(), []), camH = useMemo(() => new Vector3(), [])
  useEffect(() => {
    for (const l of [key, rim, lamp, mist])
      l.layers.enableAll();
  }, [key, rim, lamp, mist])
  useFrame(({ clock }) => {
    camR.setFromMatrixColumn(camera.matrixWorld, 0)
    camF.setFromMatrixColumn(camera.matrixWorld, 2)
    camH.set(camF.x, 0, camF.z).normalize()
    key.position.set(0, 1.4, 0).addScaledVector(camR, -1.1).addScaledVector(camH, 0.4)
    rim.position.set(0, 0.9, 0).addScaledVector(camR, 0.3).addScaledVector(camH, -1.2)
    mist.position.lerpVectors(LIVE.nozzle, LIVE.head, 0.6)
    mist.intensity = num('mist', 0) * (0.85 + 0.15 * Math.sin(clock.elapsedTime * 3))
  })
  return (<>
    <hemisphereLight args={[0x7aa8d8, 0x3a3428, num('hemi', 1.9)]} layers-mask={0xffffffff}/>
    <primitive object={key}/>
    <primitive object={key.target}/>
    <primitive object={rim}/>
    <primitive object={lamp}/>
    <primitive object={mist}/>
  </>)
}


/** Tripo の模型。表面が細かすぎて折れ目の線が汚れるので、層 2（外形の線だけ）に入れる */
export function Diorama() {
  // 模型は Draco で圧縮してある（sinn-purete の design/concept/pixel-diorama/models/draco.py）。drei の useGLTF が解く
  const gltf = useGLTF(DIORAMA_SRC)
  useMemo(() => {
    gltf.scene.traverse((o) => {
      const m = o
      if (!m.isMesh)
        return
      m.castShadow = m.receiveShadow = true
      const mat = m.material
      mat.metalness = 0
      mat.roughness = 0.9
      // Tripo の色画像には、元の絵のピュルテくん・シオンの靴・ミストの紫が、ベンチの周りに焼き込まれて残っている。
      // ベンチの周りだけ、紫の画素を同じ明るさの錆びた茶色に置き換える（離れた所の土や錆にも赤紫寄りの色があるので範囲を切る）
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vPxdWorld;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvPxdWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPxdWorld;').replace('#include <map_fragment>', `#include <map_fragment>
      {
      vec3 c = diffuseColor.rgb;
      float near = (1.0 - smoothstep(0.2, 0.24, distance(vPxdWorld.xz, vec2(${BENCH_MID.x.toFixed(3)}, ${BENCH_MID.z.toFixed(3)})))) * step(0.25, vPxdWorld.y);
      float purple = smoothstep(0.004, 0.025, min(c.r, c.b) - c.g) * near;
      float l = dot(c, vec3(0.3, 0.55, 0.15));
      diffuseColor.rgb = mix(c, l * vec3(1.15, 0.92, 0.72), purple);
      }`)
      }
      m.layers.set(2)
    })
  }, [gltf])
  return <primitive object={gltf.scene}/>
}
