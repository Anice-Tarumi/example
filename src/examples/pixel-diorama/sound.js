// 音（音の素材は使わず Web Audio で作る）: 吹く「シュッ」、ピュルテくんの「きゅっ」、花が咲く「ぽん」、商品を取る「ちりん」、足音、虫の声と風の環境音。
// ブラウザは操作があるまで音を出せないので、最初に押したとき（start）に鳴り始める
const VOL = { master: 0.7, spray: 0.32, kyu: 0.12, bloom: 0.09, pick: 0.1, step: 0.12, crickets: 0.025, wind: 0.05 }

class DioramaSound {
  ctx = null
  out = null
  noise = null
  timer = 0
  muted = false

  /** 最初の操作で呼ぶ。2 回目からは止まっていたら再開するだけ */
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended')
        void this.ctx.resume()
      return
    }
    const ctx = new AudioContext()
    this.ctx = ctx
    this.out = ctx.createGain()
    this.out.gain.value = this.muted ? 0 : VOL.master
    this.out.connect(ctx.destination)
    // 1 秒の白い雑音（シュッ・風の元）
    const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++)
      d[i] = Math.random() * 2 - 1;
    this.noise = b
    this.wind()
    this.crickets()
  }

  setMuted(m) {
    this.muted = m
    if (this.ctx && this.out)
      this.out.gain.setTargetAtTime(m ? 0 : VOL.master, this.ctx.currentTime, 0.05)
  }

  /** 1 プッシュ分の「シュッ」: 高い所を通した雑音を、すぐ立ち上げてゆっくり消す */
  spray() {
    const { ctx, out, noise } = this
    if (!ctx || !out || !noise)
      return
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = noise
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(5200, t)
    bp.frequency.linearRampToValueAtTime(7400, t + 0.3)
    bp.Q.value = 0.7
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(VOL.spray, t + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.34)
    src.connect(bp).connect(g).connect(out)
    src.start(t, Math.random() * 0.5, 0.4)
  }

  /** ピュルテくんの「きゅっ」: 短く上がる音 */
  kyu() {
    const { ctx, out } = this
    if (!ctx || !out)
      return
    const t = ctx.currentTime
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.setValueAtTime(700, t)
    o.frequency.exponentialRampToValueAtTime(1500, t + 0.09)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(VOL.kyu, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + 0.18)
  }

  /** 花が咲く「ぽん」: n 本目ほど少し高い */
  bloom(n) {
    const { ctx, out } = this
    if (!ctx || !out)
      return
    const t = ctx.currentTime
    const f = 880 * 2 ** ([0, 2, 4, 7, 9][n % 5] / 12 + Math.floor(n / 5) * 0.08)
    for (const [mul, v] of [[1, 1], [2, 0.25]]) {
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.value = f * mul
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(VOL.bloom * v, t + 0.005)
      g.gain.exponentialRampToValueAtTime(0.0003, t + 0.5)
      o.connect(g).connect(out)
      o.start(t)
      o.stop(t + 0.55)
    }
  }

  /** 商品を手に取った「ちりん」: 上がる 2 音 */
  pick() {
    const { ctx, out } = this
    if (!ctx || !out)
      return
    const t = ctx.currentTime
    ;[1046.5, 1568].forEach((f, i) => {
      const s = t + i * 0.09
      const o = ctx.createOscillator()
      o.type = 'triangle'
      o.frequency.value = f
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, s)
      g.gain.linearRampToValueAtTime(VOL.pick, s + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0003, s + 0.6)
      o.connect(g).connect(out)
      o.start(s)
      o.stop(s + 0.65)
    })
  }

  /** 足音: 草と土を踏む、低い所を通した短い雑音 */
  step() {
    const { ctx, out, noise } = this
    if (!ctx || !out || !noise)
      return
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = noise
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 900 + Math.random() * 500
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(VOL.step, t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09)
    src.connect(lp).connect(g).connect(out)
    src.start(t, Math.random() * 0.8, 0.1)
  }

  /** 風: 低い所だけ通した雑音を、ゆっくり大きさを揺らして流し続ける */
  wind() {
    const { ctx, out, noise } = this
    if (!ctx || !out || !noise)
      return
    const src = ctx.createBufferSource()
    src.buffer = noise
    src.loop = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 380
    const g = ctx.createGain()
    g.gain.value = VOL.wind
    const lfo = ctx.createOscillator()
    lfo.frequency.value = 0.09
    const depth = ctx.createGain()
    depth.gain.value = VOL.wind * 0.6
    lfo.connect(depth).connect(g.gain)
    src.connect(lp).connect(g).connect(out)
    src.start()
    lfo.start()
  }

  /** 虫の声: 高い音を短く 3〜4 回ずつ、間をあけて鳴らし続ける */
  crickets() {
    const tick = () => {
      const { ctx, out } = this
      if (!ctx || !out)
        return
      const t = ctx.currentTime + 0.05
      const f = 4300 + Math.random() * 500, n = 3 + Math.floor(Math.random() * 2)
      for (let i = 0; i < n; i++) {
        const s = t + i * 0.055
        const o = ctx.createOscillator()
        o.type = 'sine'
        o.frequency.value = f
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, s)
        g.gain.linearRampToValueAtTime(VOL.crickets, s + 0.008)
        g.gain.linearRampToValueAtTime(0, s + 0.035)
        o.connect(g).connect(out)
        o.start(s)
        o.stop(s + 0.04)
      }
      this.timer = window.setTimeout(tick, 500 + Math.random() * 1400)
    }
    tick()
  }

  stop() {
    clearTimeout(this.timer)
    void this.ctx?.close()
    this.ctx = null
  }
}

export const SOUND = new DioramaSound()
