import { useControls } from 'leva'
import { useEffect } from 'react'
import { PixelDioramaView } from './PixelDioramaView'
import { PRESETS, PRESET_OPTIONS, DEFAULT_PRESET, DEFAULTS } from './presets'

/** 描く大きさ（短い辺の画素数）の選択肢。0 = 画面のまま */
const PX_OPTIONS = { native: 0, 640: 640, 480: 480, 330: 330, 220: 220, 140: 140, 90: 90 }

export default function PixelDiorama() {
  const { variant } = useControls({
    variant: { value: DEFAULT_PRESET, options: PRESET_OPTIONS, label: 'Variant' },
  })

  const [look, setLook] = useControls(() => ({
    px: { value: DEFAULTS.px, options: PX_OPTIONS, label: 'pixels (short side)' },
    pixelated: { value: DEFAULTS.pixelated, label: 'nearest upscale' },
    sil: { value: DEFAULTS.sil, label: 'silhouette' },
    crease: { value: DEFAULTS.crease, label: 'crease' },
    palette: { value: DEFAULTS.palette, label: 'palette' },
    dither: { value: DEFAULTS.dither, label: 'dither' },
    bloom: { value: DEFAULTS.bloom, min: 0, max: 1.5, step: 0.05, label: 'glow' },
  }))

  useEffect(() => {
    const preset = PRESETS[variant]
    if (preset) setLook(preset.params)
  }, [variant, setLook])

  return <PixelDioramaView look={look} />
}
