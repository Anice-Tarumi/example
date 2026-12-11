// シオンの動き方: 座る ⇄ 立ち上がる ⇄ 歩く。キー（WASD・矢印）かタップで歩き、E（または画面のボタン）でベンチに座る・立つ・電車の商品を取る。
// 毎フレームの計算（stepMove）は ShionActor.tsx、ポーズは shionStand.ts。ここは状態と決まりだけ
import { Color, MathUtils, Vector3 } from 'three'
import { CAST, FACING, onBench } from './stage'

/** 速さ（場面の単位/秒。身長 0.3 = 約 1.6m なので 約 1.1 m/秒）、立つ・座るのにかかる秒、1 歩の幅（場面の単位） */
const WALK = { speed: 0.2, rise: 0.8, step: 0.13 }
/** これより近いと、座る・取るができる（床の上の距離） */
const NEAR = { seat: 0.1, product: 0.14 }

export const SPOTS = {
  /** 座っているときの体の原点と向き（stage.ts の CAST） */
  seat: CAST.shion.at,
  seatYaw: FACING + CAST.shion.yaw,
  /** 立ち上がった所（ベンチの前）。高さは床に合わせる */
  stand: onBench(0.2, 0.085),
  /** 電車の床の商品（模型の表面を拾って決めた。pixelView.tsx の __pxdPick）と、取りに行くときに立つ所（ホームの奥の端）。
   *  シオン（約 1.5 m）の腕が届くよう、商品は床の上で手前（z -0.05 → -0.03）、立つ所は端ぎりぎり（z 0.05 → 0.04）に寄せた */
  product: new Vector3(-0.2, 0.426, -0.03),
  pick: new Vector3(-0.2, 0.27, 0.04),
}
export const MOVE = {
  mode: 'sit',
  /** 立つ・座る途中の進み（0〜1） */
  t: 0,
  /** 体の原点（立っているときは足もと）と向き（ラジアン。0 = +Z を向く） */
  pos: SPOTS.seat.clone(),
  yaw: SPOTS.seatYaw,
  from: new Vector3(),
  fromYaw: 0,
  /** 立ち姿の度合い（0 = 座る動き、1 = 立ち姿）、今の速さ、歩きの周期（ラジアン） */
  stand: 0,
  speed: 0,
  phase: 0,
  /** 押しているキー */
  keys: new Set(),
  /** タップで決めた行き先（歩ける道の曲がり角。最後が行き先）と、着いたらすること */
  goal: [],
  then: null,
  /** 手を伸ばす度合い（0〜1）と、伸ばし始めてからの秒（-1 = 伸ばしていない） */
  reach: 0,
  reachT: -1,
  /** 手に持っているミスト */
  held: 'lavender',
}
export const WALK_SPEED = WALK.speed

/** 持っているミストの香り: ミストの粒の色と、これから咲く花の色 */
const LAVENDER = { mist: new Color(1.25, 1.08, 1.6), flowers: ['#c4a8f0', '#ece6f4', '#9a6ad8', '#d9c4ee'] }
export const SCENT = { mist: LAVENDER.mist.clone(), flowers: LAVENDER.flowers }
const ORANGE = { mist: new Color(1.7, 1.2, 0.62), flowers: ['#f2b46a', '#f6e2bc', '#e48a44', '#f4cc8e'] }

/** 最初の状態へ戻す（example を開き直したとき。状態はモジュールの中にあるので残る） */
export function resetMove() {
  Object.assign(MOVE, { mode: 'sit', t: 0, yaw: SPOTS.seatYaw, stand: 0, speed: 0, phase: 0, goal: [], then: null, reach: 0, reachT: -1, held: 'lavender' })
  MOVE.pos.copy(SPOTS.seat)
  MOVE.keys.clear()
  SCENT.mist.copy(LAVENDER.mist)
  SCENT.flowers = LAVENDER.flowers
}
/** タップした画面の点（ShionActor が模型に光線を当てて行き先にする） */
export const TAP = { req: null }

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const nearSeat = () => flat(MOVE.pos, SPOTS.stand) < NEAR.seat
const nearProduct = () => MOVE.held !== 'orange' && flat(MOVE.pos, SPOTS.product) < NEAR.product
/** 歩いて動ける状態か（立ちきっていて、手を伸ばしていない） */
const free = () => MOVE.mode === 'walk' && MOVE.reachT < 0

