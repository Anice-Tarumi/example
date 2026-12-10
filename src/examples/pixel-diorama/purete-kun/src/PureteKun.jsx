import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { AnimationMixer, Matrix4, MeshStandardMaterial, Quaternion, Raycaster, Triangle, Vector2, Vector3, Vector4, SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { EYE_R0, SNS_ARM, eyeMaterial, FACES, lidMaterial, noseMaterial } from './pureteFace'
import { JELLY, pureteJelly } from './pureteJelly'
import { pureteMatte } from './pureteMatte'
import { FUR, furLayer, furMask } from './pureteFur'
import { makeLimbs } from './pureteLimbs'
import { makeMouth, MOUTH } from './pureteMouth'
import { shapeOf } from './pureteShape'
import { addSoft, PureteSoft } from './pureteSoft'

/** 元の glb（idle.glb）の身長。足もとが原点、正面は +z。今の形の身長は読み込んだ形から測る（height を渡したときの倍率はそれを使う） */
export const PURETE_HEIGHT = 1.644
/** 部品の時計。override に秒を入れると、その時刻になる（撮影用）。ふだんは null = 実時間 */
export const pureteClock = { override: null }

/** 本採用の形（2026-12-08。初めの素材。正式な見た目は毛と組み合わせる = look "fur"）: 依頼主が 3 面図から Tripo で作った v2 を、形を変えずに骨・目・動きを付けたもの（部品の名前は 3 面図の形と同じ。身長 約 1.75）。作り方 sinn-purete の scripts/assets/purete-sheet/README.md の「v2」。
 * glb はこのパッケージの assets/ にある（Vite・webpack 5 は new URL(…, import.meta.url) の先のファイルを書き出しに含める） */
export const PURETE_V2_SRC = new URL('../assets/purete-kun-v2.glb', import.meta.url).href
/** 腕: ふだんの向き（モデルの座標。真下から外へ out、少し前）。glb は腕が水平に上がったままなので、鎖骨と肩の骨の回転を重ねて直す（collar = 鎖骨で回す割合） */
const ARM = { out: (78 * Math.PI) / 180, front: 0.12, collar: 0.1 }
/** 体の色を上から下へ変える高さの範囲（身長との割合。low より下 = 下の色、high より上 = 上の色） */
const GRAD = { low: 0.2, high: 0.56 }
/** 動きの切り替えにかける時間（秒） */
const FADE = 0.3
/** 顔と目がカーソルを追う量（ラジアン）: 顔の左右・上下（胸から上を、上ほど大きく回す）、瞳の左右・上下。追う速さ（1/秒）。
 * 横を見る分は顔を大きめに回して受け持つ（瞳だけで受けると、鼻の側の黒目が体に埋まる） */
const LOOK = { yaw: 0.4, pitch: 0.18, eyeX: 0.3, eyeY: 0.24, follow: 5, restAfter: 2.5 }
/** 息: 周期（秒）と量 */
const BREATH = { period: 3.6, amount: 0.022 }

const q1 = new Quaternion(), v1 = new Vector3(), v3 = new Vector3()
/** 決まった乱数（まばたきの間隔。撮影で毎回同じになるように） */
const rand = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** 使い回せるピュルテくん（ゼリー）。社内の骨入りモデル（public/assets/purete-kun/purete-kun-sns.glb）に、ゼリーの材質・腕の直し・息・まばたき・目と顔の追い・触ったときの揺れを付けた部品 */
export const PureteKun = forwardRef(function PureteKun({ position = [0, 0, 0], rotationY = 0, height, color, colorLow, face: faceProp, look = 'fur', src = PURETE_V2_SRC, clip = 'idle', mouth = 'neutral', wobble = 1, touchable = true, follow = true, armsDown = 1, wave = false, ears = true, backLight, onPoke }, ref) {
  const gltf = useLoader(GLTFLoader, src)
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const root = useRef(null)

  const kit = useMemo(() => {
    // 組み立ての時間（実機の重さの表示 ?stats=1 が読む）
    performance.mark('purete-build-start')
    const model = cloneSkinned(gltf.scene)
    let body = null
    const parts = []
    // 毛の層用の粗い体（BodyFur。体と同じ頂点・骨の重みで三角形だけ間引いたもの）。無い glb は体の網をそのまま使う
    let furGeo = null
    model.traverse((o) => {
      // 余計な球（書き出しで混ざった物）は隠す
      if (o.name.startsWith('Icosphere'))
        o.visible = false
      const m = o
      if (!m.isSkinnedMesh)
        return
      if (m.name.startsWith('BodyFur')) {
        furGeo = m.geometry
        m.visible = false
        return
      }
      // 部品の見分け: 名前（Body・Eye_L/R・UpperEyelid_L/R・LowerEyelid_L/R・Nose。親の組の名前も見る）。無ければ材質の名前
      const name = m.name + ' ' + (m.parent?.name ?? '')
      const kind = /UpperEyelid/.test(name) ? 'LidUp' : /LowerEyelid/.test(name) ? 'LidLow' : /Eye/.test(name) ? 'Eye' : /Nose/.test(name) ? 'Nose' : /Mouth/.test(name) ? 'Mouth' : /Body/.test(name) ? 'Body' : m.material.name
      if (kind === 'Body')
        body = m
      parts.push({ mesh: m, kind })
      m.frustumCulled = false
      m.castShadow = true
    })
    const b = body
    if (!b)
      throw new Error('purete-kun: Body が無い')
    // 顔の種類: 渡されなければ glb で決める（まぶたの形が無い = 3 面図の形）
    const face = faceProp ?? (parts.some((p) => p.kind === 'LidUp') ? 'sns' : 'sheet')
    const F = FACES[face]
    const shape = shapeOf(b, F.solid)
    const soft = new PureteSoft(shape.points, shape.normals, shape.thick)
    const lid = { value: F.lid.open }
    const jelly = pureteJelly()
    // 毛を短くする所（目・鼻・口）: 部品を読んだあとで測って入れる
    const mask = furMask()
    // 形の値から作る口（3 面図の顔のとき）
    let mouthKit = null
    const eye = eyeMaterial(face)
    const lidMat = lidMaterial()
    const made = { Body: () => (look === 'matte' ? pureteMatte(jelly.jelly) : look === 'fur' ? furLayer(jelly.jelly, mask, 0) : jelly), Eye: () => eye, LidUp: () => lidMat, LidLow: () => lidMat, Nose: noseMaterial, Mouth: noseMaterial }
    // 部品ごとに、形の座標 → モデルの座標の行列を渡す（目・まぶたは左右で違うので、材質も部品ごとに 1 つずつ）
    model.updateMatrixWorld(true)
    const toRoot = new Matrix4().copy(model.matrixWorld).invert()
    const mats = [], lids = []
    // 体の前の面の奥行き（その左右・高さの近くの頂点のいちばん前）。目・鼻を面に合わせて置く
    const frontZ = (x, y) => {
      let z = -Infinity
      const P = shape.points
      for (let i = 0; i < P.length; i += 3)
        if (Math.abs(P[i] - x) < 0.05 && Math.abs(P[i + 1] - y) < 0.05 && P[i + 2] > z)
          z = P[i + 2]
      return Number.isFinite(z) ? z : 0.3
    }
    // 頭のてっぺん（体のまん中の列のいちばん上。耳は左右にあるので入らない）と、ある高さの顔の半分の幅（前の面だけ。腕は入れない）
    let headTop = 0, tall = 0
    for (let i = 0; i < shape.points.length; i += 3) {
      tall = Math.max(tall, shape.points[i + 1])
      if (Math.abs(shape.points[i]) < 0.1)
        headTop = Math.max(headTop, shape.points[i + 1])
    }
    const halfWide = (y) => {
      let w = 0
      const P = shape.points
      for (let i = 0; i < P.length; i += 3)
        if (Math.abs(P[i + 1] - y) < 0.03 && P[i + 2] > 0.1 && Math.abs(P[i]) > w)
          w = Math.abs(P[i])
      return w || 0.4
    }
    soft.uniforms.pkHead.value = headTop
    soft.uniforms.pkBreath.value[1] = 0.5 * headTop
    const place = F.place
    const eyeY = place ? headTop * place.eye.high : 0, eyeX = place ? halfWide(eyeY) * place.eye.wide : 0, noseY = place ? headTop * place.nose.high : 0
    const eyeAt = place ? new Vector4(eyeX, eyeY, frontZ(eyeX, eyeY) - place.eye.embed, place.eye.r / EYE_R0) : new Vector4(0, 0, 0, 1)
    const noseAt = place ? new Vector4(0, noseY, frontZ(0, noseY) + place.nose.out, 1) : new Vector4(0, 0, 0, 1)
    // 腕の軸（腕の先の頂点の平均の高さ・前後）と付け根
    let tipX = 0
    for (let i = 0; i < shape.points.length; i += 3)
      tipX = Math.max(tipX, Math.abs(shape.points[i]));
    let ay = 0, az = 0, an = 0
    for (let i = 0; i < shape.points.length; i += 3)
      if (Math.abs(shape.points[i]) > tipX - 0.08)
        (ay += shape.points[i + 1]), (az += shape.points[i + 2]), an++
    const armAt = new Vector4(tipX - SNS_ARM.root, ay / Math.max(1, an), az / Math.max(1, an), place ? SNS_ARM.grow : 0)
    const socket = place ? new Vector4(eyeAt.x, eyeAt.y, eyeAt.z, place.eye.r) : new Vector4(0, 0, 0, 0)
    // 目の中心（モデルの座標。置き直さない顔は glb の目の形から測る）
    const eyeMid = new Vector3(), eyeLocal = []
    for (const p of parts) {
      if (!made[p.kind])
        continue
      const base = made[p.kind]()
      const mat = p.kind === 'Body' || p.kind === 'Nose' || p.kind === 'Mouth' ? base : base.clone()
      if (p.kind === 'Eye')
        mat.onBeforeCompile = base.onBeforeCompile
      if (p.kind === 'Eye')
        mat.customProgramCacheKey = base.customProgramCacheKey
      const toModel = new Matrix4().multiplyMatrices(toRoot, p.mesh.matrixWorld).multiply(new Matrix4().copy(p.mesh.bindMatrix).invert())
      // 部品の形の中心（モデルの座標）: 形から測る（目・鼻の置き直しの基準。素材が差し替わっても合う）
      if (!p.mesh.geometry.boundingBox)
        p.mesh.geometry.computeBoundingBox()
      const local = p.mesh.geometry.boundingBox.getCenter(new Vector3())
      // 目の球の中心（形の座標）: 瞳を描く基準
      if (p.kind === 'Eye')
        eyeLocal.push(local.clone())
      const center = local.clone().applyMatrix4(p.mesh.bindMatrix).applyMatrix4(toModel)
      if (p.kind === 'Eye')
        eyeMid.set(Math.abs(center.x), center.y, center.z)
      const softOpt = { kind: `${face}-${p.kind}`, toModel, lid, center, target: p.kind === 'Eye' ? eyeAt : p.kind === 'Body' ? armAt : noseAt, warp: F.warp[p.kind], fill: p.kind === 'Body' && !!p.mesh.geometry.getAttribute('_pk_fill') }
      p.mesh.material = addSoft(mat, soft, softOpt)
      mats.push(mat)
      // 毛: 体と同じ網・同じ骨で、外へ膨らませた層を重ねる（内から外の順に描く。影は落とさない = 影の描画を増やさない）
      if (p.kind === 'Body' && look === 'fur') {
        for (let i = 1; i <= FUR.shells; i++) {
          const sm = new SkinnedMesh(furGeo ?? p.mesh.geometry, addSoft(furLayer(jelly.jelly, mask, i / FUR.shells), soft, { ...softOpt, kind: `${face}-Body-fur`, lite: true }))
          sm.bind(p.mesh.skeleton, p.mesh.bindMatrix)
          sm.position.copy(p.mesh.position)
          sm.quaternion.copy(p.mesh.quaternion)
          sm.scale.copy(p.mesh.scale)
          sm.renderOrder = i
          sm.frustumCulled = false
          sm.receiveShadow = p.mesh.receiveShadow
          p.mesh.parent?.add(sm)
          mats.push(sm.material)
        }
      }
      // 毛を短くする所: 目・鼻・口の中心と大きさ（モデルの座標）
      if (p.kind === 'Eye' || p.kind === 'Nose' || p.kind === 'Mouth') {
        const size = p.mesh.geometry.boundingBox.getSize(new Vector3()).multiply(new Vector3().setFromMatrixScale(toModel).multiply(new Vector3().setFromMatrixScale(p.mesh.bindMatrix)))
        // 鼻は体の奥まで埋まっているので、正面から見た縦横の大きさだけで決める
        const r = (p.kind === 'Nose' ? Math.max(size.x, size.y) : Math.max(size.x, size.y, size.z)) / 2
        const slot = p.kind === 'Eye' ? mask.eye : p.kind === 'Nose' ? mask.nose : mask.mouth
        slot.value.set(p.kind === 'Eye' ? Math.abs(center.x) : center.x, center.y, center.z, r)
      }
      if (p.kind === 'LidUp' || p.kind === 'LidLow')
        lids.push({ mesh: p.mesh, lower: p.kind === 'LidLow' })
      // 口（3 面図の顔）: glb の口の形の代わりに、形の値から作る線と口の中に差し替える（表情で形を変える。pureteMouth.ts）
      if (p.kind === 'Mouth' && face === 'sheet') {
        const toMesh = new Matrix4().multiplyMatrices(toModel, p.mesh.bindMatrix), pos = p.mesh.geometry.attributes.position
        let top = -Infinity, bottom = Infinity, half = 0
        for (let i = 0; i < pos.count; i++) {
          v1.fromBufferAttribute(pos, i).applyMatrix4(toMesh)
          ;(top = Math.max(top, v1.y)), (bottom = Math.min(bottom, v1.y)), (half = Math.max(half, Math.abs(v1.x - center.x)))
        }
        const made = makeMouth(shape.points, { cx: center.x, top, bottom, half }, toMesh.clone().invert(), p.mesh.geometry.attributes.skinIndex.getX(0))
        p.mesh.geometry = made.line
        // 口の中は半透明の組で描く（不透明だと、ゼリーの透けの絵に入って、まわりに口の中の色がずれて映る）。不透明度は 1 のまま、奥行きは書く
        const inMat = new MeshStandardMaterial({ color: MOUTH.inside, roughness: 0.65, metalness: 0, transparent: true })
        const inner = new SkinnedMesh(made.inside, addSoft(inMat, soft, { ...softOpt, kind: `${face}-MouthIn` }))
        inner.bind(p.mesh.skeleton, p.mesh.bindMatrix)
        inner.position.copy(p.mesh.position)
        inner.quaternion.copy(p.mesh.quaternion)
        inner.scale.copy(p.mesh.scale)
        inner.frustumCulled = false
        p.mesh.parent?.add(inner)
        mats.push(inMat)
        mouthKit = { ...made, inner, z: center.z }
      }
    }
    // 目の球の中心（形の座標）: 瞳を描く基準。正面が +z の形は左右で中心が違うので、左右の平均を x の符号で分けて使う
    if (eyeLocal.length) {
      if (F.eye.front === 'z')
        eye.eye.eCenter.value.set(eyeLocal.reduce((a, c) => a + Math.abs(c.x), 0) / eyeLocal.length, eyeLocal[0].y, eyeLocal[0].z)
      else
        eye.eye.eCenter.value.copy(eyeLocal[eyeLocal.length - 1])
    }
    if (place)
      eyeMid.set(eyeAt.x, eyeAt.y, eyeAt.z)
    // 耳（+x の側。頭のてっぺんより上の頂点の平均）・顔の前の面（目の高さ）
    const ear = new Vector3()
    let en = 0, wide = 0
    for (let i = 0; i < shape.points.length; i += 3) {
      wide = Math.max(wide, Math.abs(shape.points[i]) * 2)
      if (shape.points[i] > 0 && shape.points[i + 1] > headTop + 0.01)
        (ear.x += shape.points[i]), (ear.y += shape.points[i + 1]), (ear.z += shape.points[i + 2]), en++
    }
    ear.multiplyScalar(1 / Math.max(1, en))
    const faceAt = { y: eyeMid.y || 0.78 * headTop, half: halfWide(eyeMid.y || 0.78 * headTop), z: frontZ(0, eyeMid.y || 0.78 * headTop) }
    const measure = { tall, headTop, wide, eyeY: faceAt.y, ear: ear.toArray(), frontZ }
    const mixer = new AnimationMixer(model)
    // 動き: 名前で探す（idle・walk）。無ければ 1 つ目（元の idle.glb は "animation_0" だけ）
    const actions = {}
    for (const name of ['idle', 'walk']) {
      const a = gltf.animations.find((c) => c.name === name) ?? gltf.animations[0]
      if (a)
        actions[name] = mixer.clipAction(a)
    }
    // 腕を下ろす回転: 読み込んだままの姿勢（腕は水平）で 1 回だけ求める。回す量を鎖骨と肩に分ける（肩だけで回すと、付け根の面がつぶれる）。
    // 骨の回転に重ねるだけなので、体の揺れ・歩きの動きはそのまま腕に伝わる
    const bone = (name) => model.getObjectByName(name)
    const arms = (F.arms ? ['L', 'R'] : []).flatMap((s) => {
      const sh = bone(`${s}_BD_NB_Shoulder_jnt`), el = bone(`${s}_BD_NB_Forearm_Twist_01_jnt`), co = bone(`${s}_BD_Collar_jnt`)
      if (!sh || !el || !co || !sh.parent || !co.parent)
        return []
      const rest = sh.quaternion.clone(), coRest = co.quaternion.clone(), along = el.position.clone().normalize()
      const want = new Vector3(Math.sin(ARM.out) * (s === 'L' ? 1 : -1), -Math.cos(ARM.out), ARM.front).normalize().applyQuaternion(model.getWorldQuaternion(new Quaternion()))
      const qc = co.parent.getWorldQuaternion(new Quaternion()), qp = sh.parent.getWorldQuaternion(new Quaternion())
      const cur = along.clone().applyQuaternion(qp.clone().multiply(rest))
      const part = new Quaternion().slerp(new Quaternion().setFromUnitVectors(cur, want), ARM.collar)
      // 骨の回転 = 親の回転の逆 × 直す回転 × 親の回転 × 元の回転
      const coDown = qc.clone().invert().multiply(part).multiply(qc).multiply(coRest)
      const qp2 = part.clone().multiply(qp)
      const turn = new Quaternion().setFromUnitVectors(along.clone().applyQuaternion(qp2.clone().multiply(rest)), want)
      const shDown = qp2.clone().invert().multiply(turn).multiply(qp2).multiply(rest)
      return [{ sh, co, rest, coRest, shDown, coDown }]
    })
    // 指の当たり判定用: 三角形の並び（BodyFur があれば粗い方。頂点の番号は体と同じ）と、使う頂点の番号・骨で動かしたあとの位置を入れる場所
    const hitIdx = (furGeo ?? b.geometry).index?.array
    const hit = { idx: hitIdx, used: Uint32Array.from(new Set(Array.from(hitIdx))), world: new Float32Array(b.geometry.attributes.position.count * 3) }
    // 腕と耳の骨（足した骨が無い glb では null = 動かさない）
    const limbs = makeLimbs(b)
    performance.measure('purete-build', 'purete-build-start')
    return { model, body: b, shape, soft, lid, lids, socket, tall, headTop, faceAt, measure, jelly, eye, mats, mixer, actions, arms, limbs, F, hit, mask, mouth: mouthKit, geos: mouthKit ? [mouthKit.line, mouthKit.inside] : [] }
  }, [gltf, faceProp, look])

  useEffect(() => () => [...kit.mats, ...kit.geos].forEach((m) => m.dispose()), [kit])
  useEffect(() => {
    kit.jelly.setColor(color ?? kit.F.color?.[0] ?? JELLY.color, colorLow ?? (color ? undefined : kit.F.color?.[1]))
    // 色が変わる高さの範囲: 読み込んだ形の身長との割合（3 面図: お腹の下が青紫、胸から上が紫）
    kit.jelly.jelly.jGrad.value.set(GRAD.low * kit.tall, GRAD.high * kit.tall)
    // SNS の顔: まぶた（目の球に塗る）は体の色。目のまわりの体に薄い影
    kit.eye.eye.eLidCol.value.copy(kit.jelly.jelly.jThick.value).lerp(kit.jelly.jelly.jThin.value, 0.15)
    kit.jelly.jelly.jSocket.value.copy(kit.socket)
  }, [kit, color, colorLow])
  // 動きの切り替え: 0.3 秒で混ぜる
  const playing = useRef(null)
  useEffect(() => {
    const next = kit.actions[clip] ?? kit.actions.idle, prev = playing.current
    if (!next || prev === next)
      return
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play()
    if (prev && prev.getMixer() === kit.mixer)
      prev.crossFadeTo(next, FADE, false)
    playing.current = next
  }, [kit, clip])
  useEffect(() => void (kit.soft.amount = wobble), [kit, wobble])
  useEffect(() => {
    kit.jelly.jelly.jBackDir.value.set(...(backLight?.dir ?? [0, 0, -1])).normalize()
    kit.jelly.jelly.jBackCol.value.set(backLight?.color ?? '#000000').multiplyScalar(backLight?.intensity ?? 0)
  }, [kit, backLight])

  const now = useRef(0)
  const pointer = useRef({ x: 0, y: 0, at: -100, has: false })
  const lookNow = useRef({ yaw: 0, pitch: 0 })
  const blink = useRef({ next: 1.6, n: 0, start: -10, squeeze: -10 })
  // 口のいまの形（表情へ向けてなめらかに寄せる）。最初は渡された形そのもの。last = 最後に作った形（変わらなければ作り直さない）
  const mouthNow = useRef({ ...MOUTH.shapes[mouth] })
  const mouthLast = useRef('')

  /** bind の座標の点・押す向きで、つつく */
  const pokeAt = (p, dir, power, hold) => {
    kit.soft.poke(p, dir, power, now.current, hold)
    // 顔の近くを強くつつかれると、目をつぶる
    if (power > 1.1 && p.y > 0.66 * kit.headTop && p.y < 1.02 * kit.headTop && Math.abs(p.x) < kit.faceAt.half && p.z > 0.4 * kit.faceAt.z)
      blink.current.squeeze = now.current
  }

  useImperativeHandle(ref, () => ({
    poke: (point, power = 1) => {
      const g = root.current
      if (!g)
        return
      // 世界の点 → モデルの座標 → 一番近い頂点（bind の座標。腕は T ポーズの位置で探すので、下ろした腕の先では少しずれる）
      const p = g.worldToLocal(v1.copy(point)), P = kit.shape.points, N = kit.shape.normals
      let best = 0, bd = Infinity
      for (let i = 0; i < P.length; i += 3) {
        const d = (P[i] - p.x) ** 2 + (P[i + 1] - p.y) ** 2 + (P[i + 2] - p.z) ** 2
        if (d < bd)
          (bd = d), (best = i)
      }
      pokeAt(new Vector3(P[best], P[best + 1], P[best + 2]), new Vector3(-N[best], -N[best + 1], -N[best + 2]), power, null)
    },
    blow: (dir, power = 1) => {
      const g = root.current
      if (!g)
        return
      kit.soft.blow(v1.copy(dir).applyQuaternion(g.getWorldQuaternion(q1).invert()).normalize().clone(), power, now.current)
    },
    twitch: (side, power = 1) => {
      for (const s of side ? [side] : ['L', 'R'])
        kit.limbs?.twitch(s, power);
    },
    soft: kit.soft,
    shape: kit.measure,
  }))

  // ポインタ: 押した所を体に当てて調べ（骨で動いたあとの形で）、bind の座標の点へ直して、つつく。押している間は指に付いてくる。離すと戻る
  useEffect(() => {
    const el = gl.domElement, ray = new Raycaster(), ndc = new Vector2(), tri = new Triangle(), bary = new Vector3(), ta = new Vector3(), tb = new Vector3(), tc = new Vector3(), tp = new Vector3()
    // 体に当てる: three.js の骨付きの網の当たり判定は三角形ごとに 3 頂点の骨の動きを計算し直す（8 万三角形で 24 万回。スマホでは 1 回数百 ms）。
    // ここでは使う頂点を 1 回ずつだけ動かし、粗い三角形の並び（BodyFur）で調べる
    const hitBody = () => {
      const B = kit.body, { idx, used, world: W } = kit.hit
      for (let k = 0; k < used.length; k++) {
        const i = used[k]
        B.getVertexPosition(i, v1).applyMatrix4(B.matrixWorld)
        W[i * 3] = v1.x, W[i * 3 + 1] = v1.y, W[i * 3 + 2] = v1.z
      }
      let best = Infinity, face = null
      const point = new Vector3()
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t], b = idx[t + 1], c = idx[t + 2]
        ta.fromArray(W, a * 3), tb.fromArray(W, b * 3), tc.fromArray(W, c * 3)
        if (!ray.ray.intersectTriangle(ta, tb, tc, false, tp))
          continue
        const d = tp.distanceToSquared(ray.ray.origin)
        if (d < best)
          (best = d), (face = [a, b, c]), point.copy(tp)
      }
      return face ? { face: { a: face[0], b: face[1], c: face[2] }, point } : null
    }
    const trail = []
    const queued = new Map()
    let frame = 0
    const flush = () => {
      frame = 0
      queued.forEach((e, id) => {
        if (!held.has(id))
          return
        const h = find(e)
        if (h)
          kit.soft.drag(id, h.p, h.dir)
      })
      queued.clear()
    }
    const held = new Set()
    let lastTap = -10
    const find = (e) => {
      const g = root.current
      if (!g)
        return null
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2)
      ray.setFromCamera(ndc, camera)
      const hit = hitBody()
      if (!hit)
        return null
      const { a, b, c } = hit.face, P = kit.shape.points, N = kit.shape.normals
      kit.body.getVertexPosition(a, tri.a).applyMatrix4(kit.body.matrixWorld)
      kit.body.getVertexPosition(b, tri.b).applyMatrix4(kit.body.matrixWorld)
      kit.body.getVertexPosition(c, tri.c).applyMatrix4(kit.body.matrixWorld)
      tri.getBarycoord(hit.point, bary)
      const mix = (A) => new Vector3(A[a * 3] * bary.x + A[b * 3] * bary.y + A[c * 3] * bary.z, A[a * 3 + 1] * bary.x + A[b * 3 + 1] * bary.y + A[c * 3 + 1] * bary.z, A[a * 3 + 2] * bary.x + A[b * 3 + 2] * bary.y + A[c * 3 + 2] * bary.z)
      // 押す向き: 面の中へ（6 割）+ 指の進む向き（4 割。モデルの座標へ直す）
      const push = v3.copy(ray.ray.direction).applyQuaternion(g.getWorldQuaternion(q1).invert())
      const dir = mix(N).normalize().multiplyScalar(-0.6).addScaledVector(push, 0.4).normalize()
      return { p: mix(P), dir, world: hit.point.clone() }
    }
    const move = (e) => {
      const r = el.getBoundingClientRect()
      pointer.current = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.top) / r.height) * 2, at: now.current, has: true }
      trail.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
      while (trail.length > 12)
        trail.shift()
      if (!held.has(e.pointerId))
        return
      // 指の動きは 1 コマに何回も来る（スマホは 1 秒に 60〜120 回）。当たり判定は次のコマで 1 回だけ（最後の位置で）
      queued.set(e.pointerId, e)
      if (!frame)
        frame = requestAnimationFrame(flush)
    }
    const down = (e) => {
      move(e)
      if (!touchable)
        return
      const h = find(e)
      if (!h)
        return
      // 強さ: 押す直前の 0.12 秒の指・カーソルの速さ（速いほど強い）。続けて押す（0.3 秒以内）と少し強い
      const old = trail.find((s) => e.timeStamp - s.t <= 120) ?? { x: e.clientX, y: e.clientY, t: e.timeStamp }
      const speed = Math.hypot(e.clientX - old.x, e.clientY - old.y) / 0.12 / el.getBoundingClientRect().height
      const power = Math.min(2.2, 0.75 + speed * 0.45 + (e.timeStamp - lastTap < 300 ? 0.25 : 0))
      lastTap = e.timeStamp
      held.add(e.pointerId)
      pokeAt(h.p, h.dir, power, e.pointerId)
      onPoke?.(h.world, power)
    }
    const up = (e) => {
      if (!held.delete(e.pointerId))
        return
      kit.soft.release(e.pointerId)
    }
    window.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      held.forEach((id) => kit.soft.release(id))
      cancelAnimationFrame(frame)
    }
    // pokeAt は毎回作り直す関数。入れると押すたびに受け付けを付け直すので外す（中で使う値は kit・camera など、ここに並べたもの）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, camera, kit, touchable, onPoke])

  const last = useRef(0)
  useFrame(({ clock }) => {
    const t = pureteClock.override ?? clock.elapsedTime
    const dt = Math.min(0.1, Math.max(0, t - last.current))
    last.current = now.current = t
    const g = root.current
    if (!g)
      return
    kit.mixer.update(dt)

    // 腕を下ろす（kit を作るときに求めた回転を重ねる）
    const down = Math.min(1, Math.max(0, armsDown))
    for (const arm of kit.arms) {
      arm.co.quaternion.slerpQuaternions(arm.coRest, arm.coDown, down)
      arm.sh.quaternion.slerpQuaternions(arm.rest, arm.shDown, down)
    }
    // 手を振る・耳（glb に足した骨を回す。骨が無い glb では何もしない）
    kit.limbs?.step(dt, t, { wave, ears })
    if (kit.limbs)
      kit.soft.uniforms.pkFill.value.set(kit.limbs.fill.L, kit.limbs.fill.R)
    g.updateWorldMatrix(true, false)

    // 目と顔: カーソル・指の方を少し追う（顔の画面の位置から見た向き）。しばらく動かなければ正面へ戻る
    const P = pointer.current
    let yaw = 0, pitch = 0
    if (follow && P.has && t - P.at < LOOK.restAfter && t >= P.at) {
      const face = v1.set(0, kit.faceAt.y, kit.faceAt.z).applyMatrix4(g.matrixWorld).project(camera)
      yaw = Math.max(-1, Math.min(1, (P.x - face.x) * 1.4))
      pitch = Math.max(-1, Math.min(1, (P.y - face.y) * 1.1))
    }
    const k = 1 - Math.exp(-dt * LOOK.follow)
    lookNow.current.yaw += (yaw - lookNow.current.yaw) * k
    lookNow.current.pitch += (pitch - lookNow.current.pitch) * k
    // 顔の向きは骨ではなく頂点で回す（pureteSoft.ts の pkTurn。目は頭の骨に付いていないので、骨で回すと顔からずれる）
    kit.soft.uniforms.pkLook.value.set(lookNow.current.yaw * LOOK.yaw, lookNow.current.pitch * LOOK.pitch)
    kit.eye.eye.eLook.value.set(lookNow.current.yaw * LOOK.eyeX, lookNow.current.pitch * LOOK.eyeY)

    // まばたき: 2.2〜5.5 秒ごと（ときどき 2 回続けて）。0.07 秒で閉じ、0.13 秒で開く
    const B = blink.current
    if (t >= B.next) {
      B.start = t
      B.n += 1
      B.next = t + (rand(B.n) < 0.2 ? 0.32 : 2.2 + 3.3 * rand(B.n + 0.5))
    }
    if (t < B.start)
      B.start = B.next = -10
    const b = t - B.start, s = t - B.squeeze
    const closeBlink = b < 0 ? 0 : b < 0.07 ? b / 0.07 : b < 0.1 ? 1 : Math.max(0, 1 - (b - 0.1) / 0.13)
    const closeSqueeze = s < 0 ? 0 : s < 0.05 ? s / 0.05 : s < 0.28 ? 1 : Math.max(0, 1 - (s - 0.28) / 0.2)
    const close = Math.max(closeBlink, closeSqueeze)
    const shut = close * close * (3 - 2 * close), L = kit.F.lid
    // SNS の顔: まぶたは目の球に塗る（glb のまぶたの形は隠す）。glb のままの顔: まぶたの形を回す
    kit.lid.value = L.mesh ? L.open + (L.close - L.open) * shut : 0
    kit.eye.eye.eLid.value = L.mesh ? 0 : shut
    for (const l of kit.lids)
      l.mesh.visible = L.mesh && (!l.lower || L.lower);

    // 息と、体の揺れ
    kit.soft.step(dt, t, BREATH.amount * Math.sin((t / BREATH.period) * Math.PI * 2))

    // 口: 表情の形へ寄せる。もぐもぐは開きを繰り返す。形が変わったときだけ作り直し、開いた分だけ口のまわりの毛をなくす
    const M = kit.mouth
    if (M) {
      const goal = MOUTH.shapes[mouth], cur = mouthNow.current, e = 1 - Math.exp(-dt * MOUTH.ease)
      for (const k of ['stem', 'wide', 'drop', 'curl', 'open'])
        cur[k] += (goal[k] - cur[k]) * e;
      const chew = mouth === 'munch' ? MOUTH.munch.open * (0.5 + 0.5 * Math.sin(t * MOUTH.munch.rate * Math.PI * 2)) : 0
      const pose = { ...cur, open: cur.open + chew }, key = Object.values(pose).map((x) => x.toFixed(4)).join()
      if (key !== mouthLast.current) {
        mouthLast.current = key
        const r = M.set(pose)
        M.inner.visible = r.open > 0.0005
        const k = Math.min(1, r.open / (0.25 * M.height))
        kit.mask.mouth.value.set(r.cx, r.cy, M.z, r.r)
        kit.mask.mouthMin.value = 0.2 * (1 - k)
      }
    }
  })

  return (<group ref={root} position={position} rotation={[0, rotationY, 0]} scale={height ? height / kit.tall : 1}>
    <primitive object={kit.model}/>
  </group>)
})
