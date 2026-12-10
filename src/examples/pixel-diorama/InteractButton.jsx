// 画面下の操作ボタン: 今できること（立つ・座る・ミストを取る）を出す。押す = E キー。操作の説明も添える
import { useEffect, useState } from 'react'
import { interact, MOVE, promptOf } from './shionMove'
import { SOUND } from './sound'

/** 指で触る端末か（キーの説明を出さない） */
const TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

export function InteractButton() {
  const [label, setLabel] = useState(null)
  const [sitting, setSitting] = useState(true)
  // 毎フレームの状態は React の外（MOVE）にあるので、変わったときだけ描き直す（同じ値なら React が描き直さない）
  useEffect(() => {
    let id = 0
    const tick = () => {
      setLabel(promptOf())
      setSitting(MOVE.mode === 'sit')
      id = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <div className="pxd-act">
      {label && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.stopPropagation()
            SOUND.start()
          }}
          onClick={interact}
        >
          {label}
          {!TOUCH && <kbd>E</kbd>}
        </button>
      )}
      <p>{(sitting ? '長押し: ミスト ・ ' : '') + (TOUCH ? 'タップ: 歩く' : 'クリック / WASD: 歩く')}</p>
    </div>
  )
}
