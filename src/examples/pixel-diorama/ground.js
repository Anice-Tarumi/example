// 地面: 歩ける所と床の高さ（模型に真上から光線を当てて作った格子。design/concept/pixel-diorama/models/heightmap.py → ground-mask.py）
import groundData from './assets/ground.json'

export function makeGround(g) {
  const at = (x, z) => {
    const i = Math.floor((x - g.x0) / g.cell), j = Math.floor((z - g.z0) / g.cell)
    if (i < 0 || j < 0 || i >= g.nx || j >= g.nz)
      return -1
    return g.floor[j * g.nx + i]
  }
  const ok = (i, j) => i >= 0 && j >= 0 && i < g.nx && j < g.nz && g.floor[j * g.nx + i] >= 0
  const cellOf = (x, z) => [Math.floor((x - g.x0) / g.cell), Math.floor((z - g.z0) / g.cell)]
  const centre = (k) => ({ x: g.x0 + ((k % g.nx) + 0.5) * g.cell, z: g.z0 + (Math.floor(k / g.nx) + 0.5) * g.cell })
  /** 2 点の間がまっすぐ歩けるか（1/4 マスごとに見る。粗いと角を削って、歩くときに縁で止まる） */
  const clear = (a, b) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (g.cell * 0.25))
    for (let s = 1; s <= n; s++) {
      const [i, j] = cellOf(a.x + ((b.x - a.x) * s) / n, a.z + ((b.z - a.z) * s) / n)
      if (!ok(i, j))
        return false
    }
    return true
  }
  /** 格子の上の幅優先の探索（斜めは両脇が歩けるときだけ）→ 見通せる点を飛ばして角だけ残す */
  const path = (ax, az, bx, bz) => {
    const [ai, aj] = cellOf(ax, az), [bi, bj] = cellOf(bx, bz)
    if (!ok(ai, aj) || !ok(bi, bj))
      return null
    const start = aj * g.nx + ai, end = bj * g.nx + bi
    const prev = new Int32Array(g.nx * g.nz).fill(-1)
    prev[start] = start
    const queue = [start]
    for (let h = 0; h < queue.length && prev[end] < 0; h++) {
      const k = queue[h], i = k % g.nx, j = Math.floor(k / g.nx)
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const ni = i + di, nj = j + dj, nk = nj * g.nx + ni
        if (!ok(ni, nj) || prev[nk] >= 0)
          continue
        if (di && dj && !(ok(i + di, j) && ok(i, j + dj)))
          continue
        prev[nk] = k
        queue.push(nk)
      }
    }
    if (prev[end] < 0)
      return null
    const cells = []
    for (let k = end; k !== start; k = prev[k])
      cells.unshift(centre(k));
    cells.push({ x: bx, z: bz })
    const out = []
    let from = { x: ax, z: az }
    for (let n = 0; n < cells.length;) {
      let far = n
      while (far + 1 < cells.length && clear(from, cells[far + 1]))
        far++
      out.push(cells[far])
      from = cells[far]
      n = far + 1
    }
    return out
  }
  return {
    cell: g.cell,
    path,
    floor: (x, z) => {
      const f = at(x, z)
      return f < 0 ? null : f / 1000
    },
    walkable: (x, z) => at(x, z) >= 0,
  }
}

/** 歩ける所の格子（assets/ground.json）。JSON は読み込みの時点で入っているので、待たずに作れる */
const GROUND = makeGround(groundData)
export function useGround() {
  return GROUND
}
