// ピュルテくんの柔らかい体の揺れ（部品）。
// 作り: 体の表面に置いた少数の点（節。約 48 個）を、ばねで元の位置につなぎ、隣の節どうしもばねでつなぐ（CPU。1 フレームに数回の小さい刻み）。
//       節のずれを GPU へ渡し、頂点シェーダーが「近い節ほど強く」混ぜて、体の頂点を動かす（頂点は CPU で動かさない）。面の向きもずれの傾きから直す。
//       これに、指のへこみ（押した点のまわりだけ沈み、そのまわりが少し盛り上がる）を数個ぶん足す。
// 触った所に近い節が強く動き、隣へ伝わって、体ぜんたいが遅れて揺れる。薄い所（耳・手）の節は柔らかく、足もとは固い。
// 骨の動き（スキニング）の前の形（T ポーズの座標 = bind の座標）に足すので、腕を下ろしても体と腕の揺れが混ざらない。
// 参考にした考え方:
// - 簡易のソフトボディ（質点とばね。Matthias Müller "Ten Minute Physics" の質点の進め方 = 速さ → 位置の順に小さい刻みで）を、表面の少数の節だけに減らした
// - 頂点シェーダーでの局所の変形（影響点からの距離で重みを付ける。benschg/three-shader-deform、three.js の onBeforeCompile で既製の材質に足すやり方）
// - 骨に付けたばねのジグル（pixiv three-vrm の SpringBone）: このモデルには耳・腹の骨が無いので使えない。ばねの「遅れて行き過ぎる」考え方だけ使った
// - src/piece/charmMist/wobble.ts（減衰つきの 2 階のばね。あちらは体ぜんたいに 3 つの値、ここは場所ごと）
import { Vector2, Vector3, Vector4 } from 'three'

/** 節の数、隣の数、同時に出せる指のへこみの数 */
export const NODES = 48, NEAR = 4, DENTS = 6
/** 節の重みの広がり（モデルの長さ。身長 1.64）、指のへこみの半径 */
const SIGMA = 0.2, DENT_R = 0.12
/** ばね: 固有の速さ（Hz）・減衰の割合・隣とのつながりの強さ（1/秒²） */
const FREQ = 3.1, ZETA = 0.11, LINK = 70
/** 刻み（秒） */
const STEP = 1 / 240

export class PureteSoft {
  /** 揺れの強さ（外から渡す。1 = ふつう） */
  amount = 1
  rest = new Float32Array(NODES * 3)
  nrm = new Float32Array(NODES * 3)
  u = new Float32Array(NODES * 3)
  v = new Float32Array(NODES * 3)
  f = new Float32Array(NODES * 3)
  k = new Float32Array(NODES)
  give = new Float32Array(NODES)
  near = new Int16Array(NODES * NEAR)
  dents = []
  wind = { dir: new Vector3(), power: 0, until: -1, from: 0 }
  carry = 0
  /** 測定用: いちばん大きい節のずれ（モデルの長さ） */
  peak = 0
  uniforms = {
    pkP: { value: this.rest },
    pkU: { value: this.u },
    pkDentC: { value: new Float32Array(DENTS * 4) },
    pkDentV: { value: new Float32Array(DENTS * 4) },
    /** 息: xyz = ふくらみの中心、w = 量 */
    pkBreath: { value: new Float32Array([0, 0.72, 0.04, 0]) },
    /** 顔の向き: 左右・上下（ラジアン）。胸から上を、上ほど大きく回す */
    pkLook: { value: new Vector2() },
    /** 頭のてっぺんの高さ（耳を除く。体の形から測る）。顔を回す範囲・息の中心を、これとの割合で決める */
    pkHead: { value: 1.48 },
    /** 腕を上げたときに体のへこみを戻す割合: x = L（+x 側）、y = R。0〜1（pureteLimbs が腕の角度から決める） */
    pkFill: { value: new Vector2() },
  }

