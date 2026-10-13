/** variant プリセット。キーは meta.json の variants[].id と対応する。 */

/*
 * 遷移の効果ごとのスイッチ。切ると数値はそのままで効きだけ 0 になる。
 * 全部切ると「丸い窓が広がって 3D に切り替わる」だけが残る。
 */
export const FX_ON = {
  fxSoft: true,
  fxWobble: true,
  fxElectric: true,
  fxWarp: true,
  fxChroma: true,
  fxBlur: true,
  fxVignette: true,
  fxStagger: true,
}
export const FX_OFF = Object.fromEntries(Object.keys(FX_ON).map((k) => [k, false]))

const BASE = {
  ...FX_ON,

  // 時間は元サイトの値（入り 700ms / 戻り 600ms、窓は 225ms 先に開き切る）。
  // 戻りでも窓を 225ms 先に閉じるのはこちらの変更
  durationIn: 700,
  durationOut: 600,
  leadIn: 225,

  // 窓
  origin: 'press',
  softness: 0.15,
  wobble: 0.2,
  electric: 1,
  band: 0.18,
  edgeColor: '#99ccff',
  sweepColor: '#80b3ff',

  // レンズ
  chroma: 0.012,
  blur: 0.1,
  warp: 0.3,
  vignette: 0.55,

  // 裏の空間
  depth: 1,
  dolly: 0.18,
  fov: 75,
  look: 1,
  stagger: 0.35,
  slices: 5,
  latticeColor: '#ffffff',
  gold: 0,

  // 確認用。時間を止めて任意の深さで見る
  scrub: false,
  at: 0.5,
}

export const PRESETS = {
  dive: { label: 'Dive', params: { ...BASE } },
  center: {
    label: 'From center',
    params: { ...BASE, origin: 'center', stagger: 0.2 },
  },
  slow: {
    label: 'Slow motion',
    params: { ...BASE, durationIn: 2400, durationOut: 2000, leadIn: 700 },
  },
  plain: {
    label: 'No effects',
    params: { ...BASE, ...FX_OFF },
  },
  // 途中で止める。窓の外が DOM、内が 3D。Debug の spread を動かして見比べる
  half: {
    label: 'Half way',
    params: { ...BASE, origin: 'center', scrub: true, at: 0.42 },
  },
}

export const DEFAULT_PRESET = 'dive'
export const DEFAULTS = PRESETS[DEFAULT_PRESET].params

export const PRESET_OPTIONS = Object.fromEntries(
  Object.entries(PRESETS).map(([id, p]) => [p.label, id]),
)

export const ORIGINS = ['press', 'center']
