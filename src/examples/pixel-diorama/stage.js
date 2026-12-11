// 場面の座標と URL の値: 見せる範囲、ベンチの基準、2 人の位置、毎フレーム書き換える点
import { Vector3 } from 'three'
import dioramaUrl from './assets/diorama.glb?url'

export const Q = new URLSearchParams(location.search)
export const num = (k, d) => (Q.has(k) ? Number(Q.get(k)) : d)

/** 背景の模型（Draco で圧縮。drei の useGLTF が解く） */
export const DIORAMA_SRC = dioramaUrl
/** 模型の単位（幅 約 1）で見せる範囲と、カメラが向く点 */
export const VIEW = { w: 1.35, h: 1.35, target: new Vector3(num('tx', 0), num('ty', 0.42), num('tz', 0)), yaw: -36, elev: 24, yawSpan: 50 }
/** 縦の画面（スマホ）: ベンチを中心に、横はこの幅まで切る */
export const PORTRAIT = { w: 0.72, target: new Vector3(0.04, 0.44, 0.06) }

/** ベンチ: 座面の左端・奥行きの中央を原点に、u = ベンチに沿って、v = 前へ、y = 座面の上。
 *  切り取った後の模型に上から光線を当てて測った値（座面 0.335、向きは x 軸から約 4°、奥行き 約 0.06、長さ 約 0.32）。
 *  cut.py の箱は別の（最初に拾った）基準のまま */
export const BENCH = { o: new Vector3(-0.108, num('seat', 0.335), 0.089), u: new Vector3(0.9975, 0, 0.07), v: new Vector3(-0.07, 0, 0.9975) }
export const onBench = (u, v, y = 0) => BENCH.o.clone().addScaledVector(BENCH.u, u).addScaledVector(BENCH.v, v).add(new Vector3(0, y, 0))
export const FACING = Math.atan2(BENCH.v.x, BENCH.v.z)
export const BENCH_MID = onBench(0.16, 0)

export const CAST = {
  purete: { at: onBench(num('pu', 0.08), num('pv', 0.0)), height: num('ph', 0.09) },
  /** yaw = 座っているとき、ベンチの向きからピュルテくんの方へ体を回す角度（ラジアン） */
  shion: { at: onBench(num('su', 0.2), num('sv', 0.0), num('sy', -0.110)), height: num('sh', 0.281), yaw: num('syaw', -0.35) },
}
export const LAMP_AT = new Vector3(0.3, 0.66, 0.1)
/** 毎フレーム書き換える点: ボトルの口（シオンの手）、ピュルテくんの頭。
 *  follow = カメラが追う点（歩いているシオン）、followK = 追う度合い（0〜1。座っていれば 0） */
export const LIVE = { nozzle: onBench(0.13, 0.05, 0.1), head: CAST.purete.at.clone().add(new Vector3(0, CAST.purete.height * 0.78, 0)), hips: new Vector3(), follow: new Vector3(), followK: 0 }