  /** points = 体の頂点（bind の座標。xyz の並び）、normals = 面の向き、thick = 厚み 0〜1 */
  constructor(points, normals, thick) {
    const n = points.length / 3
    // 節を選ぶ: いちばん遠い点を順に取る（耳の先・手・足の先から先に選ばれ、全体に均等に散る）
    const dist = new Float32Array(n).fill(Infinity)
    let pick = 0
    for (let i = 1; i < n; i++)
      if (points[i * 3 + 1] > points[pick * 3 + 1])
        pick = i
    for (let j = 0; j < NODES; j++) {
      const x = points[pick * 3], y = points[pick * 3 + 1], z = points[pick * 3 + 2]
      this.rest.set([x, y, z], j * 3)
      this.nrm.set([normals[pick * 3], normals[pick * 3 + 1], normals[pick * 3 + 2]], j * 3)
      // 薄い所ほど柔らかい。足もと（床に付いている）は固く、押されても動きにくい
      const foot = Math.min(1, Math.max(0, (0.22 - y) / 0.14))
      const w = 2 * Math.PI * FREQ
      this.k[j] = w * w * (0.5 + 0.5 * thick[pick]) * (1 + 5 * foot)
      this.give[j] = 1 - 0.75 * foot
      let far = -1
      for (let i = 0; i < n; i++) {
        const dx = points[i * 3] - x, dy = points[i * 3 + 1] - y, dz = points[i * 3 + 2] - z
        const d = dx * dx + dy * dy + dz * dz
        if (d < dist[i])
          dist[i] = d
        if (far < 0 || dist[i] > dist[far])
          far = i
      }
      pick = far
    }
    // 隣: 近い順に NEAR 個
    for (let i = 0; i < NODES; i++) {
      const order = Array.from({ length: NODES }, (_, j) => j).filter((j) => j !== i).sort((a, b) => this.d2(i, a) - this.d2(i, b))
      for (let m = 0; m < NEAR; m++)
        this.near[i * NEAR + m] = order[m];
    }
  }

  d2(a, b) {
    const r = this.rest
    return (r[a * 3] - r[b * 3]) ** 2 + (r[a * 3 + 1] - r[b * 3 + 1]) ** 2 + (r[a * 3 + 2] - r[b * 3 + 2]) ** 2
  }

  /** 点 p（bind の座標）のまわりの節に、向き dir の速さを足す。power = 強さ */
  kick(p, dir, speed) {
    const r = this.rest
    for (let i = 0; i < NODES; i++) {
      const d = (r[i * 3] - p.x) ** 2 + (r[i * 3 + 1] - p.y) ** 2 + (r[i * 3 + 2] - p.z) ** 2
      const w = Math.exp(-d / (2 * 0.28 * 0.28)) * speed * this.give[i]
      this.v[i * 3] += dir.x * w
      this.v[i * 3 + 1] += dir.y * w
      this.v[i * 3 + 2] += dir.z * w
    }
  }

  /** つつく・押し始める。p = 点、dir = 押す向き（体の中へ。長さ 1）、power = 強さ（1 = ふつう）。hold = 押し続ける指の番号（離すまでへこんだまま。つつくだけなら null） */
  poke(p, dir, power, time, hold = null) {
    const s = power * this.amount
    this.kick(p, dir, 1.7 * s)
    if (this.dents.length >= DENTS)
      this.dents.splice(this.dents.findIndex((d) => d.hold === null) >= 0 ? this.dents.findIndex((d) => d.hold === null) : 0, 1)
    // へこみ: 初めの速さで沈み、行き過ぎて戻る。押し続ける間は target の深さで止まる
    this.dents.push({ c: p.clone(), dir: dir.clone(), a: 0, va: 2.6 * s, target: hold === null ? 0 : 0.075 * Math.min(1.6, s), hold, born: time })
  }

