const repo = 'AbraraliS/kozu'
const api = `https://api.github.com/repos/${repo}/releases`
const feed = `${api}/latest`
const releases = `https://github.com/${repo}/releases`
const headers = { Accept: 'application/vnd.github+json' }

/** A published, stable release with its signed APK, or null. Only files on the official release page are accepted. */
export function readRelease(data) {
  const tag = data?.tag_name
  if (typeof tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(tag) || data.draft || data.prerelease) return null

  const version = tag.slice(1)
  const file = `kozu-${version}.apk`
  const href = `${releases}/download/${tag}/${file}`
  const asset = Array.isArray(data.assets) && data.assets.find((item) =>
    item?.name === file && item.browser_download_url === href && item.state === 'uploaded')
  if (!asset) return null
  const digest = typeof asset.digest === 'string' && /^sha256:[0-9a-f]{64}$/.test(asset.digest) ? asset.digest.slice(7) : null
  const published = typeof data.published_at === 'string' && !Number.isNaN(Date.parse(data.published_at)) ? data.published_at : null
  return {
    version,
    href,
    notes: `${releases}/tag/${tag}`,
    size: Number.isFinite(asset.size) && asset.size > 0 ? asset.size : null,
    sha256: digest,
    published,
    body: typeof data.body === 'string' ? data.body : '',
  }
}

export const formatSize = (bytes) => `${(bytes / 1_000_000).toFixed(1)} MB`
export const formatDate = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso))

let latest = null
/** The latest release, fetched once per page. */
export function fetchLatest(get = fetch) {
  latest ??= get(feed, { headers, signal: AbortSignal.timeout(5000) })
    .then((response) => response.ok ? response.json() : null)
    .then(readRelease)
    .catch(() => null)
  return latest
}

/** Recent stable releases with an APK, newest first. */
export async function fetchReleases(get = fetch, count = 6) {
  try {
    const response = await get(`${api}?per_page=${count + 4}`, { headers, signal: AbortSignal.timeout(5000) })
    if (!response.ok) return []
    const list = await response.json()
    return Array.isArray(list) ? list.map(readRelease).filter(Boolean).slice(0, count) : []
  } catch {
    return []
  }
}

export async function enhanceDownloadLinks(doc = document, get = fetch) {
  const links = [...doc.querySelectorAll('[data-release-download]')]
  if (!links.length) return null

  latest = null
  const release = await fetchLatest(get)
  if (!release) return null

  for (const link of links) link.href = release.href
  for (const link of doc.querySelectorAll('[data-release-notes]')) link.href = release.notes
  const version = doc.querySelector('[data-release-version]')
  if (version) {
    const size = release.size ? ` · ${formatSize(release.size)}` : ''
    version.textContent = `Kozu ${release.version}${size}`
  }
  return release
}
