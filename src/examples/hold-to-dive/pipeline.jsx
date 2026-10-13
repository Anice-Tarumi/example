import { useFrame, useThree } from '@react-three/fiber'
import { useFBO } from '@react-three/drei'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { stepSpread } from './spread'
import { updateDiveCamera } from './rig'
import { compositeVertexShader, compositeFragmentShader } from './glsl/composite'

const PAGE = new THREE.Color('#ffffff')
const VOID = new THREE.Color('#040507')

/**
 * 毎フレームの先頭（priority -1）。潜り具合を進め、カメラと共有の値を決める。
 * 板や格子の useFrame（priority 0）はここで決めた `dive.frame` を読むだけにする。
 */
export function Rig({ dive, params }) {
  const size = useThree((s) => s.size)

  useFrame((state, delta) => {
    const s = dive.spread
    const f = dive.frame
    const dt = Math.min(delta, 1 / 20)

    if (params.scrub) {
      s.progress = params.at
      // 窓は入りと同じく先に開き切らせる
      s.reveal = Math.min(1, params.at / Math.max(0.15, 1 - params.leadIn / params.durationIn))
    } else {
      stepSpread(s, performance.now(), params)
    }

    const t = s.progress
    f.active = t > 0 || s.reveal > 0
    f.t = t
    f.reveal = s.reveal
    f.entering = params.scrub || s.target === 1
    f.W = size.width
    f.H = size.height
    f.diag = Math.hypot(size.width, size.height)
    f.time = state.clock.elapsedTime
    if (params.origin === 'center') {
      f.originX = size.width / 2
      f.originY = size.height / 2
    } else {
      f.originX = s.originX
      f.originY = s.originY
    }
    // 潜っていない間はスクロール位置も読まない。読むだけでもレイアウトが要ることがある
    if (f.active && dive.scroller.current) f.scroll = dive.scroller.current.scrollTop

    // 視線。カーソルを均してから、潜り具合ぶんだけ向ける
    const look = dive.look
    const k = 1 - Math.exp(-dt * 9)
    look.sx += (look.x - look.sx) * k
    look.sy += (look.y - look.sy) * k
    const turn = 1 - Math.exp(-dt * 10)
    look.yaw += (-look.sx * 0.5 * params.look * t - look.yaw) * turn
    look.pitch += (-look.sy * 0.32 * params.look * t - look.pitch) * turn

    f.dist = updateDiveCamera(dive.camera, { W: f.W, H: f.H, t, yaw: look.yaw, pitch: look.pitch }, params)

    /*
     * 霧はページ面より奥にだけ掛ける。浅いうちは掛けない（ページ面の物まで
     * 霞むと、窓の縁で DOM と色がずれる）。
     */
    f.fogNear = f.dist + THREE.MathUtils.lerp(9000, 150, t)
    f.fogFar = f.fogNear + THREE.MathUtils.lerp(9000, 2600, t)
    f.bg.copy(PAGE).lerp(VOID, THREE.MathUtils.smoothstep(t, 0, 0.45))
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
 * 描画（priority 1）。R3F の自動描画を止め、FBO → 合成の順に自前で描く。
 *
 * 潜っていない間は**何も描かない。** 透明で 1 回だけ消して、あとは触らない。
 * DOM が正で、キャンバスは窓が開いている間だけの物。
 */
export function Composite({ dive, params }) {
  const size = useThree((s) => s.size)
  /*
   * FBO は 8bit の sRGB にする。8bit のまま線形で持つと暗部が粗く、霧の
   * 階調に縞が出る。sRGB にしておけば書き込みと読み出しで GPU が変換する。
   */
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
      uSoftness: { value: 0.15 },
      uWobble: { value: 0.2 },
      uElectric: { value: 1 },
      uBand: { value: 0.18 },
      uEdgeColor: { value: new THREE.Color() },
      uSweepColor: { value: new THREE.Color() },
      uChroma: { value: 0 },
      uBlur: { value: 0 },
      uWarp: { value: 0 },
      uVignette: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  })), [])
  useEffect(() => () => { quad.material.dispose(); quad.dispose() }, [quad])

  const idle = useRef(false)

  useFrame(({ gl, scene }) => {
    const f = dive.frame
    // 窓が閉じたら描かない。戻りの終わりの浮上は DOM の下で済ませる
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
    gl.render(scene, dive.camera)
    gl.setRenderTarget(null)

    const u = quad.material.uniforms
    const aspect = size.width / size.height
    const ox = f.originX / size.width
    const oy = 1 - f.originY / size.height
    u.tScene.value = target.texture
    u.uResolution.value.set(target.width, target.height)
    u.uSpread.value = f.t
    u.uReveal.value = f.reveal
    u.uEntering.value = f.entering ? 1 : 0
    u.uTime.value = f.time
    u.uOrigin.value.set(ox, oy)
    u.uFar.value = farthestCorner(ox, oy, aspect)
    u.uSoftness.value = params.softness
    u.uWobble.value = params.wobble
    u.uElectric.value = params.electric
    u.uBand.value = params.band
    u.uEdgeColor.value.set(params.edgeColor)
    u.uSweepColor.value.set(params.sweepColor)
    u.uChroma.value = params.chroma
    u.uBlur.value = params.blur
    u.uWarp.value = params.warp
    u.uVignette.value = params.vignette
    quad.render(gl)
  }, 1)

  return null
}
