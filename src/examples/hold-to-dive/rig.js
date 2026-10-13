import * as THREE from 'three'

/**
 * カメラ。**平行投影から透視投影へ、行列そのものを補間する。**
 *
 * 平行投影の枠を「今のカメラ距離・画角で、ページ面がちょうど見える大きさ」に
 * 取ると、ページ面（z = 0）にある物はどの補間率でも同じ位置に写る。奥行きの
 * ある物だけが、補間率に応じて少しずつ遠近を帯びる。だから潜り始めの 1 フレーム
 * 目は DOM と 1px も変わらない。
 *
 * 補間率は spread の 3 乗。1 乗だと、押した直後から手前の物が膨らみ始めて
 * 「板が浮いた」のが先に見えてしまう。
 */

const BASE_FOV = 50

const ortho = new THREE.Matrix4()
const persp = new THREE.Matrix4()

export function createDiveCamera() {
  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 10, 12000)
  camera.rotation.order = 'YXZ'
  return camera
}

/** ページ面までの距離。この距離・基準画角で、ページ面の 1 単位が 1px になる */
export function baseDistance(height) {
  return height / (2 * Math.tan(THREE.MathUtils.degToRad(BASE_FOV) / 2))
}

export function updateDiveCamera(camera, { W, H, t, yaw, pitch }, params) {
  const D = baseDistance(H)
  // 潜るほど前へ出る。画角を広げるだけだと、ページが遠のくだけで入っていく感じがしない
  const dist = D * (1 - params.dolly * t * t)
  camera.position.set(0, 0, dist)
  camera.rotation.set(pitch, yaw, 0)
  camera.fov = THREE.MathUtils.lerp(BASE_FOV, params.fov, t)
  camera.aspect = W / H
  camera.near = 10
  camera.far = 12000
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()

  persp.copy(camera.projectionMatrix)
  const h = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
  const w = h * camera.aspect
  ortho.makeOrthographic(-w / 2, w / 2, h / 2, -h / 2, camera.near, camera.far)

  const k = t * t * t
  const o = ortho.elements
  const p = persp.elements
  const m = camera.projectionMatrix.elements
  for (let i = 0; i < 16; i++) m[i] = o[i] + (p[i] - o[i]) * k
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  return dist
}

const smooth01 = (v) => v * v * (3 - 2 * v)

/**
 * 1 要素の今の置き場所。押した点から近い物ほど先に浮く。
 * 窓が押した点から開くので、浮き上がりも同じ所から広がった方がつながって見える。
 */
export function placeItem(frame, it, stagger, depthScale, out) {
  const cx = it.x + it.w / 2
  const cy = it.y - frame.scroll + it.h / 2
  const d = Math.hypot(cx - frame.originX, cy - frame.originY) / frame.diag
  const delay = Math.min(0.9, d * stagger)
  const lt = smooth01(Math.min(1, Math.max(0, (frame.t - delay) / (1 - delay))))
  out.x = cx - frame.W / 2
  out.y = frame.H / 2 - cy
  out.z = it.depth * depthScale * lt
  out.t = lt
  // 画面外も少し残す。潜ると画角が広がり、見回せば上下の物も入ってくる
  out.visible = cy + it.h > -frame.H * 1.2 && cy - it.h < frame.H * 2.2
  return out
}
