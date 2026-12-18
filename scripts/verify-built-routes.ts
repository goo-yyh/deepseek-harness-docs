import desktop from '../config/desktop-download.json'
import { derived } from './locales.ts'
import { publicPages } from './public-pages.ts'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { readJson, type ContentMap, type SeoMetadata } from './projection-model.ts'

interface Redirects { redirects: Array<{ source: string; destination: string; permanent: boolean }> }
const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const contentMap = readJson<ContentMap>(resolve(root, 'config/content-map.json'))
const seo = readJson<SeoMetadata>(resolve(root, 'config/seo-metadata.json'))
const redirects = readJson<Redirects>(resolve(root, 'config/redirects.json')).redirects
const vercel = readJson<Redirects>(resolve(root, 'vercel.json')).redirects
const errors: string[] = []
const astroRedirects = [
  { source: '/', destination: '/start', file: resolve(dist, 'index.html') },
  { source: '/en', destination: '/en/start', file: resolve(dist, 'en/index.html') },
  {
    source: '/api/cordis/inherited',
    destination: '/en/api/cordis/inherited',
    file: resolve(dist, 'api/cordis/inherited/index.html'),
  },
]
for (const { route_prefix: source, locale } of derived) {
  astroRedirects.push({ source, destination: source + '/start', file: resolve(dist, source.slice(1), 'index.html') })
  if (locale === 'zh-TW') {
    astroRedirects.push({
      source: source + '/api/cordis/inherited',
      destination: '/en/api/cordis/inherited',
      file: resolve(dist, source.slice(1), 'api/cordis/inherited/index.html'),
    })
  }
}
const pages = publicPages(contentMap, seo)
const pageRoutes = new Set(pages.map(page => page.route))
const indexable = new Set(pages.filter(page => page.metadata.indexability === 'index').map(page => page.route))
const allowed = new Set([resolve(dist, '404.html'), ...astroRedirects.map(item => item.file)])
if (!pages.some(page => page.kind === 'desktop-download')) errors.push('missing desktop download route')
for (const { route, locale, kind } of pages) {
  const path = resolve(dist, route.slice(1), 'index.html')
  if (allowed.has(path)) errors.push(`duplicate route ${route}`)
  allowed.add(path)
  if (!existsSync(path)) errors.push(`missing ${route}`)
  else if (kind === 'desktop-download') {
    const html = readFileSync(path, 'utf8')
    const language = locale.startsWith('zh-') ? 'zh' : 'en'
    for (const url of [desktop.mac, desktop.windows]) {
      if (!html.includes(`href="${url}"`)) errors.push(`${route} missing installer ${url}`)
    }
    for (const view of ['plugins', 'trace']) {
      const asset = `/images/desktop/feat-${view}-${language}.webp`
      if (!html.includes(`src="${asset}"`) || !existsSync(resolve(dist, asset.slice(1)))) {
        errors.push(`${route} missing screenshot ${asset}`)
      }
    }
  }
}
function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = resolve(directory, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}
for (const file of files(dist)) {
  if (file.endsWith('.html') && !allowed.has(file)) errors.push(`unexpected HTML route ${file.slice(dist.length)}`)
}
for (const redirect of astroRedirects) {
  if (!vercel.some(rule => rule.source === redirect.source && rule.destination === redirect.destination)) {
    errors.push(`missing deployment redirect for Astro entry ${redirect.source}`)
  }
  if (!existsSync(redirect.file)) {
    errors.push(`missing Astro redirect ${redirect.source}`)
    continue
  }
  const html = readFileSync(redirect.file, 'utf8')
  if (!html.includes(`http-equiv="refresh" content="0;url=${redirect.destination}"`)) {
    errors.push(`${redirect.source} does not redirect to ${redirect.destination}`)
  }
  if (!html.includes('<meta name="robots" content="noindex">')) errors.push(`${redirect.source} redirect is indexable`)
  if (!html.includes(`rel="canonical" href="https://www.deepseek-harness-docs.com${redirect.destination}"`)) {
    errors.push(`${redirect.source} redirect has the wrong canonical`)
  }
}
if (JSON.stringify(redirects) !== JSON.stringify(vercel)) errors.push('vercel redirects differ from config/redirects.json')
const sources = new Set(redirects.map(item => item.source))
for (const redirect of redirects) {
  if (pageRoutes.has(redirect.source)) errors.push(`redirect shadows page ${redirect.source}`)
  if (!indexable.has(redirect.destination)) errors.push(`${redirect.source} targets missing or noindex page ${redirect.destination}`)
  if (!redirect.permanent) errors.push(`${redirect.source} is not permanent`)
  if (redirect.source === redirect.destination) errors.push(`${redirect.source} redirects to itself`)
  if (sources.has(redirect.destination)) errors.push(`${redirect.source} creates a redirect chain through ${redirect.destination}`)
}
if (sources.size !== redirects.length) errors.push('redirect sources are duplicated')
if (errors.length > 0) throw new Error(`docs:routes failed:\n- ${errors.join('\n- ')}`)
console.log(`docs:routes: ${pages.length} Astro pages, ${astroRedirects.length} local entry redirects, and ${redirects.length} one-hop deployment redirects passed.`)
