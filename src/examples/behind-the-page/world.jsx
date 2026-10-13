import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { BOARD, BALL, ELEMENTS, RAILS } from './level'
import { drawFace, sideColor, faceStyle } from './faces'

const faceStyleColor = (el) => new THREE.Color(faceStyle(el).bg)

/** 盤面の座標（y 下向き）→ ワールド（y 上向き、盤面の中心が原点） */
export const toWorldX = (x) => x - BOARD.w / 2
export const toWorldY = (y) => BOARD.h / 2 - y

/**
 * 正面は照らさない（MeshBasic）。押した瞬間の 3D は 2D のページと同じ色で
 * なければならない。照らすと光の当たり方で正面の色が変わり、窓の縁でずれる。
 * 側面・天面だけ照らして、立体だと分かるようにする。
 */
function faceMaterials(el) {
  const front = new THREE.MeshBasicMaterial({
    map: drawFace(el),
    transparent: true,
    // 角丸の外を捨てる。半透明で残すと、後ろの側面が角に透けて見える
    alphaTest: 0.5,
    toneMapped: false,
  })
  const side = new THREE.MeshStandardMaterial({ color: sideColor(el), roughness: 0.85 })
  return { front, side }
}

/**
 * 正面の絵は状態（トグルの入切、ゴールに入ったか）で描き直す。
 * DOM 側も同じ状態で描くので、窓の縁で絵がずれない。
 */
function useFaceState(front, el, on, reached) {
  // 最初の絵は faceMaterials で描いてある。変わったときだけ描き直す
  const drawn = useRef({ on: false, reached: false })
  useEffect(() => {
    if (drawn.current.on === on && drawn.current.reached === reached) return
    drawn.current = { on, reached }
    const old = front.map
    front.map = drawFace(el, { on, reached })
    front.needsUpdate = true
    old?.dispose()
  }, [front, el, on, reached])
}

function Slab({ el, game, on, reached }) {
  const { geometry, materials, front } = useMemo(() => {
    const { front, side } = faceMaterials(el)
    const depth = el.z1 - el.z0
    if (!el.hole) {
      const g = new THREE.BoxGeometry(el.w, el.h, depth)
      /*
       * BoxGeometry の面の順: +x, -x, +y, -y, +z（正面）, -z。
       * 回る板は、奥を向いたとき ±x の面が正面に来る。そこも照らさない色にする。
       */
      if (el.spin) {
        const flat = new THREE.MeshBasicMaterial({ color: faceStyleColor(el), toneMapped: false })
        return { geometry: g, materials: [flat, flat, side, side, front, side], front }
      }
      return { geometry: g, materials: [side, side, side, side, front, side], front }
    }
    /*
     * 縦の穴の空いた板。上から見た形（x と奥行き）に丸い穴を空けて、
     * 下へ押し出す。正面には穴が無いので、正面の絵は別の板で貼る。
     */
    const shape = new THREE.Shape()
    shape.moveTo(0, el.z0)
    shape.lineTo(el.w, el.z0)
    shape.lineTo(el.w, el.z1)
    shape.lineTo(0, el.z1)
    shape.closePath()
    const hole = new THREE.Path()
    hole.absarc(el.hole.x - el.x, el.hole.z, el.hole.r, 0, Math.PI * 2, true)
    shape.holes.push(hole)
    const g = new THREE.ExtrudeGeometry(shape, { depth: el.h, bevelEnabled: false, curveSegments: 32 })
    // 形の y を奥行き（z）へ、押し出し（z）を下向き（−y）へ倒す
    g.rotateX(Math.PI / 2)
    return { geometry: g, materials: [side, side], front }
  }, [el])

  useEffect(() => () => {
    geometry.dispose()
    for (const m of new Set([...materials, front])) {
      m.map?.dispose()
      m.dispose()
    }
  }, [geometry, materials, front])

  useFaceState(front, el, on, reached)

  /*
   * 仕掛けの動き。奥行きの移動（slide）と縦軸の回転（spin）。
   * 進み具合は Rig が game.progress に書く。当たり判定も同じ値から形を取る。
   */
  const ref = useRef(null)
  useFrame(() => {
    const o = ref.current
    if (!o) return
    if (el.slide) {
      const k = game.progress[el.slide.key]
      const dz = (el.slide.z0 - el.z0) * k
      o.position.z = el.hole ? dz : (el.z0 + el.z1) / 2 + dz
    }
    if (el.spin) o.rotation.y = (1 - game.progress[el.spin.key]) * (Math.PI / 2)
  })

  if (el.hole) {
    return (
      <group ref={ref} position={[toWorldX(el.x), toWorldY(el.y), 0]}>
        <mesh geometry={geometry} material={materials} />
        <mesh position={[el.w / 2, -el.h / 2, el.z1 + 0.003]} material={front}>
          <planeGeometry args={[el.w, el.h]} />
        </mesh>
      </group>
    )
  }
  return (
    <mesh
      ref={ref}
      geometry={geometry}
      material={materials}
      position={[toWorldX(el.x + el.w / 2), toWorldY(el.y + el.h / 2), (el.z0 + el.z1) / 2]}
    />
  )
}

/** 広告の裏の坂。上面が sim.js の坂の面に一致するよう、厚みぶん下げて置く */
function Rail({ rail }) {
  // 左から右の向きに揃える。逆向きだと角度が 180° 回り、板の上下が裏返る
  const [a, b] = rail.x0 < rail.x1 ? [[rail.x0, rail.y0], [rail.x1, rail.y1]] : [[rail.x1, rail.y1], [rail.x0, rail.y0]]
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  const angle = Math.atan2(-dy, dx)
  const nx = Math.sin(angle) * (rail.t / 2)
  const ny = -Math.cos(angle) * (rail.t / 2)
  const cx = toWorldX((a[0] + b[0]) / 2) + nx
  const cy = toWorldY((a[1] + b[1]) / 2) + ny
  return (
    <mesh position={[cx, cy, (rail.z0 + rail.z1) / 2]} rotation={[0, 0, angle]}>
      <boxGeometry args={[len, rail.t, rail.z1 - rail.z0]} />
      {/* 裏にしか無い物は光らせる。暗い 3D で灰色だと、覗いても気づかない */}
      <meshStandardMaterial color="#38c8ff" emissive="#1aa3ff" emissiveIntensity={0.9} roughness={0.4} />
    </mesh>
  )
}

function Ball({ game }) {
  const ref = useRef(null)
  useFrame(() => {
    const m = ref.current
    const b = game.ball
    if (!m) return
    m.position.set(toWorldX(b.x), toWorldY(b.y), BALL.lane)
    m.rotation.z = -b.roll
    m.scale.setScalar(Math.max(0.001, b.appear))
  })
  return (
    <mesh ref={ref}>
      <sphereGeometry args={[BALL.r, 32, 16]} />
      <meshStandardMaterial color="#ff6a1a" roughness={0.35} metalness={0.1} />
    </mesh>
  )
}

/** toggles = 各トグルの入切、reached = 入ったゴールの集合 */
export function World({ game, toggles, reached }) {
  return (
    <>
      <ambientLight intensity={0.9} />
      <directionalLight position={[-6, 10, 8]} intensity={1.6} />
      {ELEMENTS.map((el) => (
        <Slab
          key={el.id}
          el={el}
          game={game}
          on={el.toggle ? toggles[el.toggle] : false}
          reached={el.goal ? reached.includes(el.goal) : false}
        />
      ))}
      {RAILS.map((r) => <Rail key={r.id} rail={r} />)}
      <Ball game={game} />
    </>
  )
}
