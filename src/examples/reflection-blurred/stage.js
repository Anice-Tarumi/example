import * as THREE from 'three/webgpu'
import { Vector4 } from 'three'
import {
  Fn, vec4, sample, uniform, color, rangeFogFactor,
  reflector, normalWorld, hue, time, mix, positionWorld, exp,
} from 'three/tsl'
import { hashBlur } from 'three/examples/jsm/tsl/display/hashBlur.js'
import { makeRainbowRings } from './ripples'

/*
 * three.js の webgpu_reflection_blurred（r184）の舞台を関数に移したもの。背景・映り込み・ぼかしの数値と式は元のまま。
 * 元と違うのは床の虹の輪: 中心から広がり続ける輪をやめ、輪を 1 本ずつ（ripples.js）持って足もとから出す。
 * R3F から使えるよう、場面に足す物を返すだけにしている。
 */

/** 背景: 下ほど青く、時間で色相が回る */
export function makeBackgroundNode() {
  return hue(normalWorld.y.mix(0, color(0x0066ff)).mul(0.1), time)
}

/**
 * 床の虹の輪。元の example は床の中心から一定の間隔で輪が広がり続ける（shadertoy 3tdSRn）。
 * ここでは輪を 1 本ずつ（ripples.js）持ち、着地した足もとから出す。色の付け方（距離で水色→紫、時間で色相が回る、
 * 床から上ほど弱める）は元のまま。床の色と、床を照らす点光源の色の両方に使う
 */
function makeRainbow(rings, xz) {
  const circleFadeY = positionWorld.y.mul(0.7).oneMinus().max(0)
  const animatedColor = mix(color(0x74ccf4), color(0x7f00c5), xz.distance(0).div(10).clamp())
  return hue(animatedColor.mul(rings(xz)).mul(circleFadeY), time)
}

/**
 * 床・反射・床の光をまとめて作る。
 * - roughness / radius: ぼかしの調整（uniform。`.value` を書き換えて変える）
 * - reflection.reflector.resolutionScale: 映り込みを描く解像度（画面に対する比）
 * - field: 虹の輪（ripples.js）
 * - core: 足もとの光の芯（長押しでたまる）。Vector4(x, z, 明るさ, 0)
 */
export function makeStage({ field }) {
  const core = new Vector4()
  const uCore = uniform(core)

  const rings = makeRainbowRings(field)
  // 床を照らす点光源の色 = 照らされる物の真下の虹の輪（元と同じ仕組み。輪がシオンの足もとを通ると、脚が輪の色に光る）
  const floorLight = new THREE.PointLight(0xffffff)
  floorLight.colorNode = makeRainbow(rings, positionWorld.xz).mul(50)
  const animatedCircle = makeRainbow(rings, positionWorld.xz)

  const roughness = uniform(0.9)
  const radius = uniform(0.2)

  // 床の真上から見下ろす鏡像を、画面の半分の解像度で描く。深度も取って、床からの距離でぼかしを強める
  const reflection = reflector({ resolutionScale: 0.5, depth: true, bounces: false })
  const reflectionDepth = reflection.getDepthNode()
  reflection.target.rotateX(-Math.PI / 2)

  const floorMaterial = new THREE.MeshStandardNodeMaterial()
  floorMaterial.transparent = true
  floorMaterial.colorNode = Fn(() => {
    const radiusRange = mix(0.01, 0.1, radius) // [0.01, 0.1]
    const roughnessRange = mix(0.3, 0.03, roughness) // [0.03, 0.3]

    // 映っていない所（空）の不透明度を 0 にしてからぼかす
    const maskReflection = sample((uv) => {
      const s = reflection.sample(uv)
      const mask = reflectionDepth.sample(uv)
      return vec4(s.rgb, s.a.mul(mask.r))
    }, reflection.uvNode)

    const reflectionBlurred = hashBlur(maskReflection, radiusRange, {
      repeats: 40,
      premultipliedAlpha: true,
    })

    // 床から離れた所ほどぼけた方を使う
    const reflectionMask = reflectionBlurred.a.mul(reflectionDepth).remapClamp(0, roughnessRange)
    const reflectionIntensity = 0.1
    const reflectionMixFactor = reflectionMask.mul(roughness.mul(2).min(1))
    const reflectionFinal = mix(reflection.rgb, reflectionBlurred.rgb, reflectionMixFactor).mul(reflectionIntensity)

    // 足もとの光の芯（長押しでたまる）: 小さく強い芯と、広くぼんやりした光の 2 重
    const toCore = positionWorld.xz.sub(uCore.xy)
    const d2 = toCore.dot(toCore)
    const coreGlow = color(0xcff4ff).mul(exp(d2.div(0.004).negate()).add(exp(d2.div(0.08).negate()).mul(0.25)).mul(uCore.z))

    const output = animatedCircle.add(reflectionFinal).add(coreGlow)
    // 遠くほど透ける（不透明度の霧）
    const opacity = rangeFogFactor(7, 25).oneMinus()
    return vec4(output, opacity)
  })()

  const floor = new THREE.Mesh(new THREE.BoxGeometry(50, 0.001, 50), floorMaterial)

  return { floor, floorLight, reflection, roughness, radius, core }
}
