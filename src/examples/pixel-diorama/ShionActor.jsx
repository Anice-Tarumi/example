// シオンを動かす枠: 毎フレーム MOVE（shionMove.ts）を進めて体の位置と向きを置く。キーの受け付け、タップした所への光線、カメラが追う点
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { MathUtils, Raycaster, Vector2, Vector3 } from 'three'
import { Shion } from './Shion'
import { useGround } from './ground'
import { poseShion, prepShion } from './shionRig'
import { MOVE, TAP, goTo, interact, stepMove } from './shionMove'
import { SOUND } from './sound'
import { CAST, LIVE, Q } from './stage'

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

export function ShionActor({ view }) {
  const ground = useGround()
  const root = useRef(null)
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const canvas = useThree((s) => s.gl.domElement)
  const rc = useMemo(() => new Raycaster(), [])

  // 自動の確かめ（&test=1）: 状態を外から読む
  useEffect(() => {
    if (!Q.has('test'))
      return
    Object.assign(window, { __pxdMove: MOVE, __pxdGo: (x, y, z) => goTo(new Vector3(x, y, z), ground) })
  }, [ground])

  useEffect(() => {
    const down = (e) => {
      // パラメータ欄（leva）などに打っているときは動かさない
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]'))
        return
      if (MOVE_KEYS.has(e.code)) {
        MOVE.keys.add(e.code)
        e.preventDefault()
      }
      else if (!e.repeat && (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space')) {
        SOUND.start()
        interact()
        e.preventDefault()
      }
    }
    const up = (e) => MOVE.keys.delete(e.code)
    const blur = () => MOVE.keys.clear()
    addEventListener('keydown', down)
    addEventListener('keyup', up)
    addEventListener('blur', blur)
    return () => {
      removeEventListener('keydown', down)
      removeEventListener('keyup', up)
      removeEventListener('blur', blur)
    }
  }, [])

  useFrame((_, dt) => {
    const d = Math.min(dt, 1 / 20)
    // タップ: 画面の点から模型へ光線を当てる（面だけ。光る粒や花は除く）
    if (TAP.req) {
      const r = canvas.getBoundingClientRect()
      rc.setFromCamera(new Vector2(((TAP.req.x - r.left) / r.width) * 2 - 1, -((TAP.req.y - r.top) / r.height) * 2 + 1), camera)
      rc.layers.enableAll()
      TAP.req = null
      const hit = rc.intersectObjects(scene.children, true).find((h) => isSolid(h.object) && !isInside(h.object, root.current))
      if (hit)
        goTo(hit.point, ground)
    }
    stepMove(d, ground, view.yaw, () => SOUND.pick(), () => SOUND.step())
    const g = root.current
    if (g) {
      g.position.copy(MOVE.pos)
      g.rotation.set(0, MOVE.yaw, 0)
    }
    // カメラ: 立っている間はシオンを追う（足もとより少し上）
    LIVE.follow.copy(MOVE.pos).setY(MOVE.pos.y + 0.12)
    LIVE.followK = MathUtils.damp(LIVE.followK, MOVE.mode === 'sit' ? 0 : 1, 2.5, d)
  })

  return (<group ref={root}>
    <Shion height={CAST.shion.height} onLoad={prepShion} onFrame={poseShion}/>
  </group>)
}

const isSolid = (o) => o.isMesh === true && !o.isInstancedMesh
function isInside(o, root) {
  for (; o; o = o.parent)
    if (o === root)
      return true
  return false
}
