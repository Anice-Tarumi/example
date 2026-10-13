import * as THREE from 'three'

/**
 * DOM を測り、3D に写すための記録を作る。
 *
 * **座標はスクロール 0 基準（ページ座標）で持つ。** 毎フレーム測り直すとその
 * たびにレイアウトが走る。測るのは寸法が変わったときと、押した瞬間だけにして、
 * 毎フレームは `scrollTop` を引くだけで画面位置に戻す。
 *
 * 写し方は要素の `data-mirror` で決める。
 * - `card` … 絵の板。`data-index` で絵を引く
 * - `type` … 大見出しの 1 行。文字を canvas に描いて板にする
 * - `text` … 本文。行ごとの矩形を骨組みの棒にする
 * - `box`  … ボタンなどの枠。角丸の枠にする（`data-fill="0"` で塗らない）
 *
 * `data-depth` は潜り切ったときの奥行き（px）。手前が正。
 */

const TEXT_PAD = 24

function toPage(r, base, scrollTop) {
  return {
    x: r.left - base.left,
    y: r.top - base.top + scrollTop,
    w: r.width,
    h: r.height,
  }
}

/**
 * 行ごとの矩形。Range は折り返した 1 行ずつ矩形を返す。
 * 同じ行に分かれた矩形（文字ノードが分かれたとき）は 1 本につなぐ。
 */
function lineRects(el) {
  const range = document.createRange()
  range.selectNodeContents(el)
  const lines = []
  for (const r of range.getClientRects()) {
    if (r.width < 2 || r.height < 2) continue
    const same = lines.find((l) => Math.abs(l.top - r.top) < 2)
    if (same) {
      const right = Math.max(same.right, r.right)
      same.left = Math.min(same.left, r.left)
      same.right = right
      same.width = right - same.left
    } else {
      lines.push({ left: r.left, right: r.right, top: r.top, width: r.width, height: r.height })
    }
  }
  return lines
}

/**
 * 見出しの 1 行を canvas に描く。
 *
 * **ベースラインは行の矩形の上端 + フォントの ascent。** Range が返す文字の矩形は
 * 行の高さではなくフォントの content area（ascent + descent）なので、その上端から
 * ascent 下がった所に文字が座る。`textBaseline = 'top'` で描くとフォントごとに
 * ずれる。
 */
function drawType(el, rect, dpr) {
  const cs = getComputedStyle(el)
  const canvas = document.createElement('canvas')
  const w = Math.ceil(rect.width + TEXT_PAD * 2)
  const h = Math.ceil(rect.height + TEXT_PAD * 2)
  canvas.width = Math.ceil(w * dpr)
  canvas.height = Math.ceil(h * dpr)
  const ctx = canvas.getContext('2d')
  ctx.scale(dpr, dpr)
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  if ('letterSpacing' in ctx) ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#fff'
  const text = el.textContent
  const m = ctx.measureText(text)
  const ascent = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent
  ctx.fillText(text, TEXT_PAD, TEXT_PAD + ascent)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = 4
  return { texture, w, h }
}

function typeKey(el, rect) {
  const cs = getComputedStyle(el)
  return `${el.textContent}|${cs.font}|${cs.letterSpacing}|${Math.round(rect.width)}x${Math.round(rect.height)}`
}

/**
 * 測る。`prev` の見出しテクスチャは中身が同じなら使い回し、要らなくなった分は捨てる。
 */
export function measureLayout(root, scroller, prev) {
  const base = root.getBoundingClientRect()
  const top = scroller.scrollTop
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const cards = []
  const types = []
  const bars = []
  const oldTypes = new Map((prev?.types || []).map((t) => [t.key, t]))
  const keep = new Set()

  for (const el of root.querySelectorAll('[data-mirror]')) {
    const kind = el.dataset.mirror
    const depth = Number(el.dataset.depth || 0)

    if (kind === 'card') {
      const r = el.getBoundingClientRect()
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
      cards.push({ ...toPage(r, base, top), depth, index: Number(el.dataset.index || 0), radius })
    } else if (kind === 'type') {
      const line = lineRects(el)[0]
      if (!line) continue
      const key = typeKey(el, line)
      let t = oldTypes.get(key)
      if (!t) t = { key, ...drawType(el, line, dpr) }
      keep.add(key)
      // 板は余白ぶん大きい。中心は文字の矩形の中心に合わせる
      const p = toPage(line, base, top)
      types.push({ ...t, x: p.x - TEXT_PAD, y: p.y - TEXT_PAD, depth })
    } else if (kind === 'text') {
      for (const line of lineRects(el)) {
        bars.push({ ...toPage(line, base, top), depth, radius: -1, fill: 1 })
      }
    } else if (kind === 'box') {
      const r = el.getBoundingClientRect()
      const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r.height / 2)
      bars.push({ ...toPage(r, base, top), depth, radius, fill: el.dataset.fill === '0' ? 0 : 1 })
    }
  }

  for (const [key, t] of oldTypes) if (!keep.has(key)) t.texture.dispose()

  const signature = `${cards.length}|${bars.length}|${types.map((t) => t.key).join('/')}`
  return { cards, types, bars, signature }
}

export function disposeLayout(layout) {
  for (const t of layout?.types || []) t.texture.dispose()
}