  /** 押したまま動かす（なでる）: へこみが指に付いてくる。動いた速さのぶん、まわりも揺れる */
  drag(hold, p, dir) {
    const d = this.dents.find((x) => x.hold === hold)
    if (!d)
      return
    const moved = d.c.distanceTo(p)
    if (moved > 1e-4)
      this.kick(p, p.clone().sub(d.c).normalize(), Math.min(1.2, moved * 6) * this.amount)
    d.c.copy(p)
    d.dir.copy(dir)
  }

  /** 指を離す: へこみが戻る（行き過ぎて、ぷるっと揺れる） */
  release(hold) {
    for (const d of this.dents) {
      if (d.hold !== hold)
        continue
      d.hold = null
      d.target = 0
      // 戻る勢いで、まわりの節を外へ
      this.kick(d.c, d.dir.clone().negate(), 14 * d.a)
    }
  }

  /** 吹きかける: 風の向き dir（bind の座標。長さ 1）。風の当たる側の面が押され、止むと揺れて戻る */
  blow(dir, power, time, seconds = 0.5) {
    this.wind.dir.copy(dir)
    this.wind.power = power * this.amount
    this.wind.from = time
    this.wind.until = time + seconds
  }

  /** 毎フレーム: dt 秒ぶん進めて、GPU へ渡す値を書く */
  step(dt, time, breath) {
    const { u, v, f, k, near, nrm } = this
    this.carry = Math.min(0.1, this.carry + dt)
    while (this.carry >= STEP) {
      this.carry -= STEP
      f.fill(0)
      // 押し続けている指: まわりの節を押し込んだままにする
      for (const d of this.dents) {
        if (d.hold === null)
          continue
        for (let i = 0; i < NODES; i++) {
          const dd = (this.rest[i * 3] - d.c.x) ** 2 + (this.rest[i * 3 + 1] - d.c.y) ** 2 + (this.rest[i * 3 + 2] - d.c.z) ** 2
          const w = Math.exp(-dd / (2 * 0.28 * 0.28)) * 300 * d.target * this.give[i]
          f[i * 3] += d.dir.x * w
          f[i * 3 + 1] += d.dir.y * w
          f[i * 3 + 2] += d.dir.z * w
        }
      }
      if (time < this.wind.until) {
        // 風: 当たる側ほど強く。むら（場所と時間で変わる）を付ける
        const W = this.wind, ramp = Math.min(1, (time - W.from) / 0.08)
        for (let i = 0; i < NODES; i++) {
          const face = -(nrm[i * 3] * W.dir.x + nrm[i * 3 + 1] * W.dir.y + nrm[i * 3 + 2] * W.dir.z)
          const gust = 1 + 0.6 * Math.sin(time * 31 + i * 2.4)
          const w = 16 * W.power * ramp * Math.max(0.15, face) * gust * this.give[i]
          f[i * 3] += W.dir.x * w
          f[i * 3 + 1] += W.dir.y * w
          f[i * 3 + 2] += W.dir.z * w
        }
      }
      for (let i = 0; i < NODES; i++) {
        const c = 2 * ZETA * Math.sqrt(k[i])
        for (let a = 0; a < 3; a++) {
          const j = i * 3 + a
          let link = 0
          for (let m = 0; m < NEAR; m++)
            link += u[near[i * NEAR + m] * 3 + a] - u[j];
          v[j] += (-k[i] * u[j] - c * v[j] + LINK * link + f[j]) * STEP
        }
      }
      for (let j = 0; j < NODES * 3; j++)
        u[j] += v[j] * STEP;
      // 指のへこみ（1 つずつ、深さのばね）
      const wd = 2 * Math.PI * 4.6
      for (const d of this.dents) {
        d.va += (-wd * wd * (d.a - d.target) - 2 * (d.hold === null ? 0.24 : 0.5) * wd * d.va) * STEP
        d.a += d.va * STEP
      }
    }
    // 静まったへこみは片づける
    this.dents = this.dents.filter((d) => d.hold !== null || time - d.born < 0.3 || Math.abs(d.a) > 0.0006 || Math.abs(d.va) > 0.01)
    const C = this.uniforms.pkDentC.value, V = this.uniforms.pkDentV.value
    C.fill(0)
    V.fill(0)
    this.dents.forEach((d, i) => {
      C.set([d.c.x, d.c.y, d.c.z, DENT_R], i * 4)
      V.set([d.dir.x * d.a, d.dir.y * d.a, d.dir.z * d.a, 0], i * 4)
    })
    for (let i = this.dents.length; i < DENTS; i++)
      C[i * 4 + 3] = 1;
    this.uniforms.pkBreath.value[3] = breath
    let peak = 0
    for (let j = 0; j < NODES * 3; j++)
      peak = Math.max(peak, Math.abs(u[j]));
    this.peak = peak
  }
}

