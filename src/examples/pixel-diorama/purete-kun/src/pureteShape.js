// 体の形から読む値（読み込んだときに 1 回だけ計算して、同じ形なら使い回す）: bind の座標の頂点・面の向き・頂点ごとの厚み。
import { BufferAttribute, Matrix3, Vector3 } from 'three'
import { THICK_FULL } from './pureteJelly'
const cache = new WeakMap(), cacheSolid = new WeakMap()
/** マス目の 1 辺（モデルの長さ） */
const CELL = 0.11

/** 体の頂点（bind の座標）・面の向き・厚み（0〜1）。厚みは形の属性 _thickness にも入れる（ゼリーの材質が読む）。
 * 厚み = 頂点から面の向きの逆（体の中）へ進んで、反対側の面までの長さ。反対側の面は「中へ向かう細い円すいの中にあり、こちらと逆を向いた頂点」のうち一番近い物で近似する。
 * solid = true（3 面図の形。体の中に目のくぼみ・口の中の袋・離れた小さい面がある）: 中の面を無視して、体ぜんたいを 1 つのかたまりとして測る:
 *   反対側の面は「一番近い物」ではなく「一番遠い物」（中の袋を通り抜けて、体の向こう側まで）。外へ向かう線が体のほかの面に当たる頂点（= 体の中の面・わきの下）は厚み 1。
 *   反対側の面が届く範囲（THICK_FULL の 2 倍）に無い頂点（太い胴）も厚み 1。
 *   こうしないと、顔（目のくぼみのすぐ外）と口の下（袋のすぐ外）が「薄い所」になって、淡く抜ける
 * 部品 1 は頂点 8 千 × 8 千の総当たり（M3 Pro で約 125 ms）だった。部品 2 でマス目に分けて、線の近くだけ調べる形にした（約 20 ms。結果の差は平均 0.007） */
export function shapeOf(mesh, solid = false) {
  const geo = mesh.geometry
  const hit = (solid ? cacheSolid : cache).get(geo)
  if (hit)
    return hit
  const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), n = pos.count
  const points = new Float32Array(n * 3), normals = new Float32Array(n * 3), thick = new Float32Array(n)
  const v = new Vector3(), nm = new Matrix3().getNormalMatrix(mesh.bindMatrix)
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix).toArray(points, i * 3)
    v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize().toArray(normals, i * 3)
  }
  // 前もって測って glb に入れた厚みがあれば、それを使う（頂点 4 万で、iPhone の Safari では十数秒かかる計算を省く）。
  // _PK_THICK = solid なし、_PK_THICK_SOLID = solid（scripts/assets/purete-sheet/bake_thick.mjs。GLTFLoader が小文字にする）
  const baked = geo.getAttribute(solid ? '_pk_thick_solid' : '_pk_thick')
  // 属性は他の属性と交互に並んでいることがある（gltf-transform の書き方）ので、1 頂点ずつ読む
  if (baked && baked.count === n)
    for (let i = 0; i < n; i++)
      thick[i] = baked.getX(i);
  else
    measureThick(geo, points, normals, thick, solid)
  geo.setAttribute('_thickness', new BufferAttribute(thick, 1))
  const shape = { points, normals, thick }
  ;(solid ? cacheSolid : cache).set(geo, shape)
  return shape
}

