// 口: 形の値（いくつかの数）から、口の線（黒い管）と開いた口の中（暗い面）をその場で作る。表情は値を変えるだけで、間はなめらかにつながる。
// 線は「人」の形: 鼻から下りる縦の線（stem）と、その下から左右へ下がる 2 本（腕）。腕の先を上げると ω（にっこり）、腕の下に面を足すと開いた口。
// 形は顔の正面から見た 2 次元で決め、体の前の面（高さの格子）に貼る。座標はモデルの座標（足もとが原点・正面 +z）
import { BufferAttribute, BufferGeometry, Matrix3, Vector3 } from 'three'

/** 口の値【初期値】: 線の太さ（半径）、面からの浮き（線・口の中）、表情ごとの形、もぐもぐの速さ（回/秒）と開きの幅、表情が変わる速さ（1/秒） */
export const MOUTH = {
  radius: 0.0055,
  lift: 0.002,
  liftIn: 0.0012,
  /** 口の中の色 */
  inside: '#3A1B3C',
  shapes: {
    neutral: { stem: 1, wide: 1, drop: 1, curl: 0, open: 0 },
    smile: { stem: 0.9, wide: 1.3, drop: 0.85, curl: 1, open: 0 },
    open: { stem: 0.75, wide: 1.2, drop: 0.55, curl: 0.15, open: 0.9 },
    munch: { stem: 0.9, wide: 0.8, drop: 0.7, curl: 0, open: 0.12 },
  },
  munch: { rate: 3.2, open: 0.28 },
  ease: 12,
}

/** 線の分け方: 縦の線・片方の腕・開いた口の下の縁の点の数、管の周りの点の数 */
const N = { stem: 6, arm: 14, low: 24, ring: 6 }

/** 体の前の面の高さの格子（モデルの座標）。各マスでいちばん前の頂点。空のマスはまわりで埋める */
function frontGrid(points, cx, cy) {
  const C = 0.008, X0 = cx - 0.18, Y0 = cy - 0.2, NX = 46, NY = 40
  const h = new Float32Array(NX * NY).fill(-Infinity)
  for (let i = 0; i < points.length; i += 3) {
    const gx = Math.round((points[i] - X0) / C), gy = Math.round((points[i + 1] - Y0) / C), z = points[i + 2]
    if (gx < 0 || gy < 0 || gx >= NX || gy >= NY || z < 0.1)
      continue
    const k = gy * NX + gx
    if (z > h[k])
      h[k] = z
  }
  // 空のマスを埋める（まわりの平均を何回か）
  for (let it = 0; it < 6; it++)
    for (let y = 0; y < NY; y++)
      for (let x = 0; x < NX; x++) {
        if (Number.isFinite(h[y * NX + x]))
          continue
        let s = 0, n = 0
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const v = h[Math.min(NY - 1, Math.max(0, y + dy)) * NX + Math.min(NX - 1, Math.max(0, x + dx))]
          if (Number.isFinite(v))
            (s += v), n++
        }
        if (n)
          h[y * NX + x] = s / n
      }
  // まわり 1 マス（±0.008）でいちばん前を取る: 体に彫られた口の溝（幅 1cm ほど）を埋めて、線が溝に沈まないようにする
  const g = h.slice()
  for (let y = 0; y < NY; y++)
    for (let x = 0; x < NX; x++) {
      let m = -Infinity
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          m = Math.max(m, g[Math.min(NY - 1, Math.max(0, y + dy)) * NX + Math.min(NX - 1, Math.max(0, x + dx))]);
      h[y * NX + x] = m
    }
  const at = (x, y) => {
    const fx = Math.min(NX - 1.001, Math.max(0, (x - X0) / C)), fy = Math.min(NY - 1.001, Math.max(0, (y - Y0) / C))
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, k = iy * NX + ix
    const v = (q) => (Number.isFinite(q) ? q : 0.3)
    return v(h[k]) * (1 - tx) * (1 - ty) + v(h[k + 1]) * tx * (1 - ty) + v(h[k + NX]) * (1 - tx) * ty + v(h[k + NX + 1]) * tx * ty
  }
  return at
}

