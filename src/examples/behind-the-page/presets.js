/** variant プリセット。キーは meta.json の variants[].id と対応する。 */

const BASE = {
  // 球
  speed: 5,
  // 覗いている間の時間の速さ
  slowmo: 0.3,
  // 視点
  orbit: 1.6,
  fovTo: 60,
  // 窓（hold-to-dive の合成を流用）
  durationIn: 600,
  durationOut: 500,
  leadIn: 200,
  electric: 0.5,
  wobble: 0.1,
}

export const PRESETS = {
  play: { label: 'Play', params: { ...BASE } },
  slow: { label: 'Slow ball', params: { ...BASE, speed: 2.5, slowmo: 0.15 } },
}

export const DEFAULT_PRESET = 'play'
export const DEFAULTS = PRESETS[DEFAULT_PRESET].params

export const PRESET_OPTIONS = Object.fromEntries(
  Object.entries(PRESETS).map(([id, p]) => [p.label, id]),
)