const GLSL = /* glsl */ `
uniform vec3 pkP[${NODES}]; uniform vec3 pkU[${NODES}]; uniform vec4 pkDentC[${DENTS}]; uniform vec4 pkDentV[${DENTS}]; uniform vec4 pkBreath; uniform vec2 pkLook; uniform float pkHead;
uniform mat4 pkM; uniform mat4 pkMi; uniform float pkLid; uniform vec3 pkC; uniform vec4 pkA; uniform vec2 pkFill;
// モデルの座標（bind）の点 → その点のずれ
vec3 pkField(vec3 p) {
  vec3 s = vec3(0.0); float w = 0.0;
  for (int i = 0; i < ${NODES}; i++) { vec3 d = p - pkP[i]; float f = exp(-dot(d, d) * ${(1 / (2 * SIGMA * SIGMA)).toFixed(3)}); s += f * pkU[i]; w += f; }
  vec3 D = s / max(w, 0.2);
  // 指のへこみ: 中心は沈み、そのまわりは少し盛り上がる（中身は減らない）
  for (int j = 0; j < ${DENTS}; j++) { vec3 d = p - pkDentC[j].xyz; float q = dot(d, d) / (pkDentC[j].w * pkDentC[j].w); D += pkDentV[j].xyz * exp(-q) * (1.0 - 0.55 * q); }
  // 息: 胸とお腹が、中心から外へふくらむ
  vec3 b = p - pkBreath.xyz;
  D += vec3(b.x, b.y * 0.35, b.z) * pkBreath.w * exp(-dot(b, b) * 3.2);
  return D;
}
// 顔の向き: 胸から上を、上ほど大きく回す（左右 = 縦の軸、上下 = 横の軸。お腹の高さの点を中心に）。体・目・鼻・まぶたに同じ式を掛けるので、ずれない
vec3 pkTurn(vec3 p) {
  float k = smoothstep(0.34 * pkHead, 0.88 * pkHead, p.y);
  float a = pkLook.x * k, b = -pkLook.y * k;
  vec3 d = p - vec3(0.0, 0.54 * pkHead, 0.0);
  d = vec3(d.x * cos(a) + d.z * sin(a), d.y, -d.x * sin(a) + d.z * cos(a));
  d = vec3(d.x, d.y * cos(b) - d.z * sin(b), d.y * sin(b) + d.z * cos(b));
  return d + vec3(0.0, 0.54 * pkHead, 0.0);
}
// 横の軸（中心 c を通る）のまわりに a だけ回す（まぶた）
vec3 pkHinge(vec3 p, vec3 c, float a) {
  vec3 d = p - c;
  return vec3(p.x, c.y + d.y * cos(a) - d.z * sin(a), c.z + d.y * sin(a) + d.z * cos(a));
}
`

/** 材質の頂点に、形の直し（warp）・顔の向き・体の揺れを足す（スキニングの前、モデルの座標 = bind の座標で）。面の向きも、動かしたあとの形から作り直す。
 * toModel = その部品の形の座標 → モデルの座標（glb では、目・まぶた・鼻は部品ごとの座標で骨に付いている。体はモデルの座標そのまま）。
 * lite = 面の向きの作り直しを顔の向きだけで済ませる（揺れの場を 3 回計算しない。毛の層用。位置は全部動かす）。
 * warp = GLSL の式の中身（vec3 p（モデルの座標）→ 直した点を return。pkLid = まぶたの角、pkC = その部品の形の中心（モデルの座標。読み込んだ形から測る）、pkA = その部品の置き先（xyz。読み込んだ体の面から決める）と倍率（w）、pkHinge が使える）。kind = 部品の名前（プログラムの見分け用） */