function begin(mode) {
  MOVE.mode = mode
  MOVE.t = 0
  MOVE.from.copy(MOVE.pos)
  MOVE.fromYaw = MOVE.yaw
}

/** 立ち上がる（座っているときに歩こうとしたら、これが先） */
export const standUp = () => MOVE.mode === 'sit' && begin('rise')

function pick() {
  MOVE.reachT = 0
  MOVE.goal = []
}

/** E・画面のボタン: 座っていれば立つ、ベンチの前なら座る、商品の前なら取る */
export function interact() {
  if (MOVE.mode === 'sit')
    return void standUp()
  if (!free())
    return
  if (nearProduct())
    return pick()
  if (nearSeat()) {
    MOVE.goal = []
    begin('lower')
  }
}

/** 画面のボタンに出す言葉（何もできないときは null） */
export function promptOf() {
  if (MOVE.mode === 'sit')
    return '立つ'
  if (!free())
    return null
  if (nearProduct())
    return 'ミストを取る'
  if (nearSeat())
    return '座る'
  return null
}

/** タップした模型の点から行き先を決める: ベンチの座面なら座りに行く、電車の商品なら取りに行く、歩ける床ならそこへ */
export function goTo(hit, ground) {
  if (MOVE.mode === 'rise' || MOVE.mode === 'lower' || MOVE.reachT >= 0)
    return
  let goal = null, then = null
  if (MOVE.held !== 'orange' && hit.distanceTo(SPOTS.product) < 0.07)
    [goal, then] = [SPOTS.pick.clone(), 'pick']
  else if (hit.y > 0.3 && flat(hit, onBench(0.16, 0)) < 0.17 && Math.abs(hit.y - SPOTS.seat.y - 0.09) < 0.06)
    [goal, then] = [SPOTS.stand.clone(), 'sit']
  else if (ground.walkable(hit.x, hit.z) && hit.y < 0.34)
    goal = hit.clone()
  if (!goal)
    return
  // 座っているときは、ベンチをタップしても何もしない
  if (MOVE.mode === 'sit' && then === 'sit')
    return
  // 座っていれば、立ち上がった所から道を探す
  const from = MOVE.mode === 'sit' ? SPOTS.stand : MOVE.pos
  const way = ground.path(from.x, from.z, goal.x, goal.z)
  if (!way)
    return
  MOVE.goal = way.map((w) => new Vector3(w.x, 0, w.z))
  MOVE.then = then
  standUp()
}

