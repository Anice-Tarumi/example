// ピュルテくんがミストを浴びたときの反応: 届いている間は口が笑い（ω）、吹かれた向きに揺れ、ときどき目をぎゅっと閉じる。
// 最初に届いたときは耳がぴょこっと動く。止めて少しすると元の顔に戻る
import { useFrame } from '@react-three/fiber'
import { useMemo, useState } from 'react'
import { Vector3 } from 'three'
import { MIST_HIT } from './effects'
import { SOUND } from './sound'
import { CAST, FACING, LIVE } from './stage'

/** 揺らす間隔・強さ、目を閉じる間隔、笑顔が残る時間（秒） */
const REACT = { blowEvery: 0.3, blow: 0.55, squeezeEvery: 1.8, smileKeep: 1.4 }

const dir = new Vector3(), eye = new Vector3()
export function useMistReaction(ref) {
  const [smile, setSmile] = useState(false)
  const st = useMemo(() => ({ smile: false, blow: -10, squeeze: -10 }), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, h = ref.current
    if (!h)
      return
    const hitting = t - MIST_HIT.last < 0.2
    if (hitting) {
      if (!st.smile) {
        h.twitch(undefined, 0.8)
        SOUND.kyu()
      }
      if (t - st.blow > REACT.blowEvery) {
        h.blow(dir.subVectors(LIVE.head, LIVE.nozzle).setY(0), REACT.blow)
        st.blow = t
      }
      if (t - st.squeeze > REACT.squeezeEvery) {
        // 顔の前（目の高さ）を強めに突くと、目をぎゅっと閉じる（PureteKun の決まり）
        const k = CAST.purete.height / h.shape.tall, y = h.shape.eyeY, z = h.shape.frontZ(0, y)
        eye.set(Math.sin(FACING) * z * k, y * k, Math.cos(FACING) * z * k).add(CAST.purete.at)
        h.poke(eye, 1.25)
        st.squeeze = t
      }
    }
    const want = t - MIST_HIT.last < REACT.smileKeep
    if (want !== st.smile) {
      st.smile = want
      setSmile(want)
    }
  })
  return smile ? 'smile' : 'neutral'
}
