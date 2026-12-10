// 試す画面の撮影台: 映り込み用の光の箱の部屋（環境の絵）と、体ごしに透けて見えるための背景・床。
// どれも three.js だけで作る（写真・追加のライブラリなし）。環境の絵は three.js 付属の RoomEnvironment と同じ作り方（発光する板を置いた場面を PMREM で焼く）で、
// 板を大きい長方形にして、ゼリーのつやに「撮影の光の箱」の形がくっきり映るようにした。
import { BackSide, BoxGeometry, CircleGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector4 } from 'three'

/** 背景の球の半径 */
export const BACK_R = 30
/** 遠くの色（霧・床の遠く・背景の地平） */
export const FAR_COLOR = '#E6E4EC'
/** 光の箱: 位置・大きさ（幅・高さ・奥行き）・明るさ・色 */
const BOXES = [
  // 上の箱（やや手前）
  { at: [0.3, 5.2, 1.4], size: [2.8, 0.1, 1.7], power: 42, color: '#FFFFFF' },
  // 左・右の縦長の細い箱。真横より少し奥に置く → 体の左右の輪郭の近くにだけ、細長い筋で映る（正面・顔の中には映らない）
  { at: [-4.6, 2.4, -2.6], size: [0.1, 4.0, 0.45], power: 60, color: '#FFF9F2' },
  { at: [4.6, 2.2, -2.4], size: [0.1, 3.6, 0.3], power: 46, color: '#F2F6FF' },
  // 奥の箱（輪郭のつや）
  { at: [1.8, 2.6, -5.0], size: [1.8, 1.8, 0.1], power: 22, color: '#FFF4EC' },
]

/** 環境の絵（映り込みと、まわりの光） */
export function studioEnvironment(gl) {
  const scene = new Scene()
  const room = new Mesh(new SphereGeometry(12, 32, 16), new MeshBasicMaterial({ color: new Color('#C9CCD6').multiplyScalar(0.4), side: BackSide }))
  scene.add(room)
  // 床の照り返し（下からの明るさ）
  const floor = new Mesh(new CircleGeometry(9, 32), new MeshBasicMaterial({ color: new Color('#EDE8F1').multiplyScalar(0.8) }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -0.6
  scene.add(floor)
  for (const b of BOXES) {
    const m = new Mesh(new BoxGeometry(...b.size), new MeshBasicMaterial({ color: new Color(b.color).multiplyScalar(b.power) }))
    m.position.set(...b.at)
    scene.add(m)
  }
  const pmrem = new PMREMGenerator(gl)
  const env = pmrem.fromScene(scene, 0, 0.1, 40, { size: 512 }).texture
  pmrem.dispose()
  scene.traverse((o) => {
    const m = o
    if (m.isMesh)
      (m.geometry.dispose(), m.material.dispose())
  })
  return env
}

/** ぼけた色の丸: カメラより遠い輪の上に、低い列と高い列でぐるりと置く（どの向きから撮っても、体の真後ろから少しずれた所に 1〜2 個あり、体ごしに透ける）。
 * 中心からの距離・1 列の個数・列ごとの（初めの角・高さ・広がり）・色 */
const BLOB = { far: 9.5, perRow: 18, rows: [{ deg: 4, y: 0.85, r: 0.95 }, { deg: 13, y: 2.25, r: 0.85 }], colors: ['#FF9DB8', '#7FD0F2', '#FFDC7A', '#8EE0BC', '#FFB184', '#9DAEFF', '#F6A8E6'] }
const BLOBS = BLOB.rows.flatMap((row, k) => Array.from({ length: BLOB.perRow }, (_, i) => ({ deg: row.deg + (i * 360) / BLOB.perRow, y: row.y + 0.25 * Math.sin(i * 2.3 + k), far: BLOB.far + 1.0 * Math.sin(i * 1.7 + k), r: row.r * (1 + 0.15 * Math.sin(i * 3.1)), color: BLOB.colors[(i * 3 + k * 2) % BLOB.colors.length] })))

/** 背景: なだらかな色の変化に、ぼけた色の丸。不透明な球の内側に式で描く（透過の下絵に入るように。半透明の板にすると入らない）。
 * 丸は場面の中の位置を持つ（視線がその点のどれだけ近くを通るかで濃さを決める）ので、カメラが回ると、体との重なりが変わる */
export function studioBackdrop() {
  const at = BLOBS.map((b) => {
    const a = (b.deg * Math.PI) / 180
    return new Vector4(Math.sin(a) * b.far, b.y, Math.cos(a) * b.far, b.r)
  })
  const m = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { uAt: { value: at }, uCol: { value: BLOBS.map((b) => new Color(b.color)) }, uLow: { value: new Color(FAR_COLOR) } },
    vertexShader: /* glsl */ `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
    varying vec3 vW; uniform vec4 uAt[${BLOBS.length}]; uniform vec3 uCol[${BLOBS.length}]; uniform vec3 uLow;
    void main() {
    vec3 d = normalize(vW), v = normalize(vW - cameraPosition);
    // 地平から下は霧の色、上へ行くほど青みの灰
    vec3 c = mix(uLow, vec3(0.93, 0.92, 0.95), smoothstep(0.0, 0.12, d.y));
    c = mix(c, vec3(0.72, 0.76, 0.86), smoothstep(0.1, 0.8, d.y));
    for (int i = 0; i < ${BLOBS.length}; i++) {
      vec3 q = uAt[i].xyz - cameraPosition;
      float along = dot(q, v);
      vec3 off = q - along * v;
      c = mix(c, uCol[i], 0.8 * step(0.0, along) * exp(-dot(off, off) / (uAt[i].w * uAt[i].w)));
    }
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
    }`,
  })
  const mesh = new Mesh(new SphereGeometry(BACK_R, 48, 24), m)
  mesh.renderOrder = -10
  mesh.frustumCulled = false
  return mesh
}

/** 床: 淡い色。足もとは明るく、遠くは背景の地平の色へ溶ける（頂点の色。透けない = 透過の下絵に入る） */
export function studioFloor() {
  const g = new CircleGeometry(28, 64, 0, Math.PI * 2)
  // 中心からの距離で色を付けるため、輪を重ねた形にする
  const rings = [0, 1.2, 2.4, 4, 7, 12, 28], seg = 64
  const pos = [], col = [], idx = []
  const near = new Color('#E9E3EE'), far = new Color(FAR_COLOR)
  rings.forEach((r, i) => {
    const c = near.clone().lerp(far, Math.min(1, r / 7))
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r)
      col.push(c.r, c.g, c.b)
      if (i > 0 && s < seg) {
        const p = (i - 1) * (seg + 1) + s, q = i * (seg + 1) + s
        idx.push(p, p + 1, q, q, p + 1, q + 1)
      }
    }
  })
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new Float32BufferAttribute(col, 3))
  g.deleteAttribute('uv')
  g.setIndex(idx)
  g.computeVertexNormals()
  const mesh = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.12 }))
  mesh.receiveShadow = true
  return mesh
}
