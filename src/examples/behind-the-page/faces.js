import * as THREE from 'three'

/**
 * 板の見た目。**DOM と 3D の正面テクスチャで同じ定義を使う。**
 * 別々に書くと、窓が開いた瞬間に縁で色や字の位置がずれて見える。
 *
 * 寸法は板の高さ h に対する比で持つ。DOM は px、canvas は描画解像度へ
 * それぞれ掛け直すだけで済む。
 */

export const FONT = "'Helvetica Neue', Helvetica, Arial, system-ui, sans-serif"
/** 角丸の半径（マス） */
export const RADIUS = 0.15

const STYLES = {
  logo: { bg: '#f4f5f7', color: '#0b0b0c', weight: 800, size: 0.62, pad: 0.35 },
  nav: { bg: '#f4f5f7', color: '#55575e', weight: 500, size: 0.5, pad: 0.45 },
  heading: { bg: '#eef0f4', color: '#0b0b0c', weight: 800, size: 0.66, pad: 0.3 },
  text: { bg: '#f4f5f7', color: '#3a3c42', weight: 400, size: 0.52, pad: 0.4 },
  button: { bg: '#111215', color: '#ffffff', weight: 700, size: 0.4, pad: 0.6 },
  card: { color: '#ffffff', weight: 700, size: 0.17, pad: 0.12, valign: 'bottom' },
  banner: { bg: '#ffe14d', color: '#1b1b1b', weight: 700, size: 0.32, pad: 0.6, align: 'center' },
  scrollbar: { bg: '#e3e5ea' },
  goal: { bg: '#d9f4e7', color: '#1b8a59', weight: 800, size: 0.5, pad: 0, align: 'center' },
  goalDone: { bg: '#21c07a', color: '#ffffff', weight: 800, size: 0.5, pad: 0, align: 'center' },
  toggle: { bg: '#f4f5f7', color: '#3a3c42', weight: 600, size: 0.42, pad: 0.35 },
  plank: { bg: '#2b2f38' },
}

/**
 * 見た目は状態でも変わる。state.on = トグルが入っている、
 * state.reached = そのゴールに一度入った。
 */
export function faceStyle(el, state = {}) {
  const kind = el.kind === 'goal' && state.reached ? 'goalDone' : el.kind
  const s = STYLES[kind] || STYLES.text
  return { align: 'left', valign: 'center', ...s, bg: el.color || s.bg }
}

export function faceText(el, state = {}) {
  if (el.kind === 'goal' && state.reached) return `✓ ${el.text}`
  return el.text
}

/** トグルのスイッチの位置（板の左上からのマス）。DOM と canvas で共有する */
export function switchBox(el) {
  const h = el.h * 0.5
  const w = el.h * 0.95
  return { x: el.w - el.h * 0.3 - w, y: (el.h - h) / 2, w, h }
}
export const SWITCH_ON = '#21c07a'
export const SWITCH_OFF = '#c4c7cf'

/** DOM 用の style。s = 1 マスの px。shape は仕掛けの今の形（位置と奥行き） */
export function domFaceStyle(el, s, state = {}, shape = el) {
  const f = faceStyle(el, state)
  const h = el.h * s
  return {
    left: shape.x * s,
    top: el.y * s,
    width: shape.w * s,
    height: h,
    // 手前の物ほど上に重ねる。球の奥行きもこの順で比べる
    zIndex: 100 + Math.round(shape.z1 * 10),
    background: f.bg,
    color: f.color,
    fontWeight: f.weight,
    fontSize: f.size ? h * f.size : 0,
    lineHeight: 1,
    // padding の一括指定と個別指定を混ぜない。React が再描画で片方を消す
    paddingLeft: (f.pad || 0) * h,
    paddingRight: (f.pad || 0) * h,
    paddingTop: 0,
    paddingBottom: f.valign === 'bottom' ? f.pad * h : 0,
    borderRadius: RADIUS * s,
    justifyContent: f.align === 'center' ? 'center' : 'flex-start',
    alignItems: f.valign === 'bottom' ? 'flex-end' : 'center',
  }
}

/** canvas の 1 マスの px。板の大きさによらず一定にして、字の太さを揃える */
const PX = 72

function roundRect(ctx, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(r, 0)
  ctx.arcTo(w, 0, w, h, r)
  ctx.arcTo(w, h, 0, h, r)
  ctx.arcTo(0, h, 0, 0, r)
  ctx.arcTo(0, 0, w, 0, r)
  ctx.closePath()
}

/**
 * 正面のテクスチャ。字の縦位置は DOM に合わせる。
 *
 * DOM は `line-height: 1` で、行の箱（高さ = 字の大きさ）を flex で置く。
 * 字の content area（ascent + descent）は行の箱の中央に来るので、
 * ベースライン = 行の箱の中央 + (ascent − descent) / 2。
 */
export function drawFace(el, state = {}) {
  const f = faceStyle(el, state)
  const text = faceText(el, state)
  const w = Math.round(el.w * PX)
  const h = Math.round(el.h * PX)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')

  roundRect(ctx, w, h, RADIUS * PX)
  ctx.fillStyle = f.bg
  ctx.fill()

  if (el.kind === 'scrollbar') {
    // つまみ。上の方にある
    // パスは組み立てた時点の座標変換で決まる。移動は組み立てる前に
    ctx.fillStyle = '#b9bcc6'
    ctx.save()
    ctx.translate(0, h * 0.04)
    roundRect(ctx, w, h * 0.22, w / 2)
    ctx.fill()
    ctx.restore()
  }

  if (el.kind === 'toggle') {
    const b = switchBox(el)
    ctx.fillStyle = state.on ? SWITCH_ON : SWITCH_OFF
    ctx.save()
    ctx.translate(b.x * PX, b.y * PX)
    roundRect(ctx, b.w * PX, b.h * PX, (b.h * PX) / 2)
    ctx.fill()
    ctx.restore()
    const kr = b.h * 0.4 * PX
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc((b.x + (state.on ? b.w - b.h / 2 : b.h / 2)) * PX, (b.y + b.h / 2) * PX, kr, 0, Math.PI * 2)
    ctx.fill()
  }

  if (text) {
    const size = h * f.size
    ctx.font = `${f.weight} ${size}px ${FONT}`
    ctx.fillStyle = f.color
    const m = ctx.measureText(text)
    const asc = m.fontBoundingBoxAscent ?? size * 0.8
    const desc = m.fontBoundingBoxDescent ?? size * 0.2
    const pad = (f.pad || 0) * h
    const x = f.align === 'center' ? (w - m.width) / 2 : pad
    const mid = f.valign === 'bottom' ? h - pad - size / 2 : h / 2
    ctx.fillText(text, x, mid + (asc - desc) / 2)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** 側面の色。正面の地色を少し暗くする */
export function sideColor(el) {
  return new THREE.Color(faceStyle(el).bg).multiplyScalar(0.78)
}
