import * as THREE from 'three'

/**
 * 覗く視点。
 *
 * 0. 押していないとき（t = 0）は正面からの平行投影で、2D のページと 1 マスも
 *    ずれない。考え方は hold-to-dive の rig.js と同じ
 * 1. 押すと、平行投影から透視投影へ行列ごと補間する（t の 3 乗）
 * 2. 押したままドラッグすると、**押した点を中心に**視点が回る。上から覗けば
 *    縦の穴が、横から覗けば浮いた板が見える
 *
 * 回すときは「既定のカメラを、押した点を中心に回す」。押した点を注視点に
 * したカメラを新しく作ると、t = 0 で 2D とずれる。
 */

const BASE_FOV = 50
const ortho = new THREE.Matrix4()
const persp = new THREE.Matrix4()
const euler = new THREE.Euler(0, 0, 0, 'YXZ')
const quat = new THREE.Quaternion()
const offset = new THREE.Vector3()

export function createPeekCamera() {
  return new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 400)
}

/**
 * @param view.frameH  画面の縦が何マスぶんか
 * @param view.pivot   回転の中心（ワールド座標、z = 0 の面の上）
 */
export function updatePeekCamera(camera, view, fovTo) {
  const { frameH, aspect, t, yaw, pitch, pivot } = view
  const D = frameH / (2 * Math.tan(THREE.MathUtils.degToRad(BASE_FOV) / 2))

  euler.set(pitch, yaw, 0)
  quat.setFromEuler(euler)
  // 盤面の中心はワールドの原点。そこから D 手前が既定の位置
  offset.set(-pivot.x, -pivot.y, D).applyQuaternion(quat)
  camera.position.set(pivot.x, pivot.y, 0).add(offset)
  camera.quaternion.copy(quat)

  camera.fov = THREE.MathUtils.lerp(BASE_FOV, fovTo, t)
  camera.aspect = aspect
  camera.near = 0.1
  camera.far = 400
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()

  persp.copy(camera.projectionMatrix)
  const h = 2 * D * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
  const w = h * aspect
  ortho.makeOrthographic(-w / 2, w / 2, h / 2, -h / 2, camera.near, camera.far)

  const k = t * t * t
  const o = ortho.elements
  const p = persp.elements
  const m = camera.projectionMatrix.elements
  for (let i = 0; i < 16; i++) m[i] = o[i] + (p[i] - o[i]) * k
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
