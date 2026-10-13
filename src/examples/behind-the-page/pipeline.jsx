import { useFrame, useThree } from '@react-three/fiber'
import { useFBO } from '@react-three/drei'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { stepSpread } from '../hold-to-dive/spread'
import { compositeVertexShader, compositeFragmentShader } from '../hold-to-dive/glsl/composite'
import { BALL } from './level'
import { stepBall, buildWorld } from './sim'
import { updatePeekCamera } from './camera'

const PAGE = new THREE.Color('#ffffff')
const VOID = new THREE.Color('#10131a')
/** 球の 1 歩（秒）。描画の間隔に関係なく同じ刻みで進め、毎回同じ道にする */
const STEP = 1 / 120
/** トグルの切り替えにかける秒数。2D の幅の transition と揃える */
const TOGGLE_TIME = 0.35
const MAX_YAW = 1.2
const MAX_PITCH = 1.25
/**
 * 毎フレームの先頭（priority -1）。窓・球・視点を進める。
 * 球の 2D の姿（DOM）もここで動かす。
 */
export function Rig({ game, params, onGoal }) {
  const size = useThree((s) => s.size)
  const acc = useRef(0)

  useFrame((state, delta) => {
    const s = game.spread
    const f = game.frame
    const dt = Math.min(delta, 1 / 20)
    stepSpread(s, performance.now(), params)
    const t = s.progress

    // 覗いている間は時間を遅くする。速いと、何が起きたか 3D で追えない
    const simDt = dt * THREE.MathUtils.lerp(1, params.slowmo, t)

    // 仕掛けを目標の入切へ進める。当たり判定も描画もこの値から形を取る
    for (const key of Object.keys(game.progress)) {
      const goal = game.toggles[key] ? 1 : 0
      const p = game.progress[key]
      game.progress[key] = p < goal ? Math.min(goal, p + simDt / TOGGLE_TIME) : Math.max(goal, p - simDt / TOGGLE_TIME)
    }
    const world = buildWorld(game.progress)

    acc.current += simDt
    while (acc.current >= STEP) {
      const before = game.ball.state
      stepBall(game.ball, STEP, params.speed, world)
      if (before !== 'goal' && game.ball.state === 'goal') onGoal(game.ball.goal)
      acc.current -= STEP
    }

    const view = game.view
    f.active = t > 0 || s.reveal > 0
    f.t = t
    f.reveal = s.reveal
    f.entering = s.target === 1
    f.originX = s.originX
    f.originY = s.originY
    f.time = state.clock.elapsedTime
    f.bg.copy(PAGE).lerp(VOID, THREE.MathUtils.smoothstep(t, 0, 0.5))

    // 視点。押したときのカーソル位置からのずれで回す
    const o = game.orbit
    const look = game.look
    const yawT = THREE.MathUtils.clamp(-(look.x - o.x0) * params.orbit, -MAX_YAW, MAX_YAW) * t
    const pitchT = THREE.MathUtils.clamp(-(look.y - o.y0) * params.orbit, -MAX_PITCH, MAX_PITCH) * t
    const k = 1 - Math.exp(-dt * 10)
    o.yaw += (yawT - o.yaw) * k
    o.pitch += (pitchT - o.pitch) * k

    updatePeekCamera(game.camera, {
      frameH: size.height / view.s,
      aspect: size.width / size.height,
      t,
      yaw: o.yaw,
      pitch: o.pitch,
      pivot: o.pivot,
    }, params.fovTo)

    // 2D の球。盤面の座標をそのまま px に直す
    const el = game.ballEl.current
    if (el) {
      const b = game.ball
      el.style.transform = `translate3d(${(b.x - BALL.r) * view.s}px, ${(b.y - BALL.r) * view.s}px, 0) rotate(${b.roll}rad) scale(${b.appear})`
    }
  }, -1)

  return null
}

function farthestCorner(ox, oy, aspect) {
  const x = ox * aspect
  return Math.max(
    Math.hypot(x, oy), Math.hypot(x - aspect, oy),
    Math.hypot(x, oy - 1), Math.hypot(x - aspect, oy - 1),
  )
}

/**
 * 描画（priority 1）。3D を FBO に描き、押した点からの丸い窓でくり抜いて
 * DOM の上へ出す。中身は hold-to-dive の合成と同じ。
 */
export function Composite({ game, params }) {
  const size = useThree((s) => s.size)
  const target = useFBO({ samples: 4, type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace })

  const quad = useMemo(() => new FullScreenQuad(new THREE.ShaderMaterial({
    vertexShader: compositeVertexShader,
    fragmentShader: compositeFragmentShader,
    uniforms: {
      tScene: { value: null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uSpread: { value: 0 },
      uReveal: { value: 0 },
      uEntering: { value: 1 },
      uTime: { value: 0 },
      uOrigin: { value: new THREE.Vector2(0.5, 0.5) },
      uFar: { value: 1 },
      uSoftness: { value: 0.08 },
      uWobble: { value: 0.1 },
      uElectric: { value: 0.5 },
      uBand: { value: 0.18 },
      uEdgeColor: { value: new THREE.Color('#99ccff') },
      uSweepColor: { value: new THREE.Color('#80b3ff') },
      // 謎解きで物の形を読むので、歪みと色ずれは使わない
      uChroma: { value: 0 },
      uBlur: { value: 0 },
      uWarp: { value: 0 },
      uVignette: { value: 0.35 },
    },
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  })), [])
  useEffect(() => () => { quad.material.dispose(); quad.dispose() }, [quad])

  const idle = useRef(false)

  useFrame(({ gl, scene }) => {
    const f = game.frame
    if (!f.active || f.reveal <= 0) {
      if (!idle.current) {
        gl.setRenderTarget(null)
        gl.setClearColor(0x000000, 0)
        gl.clear()
        idle.current = true
      }
      return
    }
    idle.current = false

    scene.background = f.bg
    gl.setRenderTarget(target)
    gl.render(scene, game.camera)
    gl.setRenderTarget(null)

    const u = quad.material.uniforms
    const ox = f.originX / size.width
    const oy = 1 - f.originY / size.height
    u.tScene.value = target.texture
    u.uResolution.value.set(target.width, target.height)
    u.uSpread.value = f.t
    u.uReveal.value = f.reveal
    u.uEntering.value = f.entering ? 1 : 0
    u.uTime.value = f.time
    u.uOrigin.value.set(ox, oy)
    u.uFar.value = farthestCorner(ox, oy, size.width / size.height)
    u.uElectric.value = params.electric
    u.uWobble.value = params.wobble
    quad.render(gl)
  }, 1)

  return null
}
