import { useMemo } from 'react'
import { getArtworks } from './art'

/**
 * 普通のサイト。こちらが正で、3D は `data-mirror` の付いた要素を測って写すだけ。
 * `data-depth` は潜り切ったときの奥行き（px、手前が正）。
 */

const NAV = ['Work', 'Studio', 'Journal', 'Contact']

const WORKS = [
  { title: 'Tidal', kind: 'Brand system', year: '2026', depth: -420 },
  { title: 'Bloom', kind: 'Retail launch', year: '2026', depth: 120 },
  { title: 'Grid Index', kind: 'Editorial', year: '2025', depth: -980 },
  { title: 'Monolith', kind: 'Spatial', year: '2025', depth: 360 },
  { title: 'Signal', kind: 'Live visuals', year: '2024', depth: -260 },
  { title: 'Orchard', kind: 'Packaging', year: '2024', depth: -1400 },
]

const STATS = [
  { n: '42', label: 'Launches shipped' },
  { n: '9', label: 'People in the studio' },
  { n: '3', label: 'Cities, one desk' },
]

// リンクは飛ばない。押下はリンクに譲るので、ここを押しても潜らない
const stay = (e) => e.preventDefault()

export function Site({ scrollerRef, pageRef }) {
  const art = useMemo(() => getArtworks(), [])

  return (
    <div className="htd__scroll" ref={scrollerRef} data-scroll>
      <div className="htd__page" ref={pageRef}>
        <header className="htd__header">
          <span className="htd__logo" data-mirror="text" data-depth="90">subsurface</span>
          <nav className="htd__nav">
            {NAV.map((n) => (
              <a key={n} href="#" onClick={stay} data-mirror="text" data-depth="90">{n}</a>
            ))}
          </nav>
          <a className="htd__cta" href="#" onClick={stay} data-mirror="box" data-depth="160">Start a project</a>
        </header>

        <section className="htd__hero">
          <p className="htd__kicker" data-mirror="text" data-depth="60">Independent design studio — Tokyo / Lisbon</p>
          <h1 className="htd__headline">
            <span data-mirror="type" data-depth="150">The page is</span>
            <span data-mirror="type" data-depth="70">only the surface.</span>
          </h1>
          <p className="htd__lead" data-mirror="text" data-depth="80">
            We build brands, products and spaces that hold up when you look closer.
          </p>
          <p className="htd__hint" data-mirror="box" data-fill="0" data-depth="220">
            <span className="htd__hint-dot" />
            Press and hold anywhere · 長押しで裏側へ
          </p>
        </section>

        <section className="htd__work">
          <div className="htd__label">
            <span data-mirror="text">Selected work</span>
            <span data-mirror="text">06</span>
          </div>
          <div className="htd__grid">
            {WORKS.map((w, i) => (
              <article className="htd__card" key={w.title}>
                <div className="htd__art" data-mirror="card" data-index={i} data-depth={w.depth}>
                  <img src={art[i].url} alt="" draggable={false} />
                </div>
                <div className="htd__meta">
                  <h3 data-mirror="text" data-depth={w.depth}>{w.title}</h3>
                  <p data-mirror="text" data-depth={w.depth}>{w.kind} · {w.year}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="htd__about">
          <p className="htd__statement" data-mirror="text" data-depth="-120">
            Every interface is a thin layer over a much larger structure. We design both —
            the part you see, and the part that holds it up.
          </p>
          <dl className="htd__stats">
            {STATS.map((s) => (
              <div key={s.label}>
                <dt data-mirror="text" data-depth="120">{s.n}</dt>
                <dd data-mirror="text" data-depth="40">{s.label}</dd>
              </div>
            ))}
          </dl>
        </section>

        <footer className="htd__footer">
          <p className="htd__big">
            <span data-mirror="type" data-depth="120">Let’s go deeper.</span>
          </p>
          <div className="htd__foot">
            <a href="#" onClick={stay} data-mirror="text" data-depth="60">hello@subsurface.example</a>
            <span data-mirror="text">© 2026 Subsurface — a fictional studio</span>
          </div>
        </footer>
      </div>
    </div>
  )
}
