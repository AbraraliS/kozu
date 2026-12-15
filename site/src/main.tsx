import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { GlassCard } from './liquid-glass/glass-card'
import { GlassLayer } from './liquid-glass/glass-layer'
import { GlassLens } from './liquid-glass/glass-lens'
import { enhanceDownloadLinks } from './release.mjs'

void enhanceDownloadLinks()

// The screen strip has no visible scrollbar, so a plain mouse wheel moves it sideways while it can still
// move; at either end the wheel scrolls the page as usual. Touch, trackpads and keys already work.
for (const strip of document.querySelectorAll<HTMLElement>('.screen-strip')) {
  strip.addEventListener('wheel', (event) => {
    if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
    const max = strip.scrollWidth - strip.clientWidth
    const next = strip.scrollLeft + event.deltaY
    if ((event.deltaY < 0 && strip.scrollLeft <= 0) || (event.deltaY > 0 && strip.scrollLeft >= max - 1)) return
    event.preventDefault()
    strip.scrollLeft = Math.max(0, Math.min(max, next))
  }, { passive: false })
}

if (document.querySelector('[data-download-action]')) {
  void import('./download-action').then(({ mountDownloadActions }) => mountDownloadActions()).catch(() => {
    // The plain download links stay in place.
  })
}

if (document.getElementById('release-details')) {
  void import('./release-details').then(({ showReleaseDetails }) => showReleaseDetails()).catch(() => {
    // The static release links stay in place.
  })
}

const tabs = [
  { id: 'today', label: 'Today' },
  { id: 'khata', label: 'Khata' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'notes', label: 'Notes' },
] as const

function DemoTabs() {
  const [index, setIndex] = useState(0)
  const selected = tabs[index]
  const buttons = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(() => {
    for (const tab of tabs) {
      const panel = document.getElementById(`panel-${tab.id}`)
      if (panel) panel.hidden = selected.id !== tab.id
    }
  }, [selected])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const keys: Record<string, number> = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }
    const next = keys[event.key]
    if (next === undefined) return

    event.preventDefault()
    setIndex(next)
    buttons.current[next]?.focus()
  }

  return (
    <div className="tabs" data-glass-host role="tablist" aria-label="Kozu app preview" onKeyDown={onKeyDown}>
      <GlassLens value={selected.id} />
      {tabs.map((tab, position) => (
        <button
          key={tab.id}
          id={`tab-${tab.id}`}
          role="tab"
          type="button"
          aria-controls={`panel-${tab.id}`}
          aria-selected={position === index}
          tabIndex={position === index ? 0 : -1}
          ref={(button) => { buttons.current[position] = button }}
          onClick={() => setIndex(position)}
        >
          {position === index && <span data-glass-highlight aria-hidden="true" />}
          <span>{tab.label}</span>
        </button>
      ))}
    </div>
  )
}

const demo = document.getElementById('demo-tabs')
if (demo) createRoot(demo).render(<DemoTabs />)

const sampleReport = document.getElementById('sample-report')
if (sampleReport && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return

    observer.disconnect()
    void import('./preview-report').then(({ mountSampleReport }) => mountSampleReport(sampleReport)).catch(() => {
      // The static link still opens the report in the playground.
    })
  }, { rootMargin: '180px' })
  observer.observe(sampleReport)
}

const clearOptics = {
  tintColor: '#28232d',
  dark: { tintColor: '#28232d', tint: 0.68 },
}

for (const host of document.querySelectorAll<HTMLElement>('[data-glass][data-glass-host]')) {
  if (host.closest('[data-download-action]')) continue
  const gold = host.dataset.glass === 'gold'
  const interactive = !host.parentElement?.matches('.dock')
  createRoot(host).render(
    <GlassLayer
      material={gold ? 'tinted' : 'clear'}
      tint={gold ? undefined : 0.68}
      blur={8}
      optics={gold ? undefined : clearOptics}
      trigger=".pill, summary"
      swell={interactive}
      slack={interactive ? 10 : 0}
    />,
  )
}

for (const host of document.querySelectorAll<HTMLElement>('[data-glass-card]')) {
  createRoot(host).render(
    <GlassCard
      className="glass-card rounded-[20px]"
      blur={6}
      tint={0.84}
      optics={{ tintColor: '#231d23', dark: { tintColor: '#231d23' } }}
    />,
  )
}

const heading = document.querySelector('[data-word-reveal]')

if (heading && 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let wordIndex = 0

  for (const node of [...heading.childNodes]) {
    if (node.nodeType !== Node.TEXT_NODE) continue

    const words = (node.textContent ?? '').split(/(\s+)/).map((part) => {
      if (!part.trim()) return document.createTextNode(part)

      const word = document.createElement('span')
      word.className = 'reveal-word'
      word.style.setProperty('--delay', `${wordIndex++ * 65}ms`)
      word.textContent = part
      return word
    })

    node.replaceWith(...words)
  }

  heading.classList.add('awaiting-reveal')
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return

    heading.classList.remove('awaiting-reveal')
    observer.disconnect()
  }, { threshold: 0.35 })

  observer.observe(heading)
}
