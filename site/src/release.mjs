const repo = 'AbraraliS/kozu'
const feed = `https://api.github.com/repos/${repo}/releases/latest`
const releases = `https://github.com/${repo}/releases`

export function readRelease(data) {
  const tag = data?.tag_name
  if (typeof tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(tag) || data.draft || data.prerelease) return null

  const version = tag.slice(1)
  const file = `kozu-${version}.apk`
  const href = `${releases}/download/${tag}/${file}`
  const asset = Array.isArray(data.assets) && data.assets.find((item) =>
    item?.name === file && item.browser_download_url === href && item.state === 'uploaded')
  if (!asset) return null
  return {
    version,
    href,
    notes: `${releases}/tag/${tag}`,
    size: Number.isFinite(asset.size) && asset.size > 0 ? asset.size : null,
  }
}

export async function enhanceDownloadLinks(doc = document, get = fetch) {
  const links = [...doc.querySelectorAll('[data-release-download]')]
  if (!links.length) return

  try {
    const response = await get(feed, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(4000) })
    if (!response.ok) return
    const release = readRelease(await response.json())
    if (!release) return

    for (const link of links) link.href = release.href
    for (const link of doc.querySelectorAll('[data-release-notes]')) link.href = release.notes
    const version = doc.querySelector('[data-release-version]')
    if (version) {
      const size = release.size ? ` · ${(release.size / 1_000_000).toFixed(1)} MB` : ''
      version.textContent = `Kozu ${release.version}${size}`
    }
  } catch {
    // The links already lead to the official release page.
  }
}