/** 厚みを測って thick に入れる（shapeOf の説明のとおり）。points・normals = bind の座標の頂点と面の向き */
function measureThick(geo, points, normals, thick, solid) {
  const n = thick.length
  // 頂点をマス目に入れる（中へ進む線の近くのマスの頂点だけ調べる。総当たりの約 1/6 の時間）
  let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity
  for (let i = 0; i < n; i++) {
    const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2]
    mnx = Math.min(mnx, x), mny = Math.min(mny, y), mnz = Math.min(mnz, z)
    mxx = Math.max(mxx, x), mxy = Math.max(mxy, y), mxz = Math.max(mxz, z)
  }
  const gx = Math.floor((mxx - mnx) / CELL) + 1, gy = Math.floor((mxy - mny) / CELL) + 1, gz = Math.floor((mxz - mnz) / CELL) + 1
  const cell = new Int32Array(n), start = new Int32Array(gx * gy * gz + 1)
  for (let i = 0; i < n; i++) {
    cell[i] = Math.floor((points[i * 3] - mnx) / CELL) + gx * (Math.floor((points[i * 3 + 1] - mny) / CELL) + gy * Math.floor((points[i * 3 + 2] - mnz) / CELL))
    start[cell[i] + 1]++
  }
  for (let c = 0; c < gx * gy * gz; c++)
    start[c + 1] += start[c];
  const fill = start.slice(0, -1), items = new Int32Array(n)
  for (let i = 0; i < n; i++)
    items[fill[cell[i]]++] = i;
  const MAX = THICK_FULL * 2
  for (let i = 0; i < n; i++) {
    const px = points[i * 3], py = points[i * 3 + 1], pz = points[i * 3 + 2]
    const nx = -normals[i * 3], ny = -normals[i * 3 + 1], nz = -normals[i * 3 + 2]
    let best = MAX * MAX, far = 0, inner = false
    // 中へ半マスずつ進み、その点を囲む 8 マスの頂点を調べる。見つけた長さを 1 マス過ぎたら止める（solid は最後まで進んで、一番遠い物を取る）
    for (let s = CELL * 0.5; s < MAX && (solid || s - CELL <= Math.sqrt(best)); s += CELL * 0.5) {
      const ix = Math.floor((px + nx * s - mnx) / CELL - 0.5), iy = Math.floor((py + ny * s - mny) / CELL - 0.5), iz = Math.floor((pz + nz * s - mnz) / CELL - 0.5)
      for (let a = 0; a < 8; a++) {
        const cx = ix + (a & 1), cy = iy + ((a >> 1) & 1), cz = iz + (a >> 2)
        if (cx < 0 || cy < 0 || cz < 0 || cx >= gx || cy >= gy || cz >= gz)
          continue
        const c = cx + gx * (cy + gy * cz)
        for (let k = start[c]; k < start[c + 1]; k++) {
          const j = items[k]
          const dx = points[j * 3] - px, dy = points[j * 3 + 1] - py, dz = points[j * 3 + 2] - pz
          const d2 = dx * dx + dy * dy + dz * dz
          if ((!solid && d2 >= best) || d2 < 1e-6 || d2 > MAX * MAX)
            continue
          const along = dx * nx + dy * ny + dz * nz
          // 円すい（半分の角 約 25°）の中で、面がこちらと逆を向いている
          if (along <= 0 || along * along < 0.82 * d2)
            continue
          if (normals[j * 3] * nx + normals[j * 3 + 1] * ny + normals[j * 3 + 2] * nz < 0.2)
            continue
          if (solid)
            far = Math.max(far, d2)
          else
            best = d2
        }
      }
    }
    // solid: 外へ向かう線（細い円すい）の先に、こちらを向いた体の面があれば、体の中の面
    for (let s = CELL * 0.5; solid && !inner && s < THICK_FULL; s += CELL * 0.5) {
      const ix = Math.floor((px - nx * s - mnx) / CELL - 0.5), iy = Math.floor((py - ny * s - mny) / CELL - 0.5), iz = Math.floor((pz - nz * s - mnz) / CELL - 0.5)
      for (let a = 0; a < 8 && !inner; a++) {
        const cx = ix + (a & 1), cy = iy + ((a >> 1) & 1), cz = iz + (a >> 2)
        if (cx < 0 || cy < 0 || cz < 0 || cx >= gx || cy >= gy || cz >= gz)
          continue
        const c = cx + gx * (cy + gy * cz)
        for (let k = start[c]; k < start[c + 1]; k++) {
          const j = items[k]
          const dx = points[j * 3] - px, dy = points[j * 3 + 1] - py, dz = points[j * 3 + 2] - pz
          const d2 = dx * dx + dy * dy + dz * dz, along = -(dx * nx + dy * ny + dz * nz)
          if (d2 < 4e-4 || d2 > THICK_FULL * THICK_FULL || along <= 0 || along * along < 0.82 * d2)
            continue
          if (normals[j * 3] * nx + normals[j * 3 + 1] * ny + normals[j * 3 + 2] * nz < 0.2)
            continue
          inner = true
          break
        }
      }
    }
    thick[i] = solid ? (inner || far === 0 ? 1 : Math.min(1, Math.sqrt(far) / THICK_FULL)) : Math.min(1, Math.sqrt(best) / THICK_FULL)
  }
  // 厚みをなだらかにする（腕・脚の付け根で急に変わらないように）: 辺でつながった頂点との平均を 8 回
  const index = geo.getIndex()
  if (index) {
    const sum = new Float32Array(n), cnt = new Float32Array(n)
    for (let it = 0; it < 8; it++) {
      sum.fill(0)
      cnt.fill(0)
      for (let f = 0; f < index.count; f += 3) {
        const a = index.getX(f), b = index.getX(f + 1), c = index.getX(f + 2)
        sum[a] += thick[b] + thick[c]
        sum[b] += thick[a] + thick[c]
        sum[c] += thick[a] + thick[b]
        cnt[a] += 2
        cnt[b] += 2
        cnt[c] += 2
      }
      for (let i = 0; i < n; i++)
        if (cnt[i])
          thick[i] = 0.5 * thick[i] + 0.5 * (sum[i] / cnt[i])
    }
  }
}
