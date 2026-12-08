import { createRoot } from 'react-dom/client'
import { GlassActionButton } from './liquid-glass/glass-action-button'

const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14" />
  </svg>
)

/**
 * Turns each `[data-download-action]` wrapper's link into the Liquid Glass Action Button. The link stays in
 * the page (hidden) for crawlers and as the source of the address, which the release fetch keeps current.
 */
export function mountDownloadActions(doc: Document = document) {
  for (const host of doc.querySelectorAll<HTMLElement>('[data-download-action]')) {
    const link = host.querySelector<HTMLAnchorElement>('a[href]')
    if (!link || host.dataset.mounted) continue
    host.dataset.mounted = ''
    const label = host.dataset.label ?? (link.textContent ?? '').replace(/[↓→↗]/g, '').trim()
    const mount = doc.createElement('span')
    mount.className = 'download-action-mount'
    host.append(mount)
    link.hidden = true
    link.tabIndex = -1
    createRoot(mount).render(
      <GlassActionButton
        size="lg"
        material="tinted"
        className="kozu-action"
        icon={<DownloadIcon />}
        pendingLabel="Starting"
        successLabel="On its way"
        resetAfter={2600}
        onAction={() => new Promise<void>((resolve) => {
          const href = link.href
          setTimeout(() => {
            window.location.assign(href)
            resolve()
          }, 450)
        })}
      >
        {label}
      </GlassActionButton>,
    )
  }
}
