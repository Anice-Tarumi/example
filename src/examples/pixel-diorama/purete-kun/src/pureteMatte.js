// ピュルテくんの体の「普通の材質」（透けない・つや控えめ）。ゼリー（pureteJelly.ts）と見比べる用。
// 色はゼリーと同じ値を使う（上の色・下の色・変わる高さ・目のまわりの影。ゼリーの uniforms をそのまま共有するので、PureteKun の色の指定がそのまま効く）
import { MeshStandardMaterial } from 'three'

/** 表面の粗さ【初期値】（0 = 鏡、1 = つや無し） */
export const MATTE = { roughness: 0.55 }

export function pureteMatte(u) {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: MATTE.roughness, metalness: 0 })
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { jThick: u.jThick, jThickLo: u.jThickLo, jGrad: u.jGrad, jSocket: u.jSocket })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMPos = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMPos; uniform vec3 jThick; uniform vec3 jThickLo; uniform vec2 jGrad; uniform vec4 jSocket;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 
    /* glsl */ `vec4 diffuseColor = vec4( diffuse * mix( jThickLo, jThick, smoothstep( jGrad.x, jGrad.y, vMPos.y ) ), opacity );
    {
      // 目のまわりの薄い影（ゼリーと同じ式。x は左右で折り返す）
      float jd = length( vec3( abs( vMPos.x ), vMPos.yz ) - jSocket.xyz );
      diffuseColor.rgb *= 1.0 - 0.28 * step( 0.001, jSocket.w ) * ( 1.0 - smoothstep( jSocket.w * 0.92, jSocket.w * 1.3, jd ) );
    }`)
  }
  m.customProgramCacheKey = () => 'purete-matte'
  return m
}