const dir = new Vector3(), next = new Vector3()
/** 縁に当たったときに試す向きのずれ（ラジアン） */
const SLIDE = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2]
/** 毎フレームの動き。camYaw = カメラの向き（度。キーの前後左右を画面に合わせる） */
export function stepMove(dt, ground, camYaw, onPick, onStep) {
  const smooth = (t) => t * t * (3 - 2 * t)
  const floorAt = (p) => ground.floor(p.x, p.z) ?? p.y
  if (MOVE.mode === 'sit') {
    MOVE.pos.copy(SPOTS.seat)
    MOVE.yaw = SPOTS.seatYaw
    MOVE.stand = 0
    if (MOVE.keys.size)
      standUp()
    return
  }
  if (MOVE.mode === 'rise' || MOVE.mode === 'lower') {
    MOVE.t = Math.min(1, MOVE.t + dt / WALK.rise)
    const k = smooth(MOVE.t)
    const up = MOVE.mode === 'rise'
    const to = up ? next.copy(SPOTS.stand).setY(floorAt(SPOTS.stand)) : SPOTS.seat
    MOVE.pos.lerpVectors(MOVE.from, to, k)
    MOVE.yaw = lerpAngle(MOVE.fromYaw, up ? FACING : SPOTS.seatYaw, k)
    MOVE.stand = up ? k : 1 - k
    MOVE.speed = 0
    if (MOVE.t >= 1)
      MOVE.mode = up ? 'walk' : 'sit'
    return
  }
  // 歩く
  MOVE.stand = 1
  if (MOVE.reachT >= 0) {
    // 商品へ手を伸ばす: 向きを商品へ、途中で手に取る
    const was = MOVE.reachT
    MOVE.reachT += dt
    MOVE.reach = Math.sin(Math.PI * Math.min(1, MOVE.reachT / 0.9))
    MOVE.yaw = dampAngle(MOVE.yaw, Math.atan2(SPOTS.product.x - MOVE.pos.x, SPOTS.product.z - MOVE.pos.z), 10, dt)
    if (was < 0.45 && MOVE.reachT >= 0.45) {
      MOVE.held = 'orange'
      SCENT.mist.copy(ORANGE.mist)
      SCENT.flowers = ORANGE.flowers
      onPick()
    }
    if (MOVE.reachT >= 0.9)
      [MOVE.reachT, MOVE.reach] = [-1, 0]
    MOVE.speed = MathUtils.damp(MOVE.speed, 0, 12, dt)
    return
  }
  // 行きたい向き: キー（画面の上 = 奥）か、タップした行き先
  const a = MathUtils.degToRad(camYaw)
  let fx = 0, fz = 0
  const k = MOVE.keys
  if (k.has('KeyW') || k.has('ArrowUp'))
    [fx, fz] = [fx - Math.sin(a), fz - Math.cos(a)]
  if (k.has('KeyS') || k.has('ArrowDown'))
    [fx, fz] = [fx + Math.sin(a), fz + Math.cos(a)]
  if (k.has('KeyD') || k.has('ArrowRight'))
    [fx, fz] = [fx + Math.cos(a), fz - Math.sin(a)]
  if (k.has('KeyA') || k.has('ArrowLeft'))
    [fx, fz] = [fx - Math.cos(a), fz + Math.sin(a)]
  dir.set(fx, 0, fz)
  if (dir.lengthSq() > 0)
    [MOVE.goal, MOVE.then] = [[], null]
  else if (MOVE.goal.length) {
    const g = MOVE.goal[0]
    dir.set(g.x - MOVE.pos.x, 0, g.z - MOVE.pos.z)
    // 曲がり角まできっちり歩く（手前で次へ行くと角を削って、歩けない所に当たる）
    if (dir.length() < 0.004) {
      MOVE.goal.shift()
      if (!MOVE.goal.length) {
        const then = MOVE.then
        MOVE.then = null
        dir.set(0, 0, 0)
        if (then === 'sit')
          begin('lower')
        if (then === 'pick')
          pick()
      }
    }
  }
  const going = dir.lengthSq() > 0
  if (going)
    dir.normalize()
  MOVE.speed = MathUtils.damp(MOVE.speed, going ? WALK.speed : 0, 10, dt)
  if (going)
    MOVE.yaw = dampAngle(MOVE.yaw, Math.atan2(dir.x, dir.z), 12, dt)
  // 歩けない所には入らない: 縁に当たったら、向きを少しずつずらして縁に沿って滑る（ずらすほど遅く）
  const d = MOVE.speed * dt
  if (going && d > 0) {
    const moved = SLIDE.some((t) => {
      const c = Math.cos(t), s = Math.sin(t)
      next.set(dir.x * c + dir.z * s, 0, -dir.x * s + dir.z * c).multiplyScalar(d * c).add(MOVE.pos)
      if (!ground.walkable(next.x, next.z))
        return false
      MOVE.pos.x = next.x
      MOVE.pos.z = next.z
      return true
    })
    if (!moved)
      MOVE.goal = []
  }
  MOVE.pos.y = MathUtils.damp(MOVE.pos.y, floorAt(MOVE.pos), 20, dt)
  // 歩きの周期（1 周 = 2 歩）。半周ごとに足音
  const before = Math.floor(MOVE.phase / Math.PI)
  MOVE.phase += (MOVE.speed / (WALK.step * 2)) * Math.PI * 2 * dt
  if (Math.floor(MOVE.phase / Math.PI) !== before && MOVE.speed > WALK.speed * 0.4)
    onStep()
}

function lerpAngle(a, b, k) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a))
  return a + d * k
}
function dampAngle(a, b, l, dt) {
  return lerpAngle(a, b, 1 - Math.exp(-l * dt))
}
