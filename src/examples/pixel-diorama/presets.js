import { FINAL_LOOK, STEPS } from './look'

/** variant プリセット。キーは meta.json の variants[].id と対応させる（普通の 3D から処理を 1 つずつ足す段階） */
export const PRESETS = Object.fromEntries(STEPS.map((s) => [s.id, { label: s.label, params: s.look }]))

export const DEFAULT_PRESET = 'final'
export const DEFAULTS = FINAL_LOOK

/** leva の options 用 { ラベル: id } テーブル */
export const PRESET_OPTIONS = Object.fromEntries(
  Object.entries(PRESETS).map(([id, p]) => [p.label, id]),
)
