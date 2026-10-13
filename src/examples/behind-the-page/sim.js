import { BOARD, BALL, ELEMENTS, RAILS, STUCK_AFTER, shapeOf } from './level'

/**
 * 球の動き。物理エンジンは使わず、決まった規則で 1 歩ずつ進める。
 * 同じ盤面・同じトグルなら毎回まったく同じ道をたどる（配置を考える
 * ゲームの前提）。
 *
 * - 床の上では、向き（dir）へ一定の速さで転がる
 * - 壁に当たると向きを反転する
 * - 床が無くなると、真下へ落ちる（空中では横に動かない）。ただし体がまだ
 *   板に掛かっている間は、そのまま転がり続けて縁を越える
 * - 坂に乗ると、向きは下り側になる
 * - 当たるのは球の奥行き（lane）と重なる物だけ
 */

const G = 40
const STEP_DOWN = 0.3
const EPS = 1e-4
/** ゴールしてから最初に戻るまで（秒） */
const GOAL_WAIT = 1.6

const inLane = (o) => o.z0 <= BALL.lane && BALL.lane <= o.z1

const SLOPES = RAILS.filter(inLane).map((r) => {
  const lo = r.y1 > r.y0 ? r.x1 : r.x0
  const hi = r.y1 > r.y0 ? r.x0 : r.x1
  return { ...r, minX: Math.min(r.x0, r.x1), maxX: Math.max(r.x0, r.x1), down: Math.sign(lo - hi) }
})

/**
 * 今の当たり判定。トグルで仕掛けの形が変わるので、毎フレーム作り直す。
 * 奥行きが球と重ならない物（浮いたボタン・広告・引っ込んだ見出し）はここで落ちる。
 */
export function buildWorld(progress) {
  return {
    solids: ELEMENTS.map((el) => shapeOf(el, progress)).filter(inLane),
    slopes: SLOPES,
  }
}

/** 穴の上か。球が収まる幅だけ床を抜く */
function overHole(el, x) {
  const h = el.hole
  if (!h) return false
  return Math.abs(x - h.x) < h.r - BALL.r + 0.05 && Math.abs(BALL.lane - h.z) < h.r
}

/** x の真下にある面を全部返す。{ y, el?, slope? } */
function surfacesAt(world, x) {
  const out = []
  for (const el of world.solids) {
    if (x < el.x || x > el.x + el.w || overHole(el, x)) continue
    out.push({ y: el.y, el })
  }
  for (const s of world.slopes) {
    if (x < s.minX || x > s.maxX) continue
    const k = (x - s.x0) / (s.x1 - s.x0)
    out.push({ y: s.y0 + (s.y1 - s.y0) * k, slope: s })
  }
  return out
}

/**
 * 球の体（円）が、当たる板か坂に食い込んでいるか。
 *
 * 床の判定は中心だけで見ているので、中心が縁を越えた瞬間は、体の半分が
 * まだ板の上にある。そこで真下へ落とすと、落ち始めに板へめり込む。
 */
function overlapping(world, x, y) {
  const r = BALL.r - 0.01
  for (const el of world.solids) {
    if (overHole(el, x)) continue
    const cx = Math.min(Math.max(x, el.x), el.x + el.w)
    const cy = Math.min(Math.max(y, el.y), el.y + el.h)
    if ((x - cx) ** 2 + (y - cy) ** 2 < r * r) return true
  }
  for (const s of world.slopes) {
    const dx = s.x1 - s.x0
    const dy = s.y1 - s.y0
    const k = Math.min(1, Math.max(0, ((x - s.x0) * dx + (y - s.y0) * dy) / (dx * dx + dy * dy)))
    if ((x - s.x0 - dx * k) ** 2 + (y - s.y0 - dy * k) ** 2 < r * r) return true
  }
  return false
}

export function createBall() {
  return {
    x: BALL.spawn.x,
    y: BALL.spawn.y,
    vy: 0,
    dir: BALL.dir,
    onFloor: false,
    roll: 0,
    state: 'run',
    timer: 0,
    // 入ったゴール（'L' / 'M' / 'R'）。ゴール中だけ入る
    goal: null,
    // 出てからの秒数。抜けられない往復を打ち切る
    age: 0,
    // 出現の演出用。0 → 1
    appear: 0,
  }
}

function reset(b) {
  Object.assign(b, createBall())
}

function land(b, s) {
  b.y = s.y - BALL.r
  b.vy = 0
  b.onFloor = true
  if (s.slope) b.dir = s.slope.down
  if (s.el?.goal) {
    b.state = 'goal'
    b.goal = s.el.goal
    b.timer = GOAL_WAIT
  }
}

export function stepBall(b, dt, speed, world) {
  b.appear = Math.min(1, b.appear + dt * 3)
  if (b.state === 'goal') {
    b.timer -= dt
    if (b.timer <= 0) reset(b)
    return
  }
  b.age += dt
  if (b.age > STUCK_AFTER) {
    reset(b)
    return
  }

  const r = BALL.r
  if (b.onFloor) {
    let nx = b.x + b.dir * speed * dt
    /*
     * 壁。球の胴と縦に重なる板だけ見る。立っている床の板は、球の下端が
     * 板の上端にあるので重ならない。
     */
    for (const el of world.solids) {
      if (b.y + r * 0.6 <= el.y || b.y - r * 0.6 >= el.y + el.h) continue
      if (b.dir > 0 && b.x + r <= el.x + EPS && nx + r > el.x) {
        nx = el.x - r
        b.dir = -1
      } else if (b.dir < 0 && b.x - r >= el.x + el.w - EPS && nx - r < el.x + el.w) {
        nx = el.x + el.w + r
        b.dir = 1
      }
    }
    b.roll += (nx - b.x) / r
    b.x = nx

    // 足元。少しの下り（坂）は追い、それ以上離れたら落ちる
    const foot = b.y + r
    let best = null
    for (const s of surfacesAt(world, b.x)) {
      if (s.y < foot - 0.05 || s.y > foot + STEP_DOWN) continue
      if (!best || s.y < best.y) best = s
    }
    if (best) {
      land(b, best)
    } else {
      b.onFloor = false
      b.vy = 0
      // 穴に落ちるときは穴の真ん中へ寄せる。縁に引っかかって見えないように
      for (const el of world.solids) if (overHole(el, b.x)) b.x = el.hole.x
    }
    return
  }

  // 空中。真下へ落ちる。縁に体が掛かっている間だけ、横にも進んで縁を越える
  if (overlapping(world, b.x, b.y)) {
    const nx = b.x + b.dir * speed * dt
    b.roll += (nx - b.x) / r
    b.x = nx
  }
  b.vy += G * dt
  const ny = b.y + b.vy * dt
  let hit = null
  for (const s of surfacesAt(world, b.x)) {
    if (b.y + r > s.y + EPS || ny + r < s.y) continue
    if (!hit || s.y < hit.y) hit = s
  }
  if (hit) {
    land(b, hit)
  } else {
    b.y = ny
    // 落ちた分でまた縁に食い込んだら、進む向きへ少しずつ押し出す
    for (let i = 0; i < 12 && overlapping(world, b.x, b.y); i++) b.x += b.dir * 0.005
  }
  if (b.y > BOARD.h + 3) reset(b)
}
