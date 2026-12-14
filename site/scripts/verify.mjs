import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { readRelease, enhanceDownloadLinks } from '../src/release.mjs'
import { pages, siteUrl } from './site-settings.mjs'

const dist = resolve('dist')
const origin = siteUrl ?? new URL('https://kozu.local/')
const base = origin.pathname
const documents = new Map(pages.map((route) => [route, readFileSync(resolve(dist, route, 'index.html'), 'utf8')]))

for (const [route, html] of documents) {
  const pageUrl = new URL(route ? `${route}/` : '', origin)
  assert.match(html, /<h1\b/)
  assert.match(html, /aria-labelledby="footer-product"/)
  assert.match(html, /aria-labelledby="footer-resources"/)
  assert.match(html, /<meta name="description" content="[^"]{50,}"/)
  assert.match(html, /<meta property="og:image" content="[^"]+share\.png"/)
  if (siteUrl) assert.ok(html.includes(`rel="canonical" href="${pageUrl.href}"`))

  for (const [, target] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = new URL(target, pageUrl)
    if (url.origin !== pageUrl.origin) continue
    assert.ok(url.pathname.startsWith(base), `Link leaves the website path: ${target} in ${route || 'home'}`)
    const relative = decodeURIComponent(url.pathname.slice(base.length))
    const pathname = relative.endsWith('/') || relative === '' ? `${relative}index.html` : relative
    assert.ok(existsSync(resolve(dist, pathname)), `Missing output for ${target} in ${route || 'home'}`)
    if (url.hash) {
      assert.ok(readFileSync(resolve(dist, pathname), 'utf8').includes(`id="${url.hash.slice(1)}"`), `Missing target ${target}`)
    }
  }
}

const home = documents.get('')
const schema = JSON.parse(home.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1])
assert.equal(schema['@graph'].find((item) => item['@type'] === 'SoftwareApplication').operatingSystem, 'Android 13+')
assert.equal(schema['@graph'].find((item) => item['@type'] === 'FAQPage').mainEntity.length, 10)
assert.match(readFileSync(resolve(dist, '404.html'), 'utf8'), /Back to Kozu/)
if (siteUrl) {
  const sitemap = readFileSync(resolve(dist, 'sitemap.xml'), 'utf8')
  for (const route of pages) assert.ok(sitemap.includes(`<loc>${new URL(route ? `${route}/` : '', siteUrl).href}</loc>`))
  assert.match(readFileSync(resolve(dist, 'robots.txt'), 'utf8'), /Sitemap: https:\/\//)
}

const asset = {
  state: 'uploaded',
  name: 'kozu-1.20.0.apk',
  size: 41800000,
  browser_download_url: 'https://github.com/AbraraliS/kozu/releases/download/v1.20.0/kozu-1.20.0.apk',
}
const release = { tag_name: 'v1.20.0', assets: [asset] }
assert.equal(readRelease(release).href, asset.browser_download_url)
assert.equal(readRelease({ ...release, prerelease: true }), null)
assert.equal(readRelease({ ...release, assets: [{ ...asset, browser_download_url: 'https://example.org/kozu.apk' }] }), null)
assert.equal(readRelease({ ...release, assets: [] }), null)
assert.equal(readRelease(null), null)
const fallback = 'https://github.com/AbraraliS/kozu/releases/latest'
const link = { href: fallback }
const version = { textContent: '' }
const document = {
  querySelectorAll: (selector) => selector === '[data-release-download]' ? [link] : [],
  querySelector: () => version,
}
await enhanceDownloadLinks(document, async () => { throw new Error('Offline') })
assert.equal(link.href, fallback)
await enhanceDownloadLinks(document, async () => ({ ok: true, json: async () => release }))
assert.equal(link.href, asset.browser_download_url)
assert.equal(version.textContent, 'Kozu 1.20.0 · 41.8 MB')

console.log('Verified built page links, metadata, structured data, and APK selection and fallback.')