export function addSoft(m, soft, o) {
  // fill = 体: 腕の下のへこみ（腕を下ろすと腕のふくらみで隠れる）を、腕を上げた分だけ元の面へ戻す。
  //   glb の属性 _PK_FILL（戻す量）・_PK_FILLN（戻した面の向き）。作り方 sinn-purete の scripts/assets/purete-sheet/arm_shoulder.py
  const fill = o.fill ? ' + _pk_fill * pkFillW()' : ''
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey?.bind(m)
  const own = { pkM: { value: o.toModel }, pkMi: { value: o.toModel.clone().invert() }, pkLid: o.lid ?? { value: 0 }, pkC: { value: o.center ?? new Vector3() }, pkA: { value: o.target ?? new Vector4(0, 0, 0, 1) } }
  m.onBeforeCompile = (shader, renderer) => {
    prev?.call(m, shader, renderer)
    Object.assign(shader.uniforms, soft.uniforms, own)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GLSL}
    vec3 pkWarp(vec3 p) { ${o.warp ?? 'return p;'} }
    vec3 pkMove(vec3 p) { vec3 w = pkWarp(p); return pkTurn(w) + pkField(w); }
    vec3 pkMoveN(vec3 p) { ${o.lite ? 'return pkTurn(pkWarp(p));' : 'return pkMove(p);'} }
    ${o.fill ? 'attribute vec3 _pk_fill; attribute vec3 _pk_filln; float pkFillW() { return position.x > 0.0 ? pkFill.x : pkFill.y; }' : ''}`)
      .replace('#include <skinning_vertex>', 
    /* glsl */ `#ifdef USE_SKINNING
      vec4 skinVertex = bindMatrix * vec4( transformed${fill}, 1.0 );
      skinVertex.xyz = ( pkMi * vec4( pkMove( ( pkM * skinVertex ).xyz ), 1.0 ) ).xyz;
      vec4 skinned = vec4( 0.0 );
      skinned += boneMatX * skinVertex * skinWeight.x;
      skinned += boneMatY * skinVertex * skinWeight.y;
      skinned += boneMatZ * skinVertex * skinWeight.z;
      skinned += boneMatW * skinVertex * skinWeight.w;
      transformed = ( bindMatrixInverse * skinned ).xyz;
    #endif`)
      .replace('#include <beginnormal_vertex>', 
    /* glsl */ `#include <beginnormal_vertex>
    #ifdef USE_SKINNING
    {
      // 面の向き: 面に沿った 2 つの向きへ少しずらした点も動かし、動かしたあとの 3 点から作り直す
      vec3 pB = ( pkM * bindMatrix * vec4( position${fill}, 1.0 ) ).xyz;
      vec3 nB = normalize( mat3( pkM ) * mat3( bindMatrix ) * ${o.fill ? 'normalize( mix( objectNormal, dot( _pk_filln, _pk_filln ) > 0.25 ? _pk_filln : objectNormal, pkFillW() ) )' : 'objectNormal'} );
      vec3 tB = normalize( cross( nB, abs( nB.y ) < 0.9 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 ) ) ), bB = cross( nB, tB );
      vec3 P0 = pkMoveN( pB );
      vec3 nNew = cross( pkMoveN( pB + 0.012 * tB ) - P0, pkMoveN( pB + 0.012 * bB ) - P0 );
      nB = dot( nNew, nNew ) > 1e-12 ? normalize( nNew ) : nB;
      objectNormal = normalize( mat3( bindMatrixInverse ) * mat3( pkMi ) * nB );
    }
    #endif`)
  }
  m.customProgramCacheKey = () => (key ? key() : m.type) + '-pkSoft-' + o.kind
  return m
}
