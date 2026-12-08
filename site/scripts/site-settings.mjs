export const pages = ['', 'guide', 'privacy', 'download', 'playground', 'credits']

const configured = process.env.KOZU_SITE_URL
export const siteUrl = configured ? new URL(configured) : null

if (siteUrl) {
  if (siteUrl.protocol !== 'https:' || siteUrl.username || siteUrl.password || siteUrl.search || siteUrl.hash) {
    throw new Error('KOZU_SITE_URL must be a public HTTPS URL with no credentials, query or fragment.')
  }
  siteUrl.pathname = siteUrl.pathname.replace(/\/?$/, '/')
}
