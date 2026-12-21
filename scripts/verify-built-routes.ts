import desktop from '../config/desktop-download.json'
import { derived } from './locales.ts'
import { publicPages } from './public-pages.ts'
import { buildRelatedRoutes } from './related-pages.ts'
import { languages, contactEmail } from '../src/integrations/site-info.ts'
import { adConfig, client } from '../src/integrations/adsense.ts'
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
const related = buildRelatedRoutes(contentMap.target_pages)
const allowed = new Set([resolve(dist, '404.html'), ...astroRedirects.map(item => item.file)])
const { verify, slot } = adConfig(true, process.env)
if (readFileSync(resolve(dist, 'ads.txt'), 'utf8').trim() !== 'google.com, ' + client.slice(3) + ', DIRECT, f08c47fec0942fa0') {
  errors.push('ads.txt does not match the AdSense publisher')
}
for (const { href, locale } of languages) {
  const file = resolve(dist, href.slice(1), 'index.html')
  if (allowed.has(file) || pageRoutes.has(href) || redirects.some(item => item.source === href)) {
    errors.push('site information route conflict ' + href)
  }
  allowed.add(file)
  const html = readFileSync(file, 'utf8')
  if (!html.includes('lang="' + locale + '"') || !html.includes('name="robots" content="noindex, follow"')
    || !html.includes('mailto:' + contactEmail) || !html.includes('Copyright (c) 2026 DeepSeek')
    || !html.includes('https://myadcenter.google.com/') || html.includes('data-pagefind-body')
    || html.includes('adsbygoogle')) errors.push('invalid site information ' + href)
}
if (!pages.some(page => page.kind === 'desktop-download')) errors.push('missing desktop download route')
for (const { route, locale, kind } of pages) {
  const path = resolve(dist, route.slice(1), 'index.html')
  if (allowed.has(path)) errors.push(`duplicate route ${route}`)
  allowed.add(path)
  if (!existsSync(path)) errors.push(`missing ${route}`)
  else {
    const html = readFileSync(path, 'utf8')
    const info = languages.find(item => item.locale === locale)!
    const targets = related.get(route.slice(info.prefix.length)) ?? []
    if (targets.length || html.includes('class="related-links')) {
      const expected = targets.map(target => info.prefix + target)
      // The sidebar intentionally includes all pages. Check the reading area
      // for repeats in body links (including fragments), siblings or pagination.
      const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? ''
      const nav = main.match(/<nav class="related-links\b[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? ''
      const hrefs = (markup: string) => [...markup.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(match => match[1])
      if (JSON.stringify(hrefs(nav)) !== JSON.stringify(expected)) errors.push(route + ' incorrect related links')
      const paths = hrefs(main).map(href => href.split(/[?#]/, 1)[0])
      for (const href of expected) {
        if (!indexable.has(href) || paths.filter(path => path === href).length !== 1) {
          errors.push(`${route} missing, repeated or non-indexable related link: ${href}`)
        }
      }
    }
    for (const suffix of ['', '#privacy', '#license']) {
      if (!html.includes('href="' + info.href + suffix + '"')) errors.push(route + ' missing site information link ' + suffix)
    }
    const verification = html.match(/<meta name="google-adsense-account"[^>]*>/g) ?? []
    if (verification.length !== Number(verify) || (verify && !verification[0]?.includes(client))) {
      errors.push(route + ' incorrect AdSense verification')
    }
    const showUnit = Boolean(slot) && kind !== 'desktop-download' && indexable.has(route)
    if (html.includes('pagead2.googlesyndication.com') !== showUnit) errors.push(route + ' incorrect AdSense loader')
    if (kind !== 'desktop-download') continue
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
