/**
 * 作品カードの絵。canvas に手続きで描き、**DOM の <img> と WebGL のテクスチャで
 * 同じ canvas を使う。** 別々に用意すると、窓の縁で DOM と 3D の色がずれて見える。
 */

export const ART_W = 640
export const ART_H = 480

function tidal(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, ART_H)
  g.addColorStop(0, '#0d2a6b')
  g.addColorStop(1, '#2f7fd8')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, ART_W, ART_H)
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'
  ctx.lineWidth = 3
  for (let i = 1; i < 14; i++) {
    ctx.beginPath()
    ctx.arc(ART_W * 0.72, ART_H * 0.62, i * 26, 0, Math.PI * 2)
    ctx.stroke()
  }
}

function bloom(ctx) {
  ctx.fillStyle = '#ffd9c7'
  ctx.fillRect(0, 0, ART_W, ART_H)
  const blobs = [[0.3, 0.4, 210, '#ff5a36'], [0.68, 0.58, 180, '#ff2e83'], [0.48, 0.78, 120, '#ffb000']]
  ctx.globalCompositeOperation = 'multiply'
  for (const [x, y, r, c] of blobs) {
    const g = ctx.createRadialGradient(ART_W * x, ART_H * y, 0, ART_W * x, ART_H * y, r)
    g.addColorStop(0, c)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, ART_W, ART_H)
  }
  ctx.globalCompositeOperation = 'source-over'
}

function grid(ctx) {
  ctx.fillStyle = '#c8f04a'
  ctx.fillRect(0, 0, ART_W, ART_H)
  ctx.fillStyle = '#101010'
  const n = 8
  const s = ART_W / n
  for (let y = 0; y < 6; y++) {
    for (let x = 0; x < n; x++) {
      const k = Math.sin(x * 1.7 + y * 2.3) * 0.5 + 0.5
      const w = s * (0.15 + 0.6 * k)
      ctx.fillRect(x * s + (s - w) / 2, y * s + (s - w) / 2, w, w)
    }
  }
}

function monolith(ctx) {
  const g = ctx.createLinearGradient(0, 0, ART_W, ART_H)
  g.addColorStop(0, '#efe6d6')
  g.addColorStop(1, '#d4c4a8')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, ART_W, ART_H)
  // 影を先に。斜めに長く落とす
  ctx.fillStyle = 'rgba(80,60,30,0.22)'
  ctx.beginPath()
  ctx.moveTo(ART_W * 0.44, ART_H * 0.86)
  ctx.lineTo(ART_W * 0.58, ART_H * 0.86)
  ctx.lineTo(ART_W * 0.98, ART_H * 0.98)
  ctx.lineTo(ART_W * 0.7, ART_H * 0.98)
  ctx.fill()
  ctx.fillStyle = '#1b1712'
  ctx.fillRect(ART_W * 0.44, ART_H * 0.18, ART_W * 0.14, ART_H * 0.68)
}

function signal(ctx) {
  ctx.fillStyle = '#07070a'
  ctx.fillRect(0, 0, ART_W, ART_H)
  const colors = ['#00f0ff', '#7a5cff', '#ff3bd4']
  ctx.lineWidth = 6
  for (let i = 0; i < 9; i++) {
    ctx.strokeStyle = colors[i % 3]
    ctx.globalAlpha = 0.35 + 0.65 * (i / 8)
    ctx.beginPath()
    for (let x = 0; x <= ART_W; x += 8) {
      const y = ART_H * 0.5 + Math.sin(x * 0.012 + i * 0.6) * (40 + i * 14) + (i - 4) * 10
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function orchard(ctx) {
  ctx.fillStyle = '#1f5b3a'
  ctx.fillRect(0, 0, ART_W, ART_H)
  for (let y = 0; y < 6; y++) {
    for (let x = 0; x < 8; x++) {
      const r = 18 + ((x * 7 + y * 3) % 5) * 5
      ctx.fillStyle = (x + y) % 3 === 0 ? '#ffcf3d' : '#9bd77a'
      ctx.beginPath()
      ctx.arc(52 + x * 77, 48 + y * 78, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

const PAINTERS = [tidal, bloom, grid, monolith, signal, orchard]

let cache = null

/** 6 枚の canvas と、その data URL。一度だけ描く */
export function getArtworks() {
  if (cache) return cache
  cache = PAINTERS.map((paint) => {
    const canvas = document.createElement('canvas')
    canvas.width = ART_W
    canvas.height = ART_H
    paint(canvas.getContext('2d'))
    return { canvas, url: canvas.toDataURL('image/png') }
  })
  return cache
}
