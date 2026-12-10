// ピクセルの見た目の設定（look）と、普通の 3D から処理を 1 つずつ足していく段階（presets.js の変種）
//   px        短い辺の画素数。0 = 画面の解像度のまま（小さく描かない）
//   pixelated 拡大のとき、ぼかさずドットのまま広げる
//   sil       外形の縁取り（奥行きが急に変わる所）
//   crease    折れ目の線（面の向きが急に変わる所）
//   palette   色を限られた色（パレット 62 色。palette.js）に置き換える
//   dither    中間の色を 2 色の格子模様で表す
//   bloom     明るい所の光のにじみの強さ

export const FINAL_LOOK = { px: 330, pixelated: true, sil: true, crease: true, palette: true, dither: true, bloom: 0.3 }

const PLAIN = { px: 0, pixelated: false, sil: false, crease: false, palette: false, dither: false, bloom: 0 }
export const STEPS = [
  { id: 'plain', label: '0 Plain 3D', look: PLAIN },
  { id: 'lowres', label: '1 Low-res render', look: { ...PLAIN, px: 330 } },
  { id: 'nearest', label: '2 Nearest upscale', look: { ...PLAIN, px: 330, pixelated: true } },
  { id: 'silhouette', label: '3 Silhouette line', look: { ...PLAIN, px: 330, pixelated: true, sil: true } },
  { id: 'crease', label: '4 Crease line', look: { ...PLAIN, px: 330, pixelated: true, sil: true, crease: true } },
  { id: 'palette', label: '5 Palette (62)', look: { ...PLAIN, px: 330, pixelated: true, sil: true, crease: true, palette: true } },
  { id: 'dither', label: '6 Bayer dither', look: { ...FINAL_LOOK, bloom: 0 } },
  { id: 'final', label: '7 Glow (final)', look: FINAL_LOOK },
]
