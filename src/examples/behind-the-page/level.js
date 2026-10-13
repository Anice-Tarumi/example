/**
 * 盤面。**これが正。** 2D のページも 3D の空間も、ここから作る。
 *
 * 単位は「マス」。x は右、y は下（ページと同じ向き）、z は手前が正。
 * ページの面は z = 0、普通の要素は z -1〜0 の厚みを持つ板。
 *
 * 球は常に 3D の世界で動く。2D は正面から見た姿にすぎない。だから
 * 正面からは見えない物（縦の穴、浮いた板、裏の坂）で、2D では説明の
 * つかない動きが起きる。
 *
 * 正面から見えない物を置くときの決まり: **2D に描かない物は、正面から
 * 見て必ず何かの裏に隠す。** 隠れていないのに 2D に無いと、2D が 3D の
 * 正しい姿ではなくなる。
 *
 * 仕掛けはトグルで切り替える。
 * - `slide` … 奥行き（z）だけが動く。**2D では何も変わらない。** 覗かないと
 *   何が起きたか分からない
 * - `spin`  … 縦軸で 90° 回る。切っている間は奥向き（正面からは短い板）、
 *   入れると横向きの橋になる
 */

export const BOARD = { w: 24, h: 17 }

/** 球。lane は球が転がる奥行き。これと重なる板だけが当たる */
export const BALL = { r: 0.35, lane: -0.5, spawn: { x: 1.8, y: 2.0 }, dir: 1 }

/** 球がこの秒数ゴールに入らなければ最初からやり直す（往復して抜けられない時） */
export const STUCK_AFTER = 30

export const TOGGLES = ['compact', 'pin', 'expand']
export const GOALS = ['L', 'M', 'R']

const PAGE = { z0: -1, z1: 0 }

export const ELEMENTS = [
  { id: 'logo', kind: 'logo', text: 'Loop Daily', x: 1, y: 0.5, w: 4.6, h: 0.9, ...PAGE },
  { id: 'nav', kind: 'nav', text: 'News     Ideas     About', x: 14.6, y: 0.6, w: 8.6, h: 0.7, ...PAGE },

  // 設定のトグル。押すと仕掛けが切り替わる
  { id: 't-compact', kind: 'toggle', toggle: 'compact', text: 'Compact headline', x: 10.4, y: 1.7, w: 4.4, h: 0.65, ...PAGE },
  { id: 't-pin', kind: 'toggle', toggle: 'pin', text: 'Pin subscribe', x: 15.1, y: 1.7, w: 3.9, h: 0.65, ...PAGE },
  { id: 't-expand', kind: 'toggle', toggle: 'expand', text: 'Expand card', x: 19.3, y: 1.7, w: 3.9, h: 0.65, ...PAGE },

  { id: 'h1a', kind: 'heading', text: 'This page', x: 1, y: 2.6, w: 7.5, h: 1.6, ...PAGE },
  {
    id: 'h1b', kind: 'heading', text: 'is exactly as it looks.', x: 1, y: 4.4, w: 15, h: 1.6, ...PAGE,
    // 縦の穴。正面からは見えない。上から見ると「looks」に丸く空いている
    hole: { x: 13.5, z: -0.5, r: 0.55 },
    // Compact: 奥へ引っ込む。球の奥行きから外れ、球は見出しの手前を素通りする
    slide: { key: 'compact', z0: -2.4, z1: -1.4 },
  },
  { id: 'lead', kind: 'text', text: 'A weekly newsletter about things that behave.', x: 1, y: 6.7, w: 9.8, h: 0.8, ...PAGE },
  {
    id: 'cta', kind: 'button', text: 'Subscribe  →', x: 11.8, y: 8.5, w: 5, h: 1.2, z0: 0.4, z1: 1.4,
    // Pin: 手前に浮いていたのがページ面まで下がる。床にも壁にもなる
    slide: { key: 'pin', z0: -1, z1: 0 },
  },
  { id: 'card1', kind: 'card', text: 'Gravity, explained', color: '#3b6cff', x: 1, y: 9.8, w: 5.8, h: 2.8, ...PAGE },
  { id: 'card2', kind: 'card', text: 'Why balls roll', color: '#ff5a3c', x: 7.8, y: 9.8, w: 4.4, h: 2.8, ...PAGE },
  { id: 'card3', kind: 'card', text: 'Nothing to see here', color: '#18b37e', x: 13.2, y: 9.8, w: 6.2, h: 2.8, ...PAGE },
  // Expand: 横向き（この寸法）になる。切っている間は縦軸で 90° 回って奥を向く
  { id: 'plank', kind: 'plank', x: 19.4, y: 9.8, w: 4.2, h: 0.35, ...PAGE, spin: { key: 'expand' } },
  { id: 'scroll', kind: 'scrollbar', x: 23.6, y: 1.6, w: 0.4, h: 13.4, ...PAGE },
  // 手前に浮いた広告。裏の坂を正面から隠す
  { id: 'banner', kind: 'banner', text: 'AD  ·  This space is not what it seems', x: 1, y: 13.2, w: 22.4, h: 1.9, z0: 0.3, z1: 0.8 },
  { id: 'goal-L', kind: 'goal', goal: 'L', text: 'GOAL', x: 0.8, y: 16.2, w: 2.8, h: 0.7, ...PAGE },
  { id: 'goal-M', kind: 'goal', goal: 'M', text: 'GOAL', x: 10.6, y: 16.2, w: 2.8, h: 0.7, ...PAGE },
  { id: 'goal-R', kind: 'goal', goal: 'R', text: 'GOAL', x: 19.6, y: 16.2, w: 2.8, h: 0.7, ...PAGE },
]

/** 3D にしか無い坂。広告の裏に収まるよう置く（上の決まり） */
export const RAILS = [
  { id: 'rail', x0: 10.0, y0: 14.1, x1: 2.2, y1: 14.8, z0: -0.8, z1: -0.2, t: 0.15 },
]

const lerp = (a, b, t) => a + (b - a) * t

/**
 * 仕掛けの今の形。p は各トグルの進み具合（0 = 切、1 = 入）。
 * 当たり判定も描画も、この同じ関数から形を取る。
 */
export function shapeOf(el, p) {
  if (el.slide) {
    const k = p[el.slide.key] || 0
    const z0 = lerp(el.z0, el.slide.z0, k)
    const z1 = lerp(el.z1, el.slide.z1, k)
    const shape = { ...el, z0, z1 }
    if (el.hole) shape.hole = { ...el.hole, z: el.hole.z + (z0 - el.z0) }
    return shape
  }
  if (el.spin) {
    // 当たり判定は半分回ったところで切り替える。回転の途中の斜めの板は箱で近似しない
    if ((p[el.spin.key] || 0) >= 0.5) return el
    const depth = el.z1 - el.z0
    const cx = el.x + el.w / 2
    const cz = (el.z0 + el.z1) / 2
    return { ...el, x: cx - depth / 2, w: depth, z0: cz - el.w / 2, z1: cz + el.w / 2 }
  }
  return el
}
