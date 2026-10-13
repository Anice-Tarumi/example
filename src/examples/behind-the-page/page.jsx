import { BOARD, BALL, ELEMENTS, GOALS, shapeOf } from './level'
import { domFaceStyle, faceText, switchBox, SWITCH_ON, SWITCH_OFF } from './faces'

/**
 * 2D のページ。盤面のデータから組み立てる（測って写すのではない）。
 * ページはステージの中央に置く。3D の原点（盤面の中心）と画面の中央を
 * 一致させるため。
 *
 * 球だけは毎フレーム動くので、位置は Rig が transform で書く。
 * 球の重なり順は奥行きで決まる。手前に浮いた板の裏を通るときは隠れる。
 *
 * 仕掛けの形は、トグルの「入切の目標」から取る（途中の値ではない）。
 * 幅の変化は CSS の transition で 3D の回転と同じくらいの時間をかける。
 */
export function Page({ view, ballRef, toggles, reached, onToggle }) {
  const { s } = view
  const d = BALL.r * 2 * s
  const target = Object.fromEntries(Object.entries(toggles).map(([k, v]) => [k, v ? 1 : 0]))

  return (
    <div
      className="btp__page"
      style={{ width: BOARD.w * s, height: BOARD.h * s, left: view.left, top: view.top }}
    >
      {ELEMENTS.map((el) => {
        const state = { on: el.toggle ? toggles[el.toggle] : false, reached: el.goal ? reached.includes(el.goal) : false }
        const style = domFaceStyle(el, s, state, shapeOf(el, target))
        const className = `btp__el btp__el--${el.kind}`

        if (el.kind === 'toggle') {
          // 本物のボタン。押下はボタンに譲られ、長押しで覗く動作にはならない
          const b = switchBox(el)
          return (
            <button
              key={el.id}
              type="button"
              className={className}
              style={style}
              aria-pressed={state.on}
              onClick={(e) => {
                onToggle(el.toggle)
                // フォーカスを残すと、次の Space が覗く固定ではなくこのボタンの押下になる
                e.currentTarget.blur()
              }}
            >
              {el.text}
              <span
                className="btp__switch"
                style={{
                  left: b.x * s,
                  top: b.y * s,
                  width: b.w * s,
                  height: b.h * s,
                  background: state.on ? SWITCH_ON : SWITCH_OFF,
                  '--knob': `${b.h * 0.8 * s}px`,
                  '--travel': `${(b.w - b.h) * s}px`,
                }}
                data-on={state.on || undefined}
              />
            </button>
          )
        }
        return (
          <div key={el.id} className={className} style={style}>
            {el.kind === 'scrollbar' ? <i className="btp__thumb" /> : faceText(el, state)}
          </div>
        )
      })}
      <div
        ref={ballRef}
        className="btp__ball"
        style={{ width: d, height: d, zIndex: 100 + Math.round(BALL.lane * 10) }}
      />
    </div>
  )
}

/** 操作の案内と、入ったゴールの数 */
export function Hint({ reached }) {
  const done = reached.length === GOALS.length
  return (
    <p className="btp__hint">
      {done ? (
        <b>3 つのゴール全部に入った</b>
      ) : (
        <>
          トグルを切り替えて、3 つのゴール全部に球を入れる（<b>{reached.length}/{GOALS.length}</b>）
          ・ 長押しで裏側を覗く ・ 押したままドラッグで視点を回す
        </>
      )}
    </p>
  )
}
