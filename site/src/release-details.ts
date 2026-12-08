import { fetchLatest, fetchReleases, formatDate, formatSize } from './release.mjs'

type Release = {
  version: string
  href: string
  notes: string
  size: number | null
  sha256: string | null
  published: string | null
  body: string
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** Plain text only: "## " lines become headings, "- " lines list items, the rest paragraphs. Nothing is parsed as HTML. */
function renderNotes(body: string, into: HTMLElement) {
  let list: HTMLUListElement | null = null
  const clean = (line: string) => line.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim()
  let count = 0
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^#\s/.test(line) || /^what.s new in kozu/i.test(line.replace(/^#+\s*/, ''))) { list = null; continue }
    if (count >= 14) break
    if (/^#{2,4}\s/.test(line)) {
      list = null
      into.append(el('h4', undefined, clean(line.replace(/^#+\s*/, ''))))
    } else if (/^[-*]\s/.test(line)) {
      if (!list) { list = el('ul'); into.append(list) }
      list.append(el('li', undefined, clean(line.slice(2))))
    } else {
      list = null
      into.append(el('p', undefined, clean(line)))
    }
    count++
  }
}

export async function showReleaseDetails() {
  const root = document.getElementById('release-details')
  if (!root) return
  const [latest, history] = await Promise.all([fetchLatest() as Promise<Release | null>, fetchReleases() as Promise<Release[]>])
  if (!latest) return

  const facts = root.querySelector<HTMLElement>('[data-release-facts]')
  if (facts) {
    facts.replaceChildren()
    const add = (term: string, value: string | Node) => {
      const row = el('div')
      row.append(el('dt', undefined, term))
      const dd = el('dd')
      dd.append(value)
      row.append(dd)
      facts.append(row)
    }
    add('Version', latest.version)
    if (latest.published) add('Released', formatDate(latest.published))
    if (latest.size) add('Size', formatSize(latest.size))
    add('Needs', 'Android 13 or newer')
    if (latest.sha256) {
      const wrap = el('span', 'hash')
      const code = el('code', undefined, latest.sha256)
      const copy = el('button', 'copy', 'Copy')
      copy.type = 'button'
      copy.setAttribute('aria-label', 'Copy SHA-256 checksum')
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(latest.sha256 ?? '')
          copy.textContent = 'Copied'
        } catch {
          copy.textContent = 'Select and copy'
        }
        setTimeout(() => { copy.textContent = 'Copy' }, 1800)
      })
      wrap.append(code, copy)
      add('SHA-256', wrap)
    }
    facts.hidden = false
  }

  const notes = root.querySelector<HTMLElement>('[data-release-body]')
  if (notes && latest.body.trim()) {
    notes.replaceChildren()
    notes.append(el('h3', undefined, `What’s new in ${latest.version}`))
    const body = el('div', 'release-notes')
    renderNotes(latest.body, body)
    notes.append(body)
    const more = el('a', undefined, 'Full release notes on GitHub ↗')
    more.href = latest.notes
    notes.append(more)
    notes.hidden = false
  }

  const earlier = root.querySelector<HTMLElement>('[data-release-history]')
  const older = history.filter((item) => item.version !== latest.version).slice(0, 5)
  if (earlier && older.length) {
    const list = earlier.querySelector('ol') ?? earlier.appendChild(el('ol'))
    list.replaceChildren()
    for (const item of older) {
      const row = el('li')
      const name = el('span', 'release-name')
      name.append(el('strong', undefined, `Kozu ${item.version}`))
      const meta = [item.published && formatDate(item.published), item.size && formatSize(item.size)].filter(Boolean).join(' · ')
      if (meta) name.append(el('small', undefined, meta))
      const links = el('span', 'release-links')
      const apk = el('a', undefined, 'APK')
      apk.href = item.href
      apk.setAttribute('aria-label', `Download Kozu ${item.version} APK`)
      const notesLink = el('a', undefined, 'Notes')
      notesLink.href = item.notes
      notesLink.setAttribute('aria-label', `Kozu ${item.version} release notes`)
      links.append(apk, notesLink)
      row.append(name, links)
      list.append(row)
    }
    earlier.hidden = false
  }
}
