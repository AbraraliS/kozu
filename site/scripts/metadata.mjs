import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pages, siteUrl } from './site-settings.mjs'

const dist = resolve('dist')
const repository = 'https://github.com/AbraraliS/kozu'
const sitemap = []
const plain = (html) => html.replace(/<[^>]*>/g, '').trim()
const escaped = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

for (const page of pages) {
  const file = resolve(dist, page, 'index.html')
  let html = await readFile(file, 'utf8')
  const title = plain(html.match(/<title>(.*?)<\/title>/s)?.[0] ?? '')
  const description = html.match(/name="description" content="([^"]+)"/)?.[1] ?? ''
  const canonical = siteUrl ? new URL(page ? `${page}/` : '', siteUrl).href : null
  const socialImage = siteUrl ? new URL('assets/share.png', siteUrl).href : page ? '../assets/share.png' : './assets/share.png'
  const appId = siteUrl ? `${siteUrl.href}#app` : `${repository}#app`
  const meta = [
    '<meta property="og:site_name" content="Kozu">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="Kozu, private money diary for Android">',
    `<meta name="twitter:title" content="${escaped(title)}">`,
    `<meta name="twitter:description" content="${escaped(description)}">`,
    `<meta name="twitter:image" content="${escaped(socialImage)}">`,
  ]

  if (canonical) {
    meta.push(`<link rel="canonical" href="${escaped(canonical)}">`, `<meta property="og:url" content="${escaped(canonical)}">`)
    sitemap.push(canonical)
  }

  if (!page) {
    const questions = [...html.matchAll(/<details\b[^>]*>\s*<summary>(.*?)<\/summary>\s*<p>(.*?)<\/p>\s*<\/details>/gs)]
    const graph = [
      {
        '@type': 'SoftwareApplication',
        '@id': appId,
        name: 'Kozu',
        description,
        operatingSystem: 'Android 13+',
        softwareVersion: '1.29.0',
        featureList: [
          'Money diary that reads plain English, Hindi, Gujarati and Hinglish',
          'Khata pages for cash, bank, UPI, cards and people',
          'Profit and loss, balance sheet and trial balance',
          'Encrypted card and ID wallet',
          'Password manager with Android autofill',
          'Notes and a daily diary with drawing, tables, voice notes, themes and folders',
          'IPO tracker for several demat accounts, with profit sharing',
          'Optional payment app and bank SMS reading, on the phone only',
          'Savings goals, bank statement matching and a monthly check-up',
          'AES-256-GCM encryption on the phone, offline first',
          'Optional self-hosted sync and AI',
        ],
        ...(siteUrl ? { screenshot: [1, 2, 3, 4].map((n) => new URL(`assets/screens/kozu-screen-${n}.webp`, siteUrl).href) } : {}),
        applicationCategory: 'FinanceApplication',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
        license: 'https://www.gnu.org/licenses/agpl-3.0.html',
        sameAs: [repository, 'https://criza.dev/portfolio/kozu'],
        subjectOf: { '@type': 'BlogPosting', url: 'https://criza.dev/blog/kozu-private-money-diary-android' },
        downloadUrl: `${repository}/releases/latest`,
        author: { '@type': 'Person', name: 'AbrarAli S.', url: 'https://github.com/AbraraliS', sameAs: ['https://www.linkedin.com/in/abraralis/'] },
        ...(canonical ? { url: canonical, image: socialImage } : {}),
      },
      ...(canonical ? [{ '@type': 'WebSite', '@id': `${canonical}#website`, url: canonical, name: 'Kozu', inLanguage: 'en' }] : []),
      ...(questions.length ? [{
        '@type': 'FAQPage',
        ...(canonical ? { '@id': `${canonical}#faq` } : {}),
        about: { '@id': appId },
        mainEntity: questions.map(([, question, answer]) => ({
          '@type': 'Question',
          name: plain(question),
          acceptedAnswer: { '@type': 'Answer', text: plain(answer) },
        })),
      }] : []),
    ]
    meta.push(`<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll('<', '\\u003c')}</script>`)
  }

  html = html
    .replace(/<meta property="og:image" content="[^"]+">/, `<meta property="og:image" content="${escaped(socialImage)}">`)
    .replace(/name="twitter:card" content="[^"]+"/, 'name="twitter:card" content="summary_large_image"')
    .replace('</head>', `  ${meta.join('\n  ')}\n</head>`)
  await writeFile(file, html)
}

let robots = 'User-agent: *\nAllow: /\n'
if (siteUrl) {
  const loc = new URL('sitemap.xml', siteUrl).href
  robots += `Sitemap: ${loc}\n`
  const urls = sitemap.map((url) => `  <url><loc>${escaped(url)}</loc></url>`).join('\n')
  await writeFile(resolve(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`)
  const notFound = resolve(dist, '404.html')
  const html = await readFile(notFound, 'utf8')
  await writeFile(notFound, html.replaceAll('href="/"', `href="${siteUrl.pathname}"`).replaceAll('/assets/favicon.png', `${siteUrl.pathname}assets/favicon.png`))
}
await writeFile(resolve(dist, 'robots.txt'), robots)