/** 3 次のベジェ（2 次元） */
const bez = (t, a, b, c, d) => {
  const u = 1 - t
  return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k])
}

/**
 * 口を作る。points = 体の頂点（モデルの座標）、box = 元の口の形の範囲（モデルの座標。中心 x・上・下・左右の半分の幅）、
 * toLocal = モデルの座標 → 口の部品の形の座標（部品の網はその座標で骨に付いている）、bone = 口が付く骨の番号。
 * 返す: line（線の網）・inside（口の中の網）・set(pose)（形を変える）
 */
export function makeMouth(points, box, toLocal, bone) {
  const H = box.top - box.bottom, jy = box.top - 0.5 * H, s0 = 0.5 * H, d0 = 0.5 * H, a0 = box.half - 1.6 * MOUTH.radius
  const front = frontGrid(points, box.cx, jy)
  const nm = new Matrix3().getNormalMatrix(toLocal)
  // 線: 縦の線・右の腕・左の腕・下の縁（開いたときだけ太さが出る）の 4 本の管
  const strokes = [N.stem, N.arm, N.arm, N.low]
  const lineVerts = strokes.reduce((s, n) => s + n * N.ring, 0)
  const line = new BufferGeometry(), inside = new BufferGeometry()
  const lp = new Float32Array(lineVerts * 3), ln = new Float32Array(lineVerts * 3)
  const idx = []
  let base = 0
  for (const n of strokes) {
    for (let i = 0; i < n - 1; i++)
      for (let r = 0; r < N.ring; r++) {
        const a = base + i * N.ring + r, b = base + i * N.ring + ((r + 1) % N.ring), c = a + N.ring, d = b + N.ring
        idx.push(a, b, c, b, d, c)
      }
    base += n * N.ring
  }
  line.setIndex(idx)
  line.setAttribute('position', new BufferAttribute(lp, 3))
  line.setAttribute('normal', new BufferAttribute(ln, 3))
  // 口の中: 上の縁（腕）と下の縁の間の帯
  const inVerts = N.low * 2, ip = new Float32Array(inVerts * 3), inn = new Float32Array(inVerts * 3), iIdx = []
  for (let i = 0; i < N.low - 1; i++)
    iIdx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  inside.setIndex(iIdx)
  inside.setAttribute('position', new BufferAttribute(ip, 3))
  inside.setAttribute('normal', new BufferAttribute(inn, 3))
  for (const [g, n] of [[line, lineVerts], [inside, inVerts]]) {
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4)
    for (let i = 0; i < n; i++)
      (si[i * 4] = bone), (sw[i * 4] = 1);
    g.setAttribute('skinIndex', new BufferAttribute(si, 4))
    g.setAttribute('skinWeight', new BufferAttribute(sw, 4))
  }

  const Q = new Vector3(), Nn = new Vector3(), Pn = new Vector3(), Pp = new Vector3(), Tn = new Vector3(), B = new Vector3(), U = new Vector3(), v = new Vector3(), dir = new Vector3(), junk = new Vector3()
  /** 面の上の点（モデルの座標）と面の向き */
  const onFace = (x, y, lift, out, nOut) => {
    const e = 0.004, z = front(x, y)
    nOut.set(-(front(x + e, y) - front(x - e, y)) / (2 * e), -(front(x, y + e) - front(x, y - e)) / (2 * e), 1).normalize()
    return out.set(x, y, z).addScaledVector(nOut, lift)
  }
  /** 2 次元の点の並びを管にして lp・ln の at 番目から書く。rad = 半径（先は細く丸める） */
  const tube = (P, rad, at) => {
    for (let i = 0; i < P.length; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[Math.min(P.length - 1, i + 1)]
      onFace(P[i][0], P[i][1], MOUTH.lift, Q, Nn)
      onFace(p1[0], p1[1], MOUTH.lift, Pn, junk)
      onFace(p0[0], p0[1], MOUTH.lift, Pp, junk)
      Tn.subVectors(Pn, Pp)
      if (Tn.lengthSq() < 1e-12)
        Tn.set(1, 0, 0)
      Tn.normalize()
      B.crossVectors(Tn, Nn).normalize()
      U.crossVectors(B, Tn).normalize()
      // 先の 1 つ手前で少し細く、先でさらに細く（丸い先）
      const end = Math.min(i, P.length - 1 - i), r = rad * (end === 0 ? 0.35 : end === 1 ? 0.85 : 1)
      for (let k = 0; k < N.ring; k++) {
        const th = (k / N.ring) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th), o = (at + i * N.ring + k) * 3
        v.copy(Q).addScaledVector(U, c * r).addScaledVector(B, s * r).applyMatrix4(toLocal).toArray(lp, o)
        dir.set(0, 0, 0).addScaledVector(U, c).addScaledVector(B, s).applyMatrix3(nm).normalize().toArray(ln, o)
      }
    }
  }

  const set = (q) => {
    const s = s0 * q.stem, a = a0 * q.wide, d = d0 * q.drop, J = [box.cx, jy]
    // 右の腕: J から (a, -d) へ。curl で途中を下げて先を上げる（ω）
    const armR = (t) => {
      const c = q.curl
      const p = bez(t, [0, 0], [a * (0.35 - 0.3 * c), -d * (0.45 + 1.1 * c)], [a * (0.7 + 0.05 * c), -d * (0.85 + 0.85 * c)], [a, -d * (1 - 0.65 * c)])
      return [J[0] + p[0], J[1] + p[1]]
    }
    const arm = Array.from({ length: N.arm }, (_, i) => armR(i / (N.arm - 1)))
    const armL = arm.map((p) => [2 * J[0] - p[0], p[1]])
    const stem = Array.from({ length: N.stem }, (_, i) => [J[0], J[1] + s * (1 - i / (N.stem - 1))])
    // 上の縁: 左の腕の先 → J → 右の腕の先（x の順）。下の縁: その下へ、開きの分だけ丸く下げる
    const upper = [...armL.slice().reverse(), ...arm.slice(1)]
    const upY = (x) => {
      for (let i = 0; i < upper.length - 1; i++) {
        const [x0, y0] = upper[i], [x1, y1] = upper[i + 1]
        if ((x - x0) * (x - x1) <= 0 && x0 !== x1)
          return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0)
      }
      return upper[x < J[0] ? 0 : upper.length - 1][1]
    }
    const depth = q.open * H
    const xs = Array.from({ length: N.low }, (_, i) => J[0] - a + (2 * a * i) / (N.low - 1))
    const low = xs.map((x) => [x, upY(x) - depth * Math.pow(Math.max(0, 1 - ((x - J[0]) / a) ** 2), 0.6)])
    let at = 0
    tube(stem, MOUTH.radius, at)
    at += N.stem * N.ring
    tube(arm, MOUTH.radius, at)
    at += N.arm * N.ring
    tube(armL, MOUTH.radius, at)
    at += N.arm * N.ring
    // 下の縁は開いたときだけ（閉じているときは上の縁に重なって見えない太さ 0）
    tube(low, MOUTH.radius * Math.min(1, depth / (2 * MOUTH.radius)), at)
    // 口の中
    for (let i = 0; i < N.low; i++) {
      onFace(xs[i], upY(xs[i]), MOUTH.liftIn, Q, Nn).applyMatrix4(toLocal).toArray(ip, i * 6)
      onFace(low[i][0], low[i][1], MOUTH.liftIn, Q, Nn).applyMatrix4(toLocal).toArray(ip, i * 6 + 3)
      Nn.applyMatrix3(nm).normalize()
      Nn.toArray(inn, i * 6)
      Nn.toArray(inn, i * 6 + 3)
    }
    line.attributes.position.needsUpdate = line.attributes.normal.needsUpdate = true
    inside.attributes.position.needsUpdate = inside.attributes.normal.needsUpdate = true
    return { cx: J[0], cy: J[1] - 0.5 * (d + depth), r: Math.max(a, 0.5 * (d + depth)) + MOUTH.radius, open: depth }
  }
  return { line, inside, set, height: H }
}
