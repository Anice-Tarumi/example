// ピクセルの描き方とカメラ: 画面の画素とアートの 1 画素の比、平行投影のカメラ、pixelPipeline で描く
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { MathUtils, OrthographicCamera, Raycaster, Vector2, Vector3 } from 'three'
import { PALETTE } from './palette'
import { PixelPipeline } from './pixelPipeline'
import { LIVE, PORTRAIT, Q, VIEW, num } from './stage'

/** 画面の画素とアートの 1 画素の比（農場と同じ: 短い辺に px 個、整数倍で拡大）。box = 描く枠の大きさ（CSS の画素） */
export function usePixelGrid(px, box) {
  return useMemo(() => {
    const dpr = Math.min(3, devicePixelRatio || 1)
    const sd = px > 0 ? Math.max(1, Math.round((Math.min(box.w, box.h) * dpr) / px)) : 1
    const s = sd / dpr
    return { s, W: Math.max(1, Math.ceil(box.w / s - 1e-4)), H: Math.max(1, Math.ceil(box.h / s - 1e-4)) }
  }, [px, box.w, box.h])
}

/** カメラ（平行投影）とピクセルの描き方。描くのはここだけ（useFrame の順番 1 で R3F の自動の描画を止める） */
export function Pixel({ W, H, view, look }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const set = useThree((s) => s.set)
  const camera = useMemo(() => Object.assign(new OrthographicCamera(-1, 1, 1, -1, 0.1, 20), { manual: true }), [])
  const target = useMemo(() => new Vector3(), [])
  const pipe = useMemo(() => {
    const p = new PixelPipeline(gl, PALETTE)
    p.final.uniforms.uExposure.value = num('exp', 1.7)
    p.final.uniforms.uGlowAmt.value = num('glow', 0)
    p.final.uniforms.uGlowCol.value.setRGB(0.16, 0.06, 0.07)
    p.final.uniforms.uGlowAt.value.set(0.5, 0.7)
    p.outline.uniforms.uSil.value = num('sil', 0.012)
    return p
  }, [gl])
  useEffect(() => set({ camera }), [camera, set])
  // ?debug=1: 画面の点（clientX, clientY）から模型の表面の位置を拾う（置き場所を決めるとき、開発者ツールから window.__pxdPick(x, y)）
  const canvas = useThree((s) => s.gl.domElement)
  useEffect(() => {
    if (!Q.has('debug'))
      return
    const rc = new Raycaster()
    window.__pxdPick = (x, y) => {
      const r = canvas.getBoundingClientRect()
      rc.setFromCamera(new Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera)
      rc.layers.enableAll()
      const hit = rc.intersectObjects(scene.children, true).find((h) => h.object.isMesh && !h.object.isInstancedMesh)
      return hit ? { p: hit.point.toArray().map((v) => +v.toFixed(3)), name: hit.object.name } : null
    }
  }, [camera, canvas, scene])
  useEffect(() => pipe.setSize(W, H), [pipe, W, H])
  useEffect(() => {
    const f = pipe.final.uniforms, o = pipe.outline.uniforms
    f.uRaw.value = look.palette ? 0 : 1
    f.uDither.value = look.dither ? 1 : 0
    f.uBloom.value = look.bloom
    o.uSilOn.value = look.sil ? 1 : 0
    o.uCreaseOn.value = look.crease ? 1 : 0
  }, [pipe, look])
  useFrame(() => {
    const portrait = H > W * 1.15
    const upp = (portrait ? PORTRAIT.w / W : Math.max(VIEW.w / W, VIEW.h / H)) / view.zoom
    // シオンが歩いている間は追う。横の画面で引いているとき（zoom 1）は全体を見せたままにする
    const follow = LIVE.followK * (portrait ? 1 : MathUtils.clamp((view.zoom - 1) / 1.2, 0, 1))
    target.copy(portrait ? PORTRAIT.target : VIEW.target).lerp(LIVE.follow, follow)
    camera.left = (-W / 2) * upp
    camera.right = (W / 2) * upp
    camera.top = (H / 2) * upp
    camera.bottom = (-H / 2) * upp
    camera.updateProjectionMatrix()
    const a = MathUtils.degToRad(view.yaw), e = MathUtils.degToRad(view.elev)
    camera.position.copy(target).add(new Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)).multiplyScalar(5))
    camera.lookAt(target)
    camera.updateMatrixWorld()
    pipe.render(scene, camera)
  }, 1)
  return null
}
