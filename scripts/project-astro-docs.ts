import OpenCC from 'opencc'
import { markdownDifference } from './audit-translations.ts'
import locales from '../config/docs-locales.json'
import simplifiedChinese from '../translations/zh-CN.json'
import desktop from '../config/desktop-download.json'
import { navigationLabels, transformBody, transformEnglishBody, units } from './translation-units.ts'
import type { DerivedLocale } from './locales.ts'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { rewriteMarkdown } from './markdown-projector.ts'
import { searchMetadata, reviewedSearch, readSearchCopy } from './search-metadata.ts'
import {
  LOCALES,
  SITE_ORIGIN,
  localizedRoute,
  outputMarkdownPath,
  readJson,
  sha256,
  sourceTargetMap,
  stableJson,
  type ContentMap,
  type DocsManifest,
  type LocaleId,
  type LocaleMetadata,
  type SegmentInventory,
  type SeoMetadata,
  type SourceSegment,
  type TargetPage,
} from './projection-model.ts'

const repoRoot = resolve(import.meta.dirname, '..')
const manifest = readJson<DocsManifest>(resolve(repoRoot, 'config/docs-manifest.json'))
const inventory = readJson<SegmentInventory>(resolve(repoRoot, 'config/source-segments.json'))
const contentMap = readJson<ContentMap>(resolve(repoRoot, 'config/content-map.json'))
const seo = readJson<SeoMetadata>(resolve(repoRoot, 'config/seo-metadata.json'))
if (new Set([manifest.upstream_commit, inventory.upstream_commit, contentMap.upstream_commit]).size !== 1) {
  throw new Error('content:project: manifest, segments, and content map commits differ.')
}
const generatedRoot = resolve(repoRoot, 'src/content/docs')
// Refresh translation inputs even when an old dictionary cannot render against
// the new Markdown. Only a full projection replaces the derived locale tree.
const sourcesOnly = process.argv.includes('--sources-only')
if (!sourcesOnly) {
  rmSync(generatedRoot, { recursive: true, force: true })
  rmSync(resolve(repoRoot, 'public/assets/docs'), { recursive: true, force: true })
}

const sourcePageById = new Map(manifest.pages.map(page => [page.id, page]))
const targetBySource = sourceTargetMap(manifest, contentMap)
const segmentByLocaleAndId = new Map(inventory.segments.map(segment => [`${segment.locale}:${segment.segment_id}`, segment]))
const sourceToRoute = new Map<string, { route: string; nativeLocales: Set<LocaleId> }>()
const fragmentToRoute = new Map<string, { route: string; nativeLocales: Set<LocaleId> }>()
const ownerBySegment = new Map(contentMap.target_pages.flatMap(target => target.segments.map(id => [id, target] as const)))
for (const sourcePage of manifest.pages) {
  const target = targetBySource.get(sourcePage.id)
  if (target === undefined) continue
  const nativeLocales = new Set(LOCALES.filter(locale => sourcePage.locales[locale].content_locale === locale || target.local_translation?.locale === locale))
  for (const locale of LOCALES) {
    const source = sourcePage.locales[locale].source
    sourceToRoute.set(source, { route: target.neutral_route, nativeLocales })
    if (source.endsWith('/index.md')) sourceToRoute.set(source.slice(0, -'/index.md'.length), { route: target.neutral_route, nativeLocales })
  }
}
for (const segment of inventory.segments) {
  const target = ownerBySegment.get(segment.segment_id)
  if (target === undefined) continue
  const sourcePage = sourcePageById.get(segment.source_page_id)
  if (sourcePage === undefined) continue
  const nativeLocales = new Set(LOCALES.filter(locale => sourcePage.locales[locale].content_locale === locale))
  const raw = readFileSync(resolve(repoRoot, segment.source_path), 'utf8').slice(segment.start_offset, segment.end_offset)
  for (const match of raw.matchAll(/<a\s+id=["']([^"']+)["']\s*><\/a>/gi)) {
    const fragment = match[1]
    if (fragment !== undefined) fragmentToRoute.set(`${segment.locale}:${segment.source_path}#${fragment}`, { route: target.neutral_route, nativeLocales })
  }
}

function rawSegment(segment: SourceSegment): string {
  const raw = readFileSync(resolve(repoRoot, segment.source_path), 'utf8')
  const projected = raw.slice(segment.start_offset, segment.end_offset).trim()
  if (sha256(projected) !== segment.raw_sha256) {
    throw new Error(`content:project: source drift for ${segment.locale}:${segment.segment_id}.`)
  }
  return rewriteMarkdown(projected, {
    repoRoot,
    sourcePath: segment.source_path,
    locale: segment.locale,
    upstreamCommit: manifest.upstream_commit,
    sourceToRoute,
    fragmentToRoute,
  })
}

function yamlString(value: string): string {
  return JSON.stringify(value)
}

function pageHead(url: string, locale: string, ogLocale: string, metadata: LocaleMetadata, kind: TargetPage['kind'], labels?: Record<string, string>): string {
  const { title, description } = searchMetadata(metadata)
  const indexable = metadata.indexability === 'index'
  const documentTitle = `${title} | DeepSeek Harness Docs`
  const article = indexable && kind !== 'desktop-download'
  const preview = kind === 'desktop-download'
    ? `${SITE_ORIGIN}/images/desktop/feat-plugins-${locale.startsWith('zh-') ? 'zh' : 'en'}.webp`
    : undefined
  const entries: Array<{ tag: string; attrs?: Record<string, string>; content?: string }> = [
    { tag: 'meta', attrs: { name: 'robots', content: indexable ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' : 'noindex, follow' } },
    { tag: 'meta', attrs: { property: 'og:type', content: article ? 'article' : 'website' } },
    { tag: 'meta', attrs: { property: 'og:site_name', content: 'DeepSeek Harness Docs' } },
    { tag: 'meta', attrs: { property: 'og:title', content: documentTitle } },
    { tag: 'meta', attrs: { property: 'og:description', content: description } },
    { tag: 'meta', attrs: { property: 'og:url', content: url } },
    { tag: 'meta', attrs: { property: 'og:locale', content: ogLocale } },
    { tag: 'meta', attrs: { name: 'twitter:card', content: preview ? 'summary_large_image' : 'summary' } },
    { tag: 'meta', attrs: { name: 'twitter:title', content: documentTitle } },
    { tag: 'meta', attrs: { name: 'twitter:description', content: description } },
    {
      tag: 'script',
      attrs: { type: 'application/ld+json' },
      content: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': article ? 'TechArticle' : 'WebPage',
        name: title,
        description,
        url: url,
        inLanguage: locale,
        image: preview,
        license: kind === 'desktop-download' ? undefined : 'https://github.com/deepseek-ai/deepseek-harness/blob/master/LICENSE',
        isPartOf: { '@type': 'WebSite', name: 'DeepSeek Harness Docs', url: `${SITE_ORIGIN}/` },
      }),
    },
  ]
  if (metadata.search) {
    // Starlight replaces matching head entries while preserving the H1 and sidebar.
    entries.push(
      { tag: 'title', content: documentTitle.replaceAll('&', '&amp;').replaceAll('<', '&lt;') },
      { tag: 'meta', attrs: { name: 'description', content: description } },
    )
  }
  if (preview) {
    const alt = locale === 'zh-CN' || locale === 'en-US'
      ? desktop.labels.pluginsAlt[locale] : labels?.[desktop.labels.pluginsAlt['en-US']]
    if (!alt) throw new Error(`Missing download preview description for ${locale}`)
    entries.push(
      { tag: 'meta', attrs: { property: 'og:image', content: preview } },
      { tag: 'meta', attrs: { property: 'og:image:alt', content: alt } },
      { tag: 'meta', attrs: { name: 'twitter:image', content: preview } },
      { tag: 'meta', attrs: { name: 'twitter:image:alt', content: alt } },
    )
  }
  return entries.map((entry) => {
    const lines = [`  - tag: ${entry.tag}`]
    if (entry.attrs !== undefined) {
      lines.push('    attrs:')
      for (const [key, value] of Object.entries(entry.attrs)) lines.push(`      ${key}: ${yamlString(value)}`)
    }
    if (entry.content !== undefined) lines.push(`    content: ${yamlString(entry.content)}`)
    return lines.join('\n')
  }).join('\n')
}

function renderBody(target: TargetPage, locale: LocaleId): string {
  const local = target.local_translation
  if (local && locale === local.locale) {
    const hashes = target.segments.map(id => segmentByLocaleAndId.get(local.source + ':' + id)?.raw_sha256)
    if (target.page_id !== 'cordis-api.inherited' || local.source !== 'en-US' || locale !== 'zh-CN'
        || target.segments.some(id => segmentByLocaleAndId.has(locale + ':' + id))
        || hashes.some(hash => !hash) || sha256(JSON.stringify(hashes)) !== local.source_sha256) {
      throw new Error('Review the local Chinese translation against changed Cordis sources')
    }
    const english = renderBody(target, local.source)
    const dictionary: Record<string, string> = simplifiedChinese
    const translated = transformEnglishBody(english, key => {
      if (!Object.hasOwn(dictionary, key) || !/\p{Script=Han}/u.test(dictionary[key])) {
        throw new Error('Missing Chinese Cordis translation for ' + key)
      }
      return dictionary[key]
    }, url => url.replace(/^\/en\//, '/'))
    const difference = markdownDifference(english, translated)
    if (difference) throw new Error('Cordis Markdown structure changed: ' + difference)
    return translated
  }
  const segments = target.segments.map(id => segmentByLocaleAndId.get(`${locale}:${id}`)).filter((item): item is SourceSegment => item !== undefined)
  const chunks: string[] = []
  let lastSourcePage = ''
  for (const segment of segments) {
    let markdown = rawSegment(segment)
    if (segment.kind === 'title') {
      if (!target.page_id.startsWith('menu.')) continue
      markdown = markdown.replace(/^#\s+/, '## ')
    } else if (target.page_id.startsWith('menu.') && segment.source_page_id !== lastSourcePage) {
      const owner = targetBySource.get(segment.source_page_id)
      const sourcePage = sourcePageById.get(segment.source_page_id)
      if (owner !== undefined && sourcePage !== undefined) {
        chunks.push(`## [${sourcePage.locales[locale].label}](${localizedRoute(owner.neutral_route, locale)})`)
      }
    }
    chunks.push(markdown)
    lastSourcePage = segment.source_page_id
  }
  return chunks.join('\n\n').trim()
}

let written = 0
const outputPages: Array<{ page_id: string; locale: LocaleId; route: string; output: string; output_sha256: string; segment_ids: string[]; translated_from?: LocaleId }> = []
for (const target of contentMap.target_pages) {
  for (const locale of LOCALES) {
    const metadata = seo.pages[target.page_id]?.[locale]
    if (metadata === null || metadata === undefined) continue
    const indexable = metadata.indexability === 'index'
    if (indexable) reviewedSearch(metadata.search, localizedRoute(target.neutral_route, locale))
    // The download screen uses its reviewed description as the lead. Its controls are rendered by Astro.
    const body = target.kind === 'desktop-download' ? metadata.description : renderBody(target, locale)
    const frontmatter = [
      '---',
      `title: ${yamlString(metadata.title)}`,
      `description: ${yamlString(metadata.description)}`,
      ...(target.kind === 'desktop-download' ? ['tableOfContents: false'] : []),
      'editUrl: false',
      `pagefind: ${indexable ? 'true' : 'false'}`,
      'lastUpdated: false',
      'head:',
      pageHead(SITE_ORIGIN + localizedRoute(target.neutral_route, locale), locale, locale.replace("-", "_"), metadata, target.kind),
      '---',
      '',
    ].join('\n')
    const output = outputMarkdownPath(repoRoot, target.neutral_route, locale)
    mkdirSync(dirname(output), { recursive: true })
    const projected = `${frontmatter}${body}\n`
    writeFileSync(output, projected)
    outputPages.push({
      page_id: target.page_id,
      locale,
      route: localizedRoute(target.neutral_route, locale),
      output: output.slice(repoRoot.length + 1),
      output_sha256: sha256(projected),
      segment_ids: target.segments,
      translated_from: target.local_translation?.locale === locale ? target.local_translation.source : undefined,
    })
    written += 1
  }
}

writeFileSync(resolve(repoRoot, 'reports/projection-output.json'), stableJson({
  schema_version: 1,
  upstream_commit: manifest.upstream_commit,
  target_page_count: contentMap.target_pages.length,
  generated_locale_pages: written,
  generated_tree_sha256: sha256(stableJson(contentMap.target_pages.map(page => ({ page_id: page.page_id, route: page.neutral_route, segments: page.segments })))),
  pages: outputPages,
}))
console.log(`content:project: generated ${written} Astro/Starlight locale pages from ${contentMap.target_pages.length} target identities.`)
if (sourcesOnly) process.exit(0)

const converter = new OpenCC('s2twp.json')
const taiwanTerms: Record<string,string> = {
  '仅在通过加载器启动时可用':'僅在透過載入器啟動時可用', '当前实例':'目前的實例',
  '首个有效返回值':'第一個有效的回傳值', '刷新服务绑定':'更新服務繫結',
  '进程收到信号，正在退出':'處理程序收到訊號，正在結束執行',
  '通过这些句柄访问运行中的上下文图':'透過這些控制代碼存取執行中的上下文圖',
  '还可以通过插件扩展工作区功能':'也可以透過外掛擴充工作區功能',
  '密钥是只写的。保存后，页面只会收到脱敏描述符，永远不会收到明文密钥。':
    '金鑰只能寫入，無法讀回。儲存後，頁面只會收到已遮蔽敏感資訊的描述資料，絕不會收到明文金鑰。',
  '已保存凭据仍保持只写':'已儲存的認證資訊仍只能寫入，無法讀回',
  '只写存储':'唯寫儲存空間', '只读取':'只讀取', '只读':'唯讀',
  // Protect the adverb 只 from being interpreted as a classifier.
  是只读:'是唯讀', 是只:'是只', 这只:'這只', 切换只:'切換只', 失败只:'失敗只', 最多只:'最多只',
  和面向:'和面向', 和面板:'和面板', 用户:'使用者', 账:'帳',
  配置文件系统:'設定檔案系統', 配置文件:'設定檔', 配置:'設定', 访问:'存取', 反馈:'回饋',
  仓库:'儲存庫', 全局:'全域', 控件:'控制項', 文档:'文件', 默认:'預設', 代码:'程式碼',
  权限:'權限', 视频:'影片', 链接:'連結', 文件夹:'資料夾', 软件:'軟體', 平台:'平台',
  本地化:'在地化', 本地时间:'當地時間', 本地时钟:'本機時鐘', 本地:'本機',
  工作流程:'工作流程', 工作流:'工作流程', 工作区:'工作區', 构建:'建置', 示例:'範例',
  自定义:'自訂', 审查:'審查', 批准:'核准', 网络:'網路', 发送:'傳送', 教程:'教學',
  实例:'實例', 适配器:'轉接器', 响应:'回應', 凭据:'認證資訊', 获取可用模型:'取得可用模型',
  'settings 只保留它的凭据引用':'settings 中只保留指向該認證資訊的參照',
}
function taiwanConverter(glossary: Record<string, string>) {
  const termPattern = new RegExp(Object.keys(glossary).sort((a,b)=>b.length-a.length).join('|'),'g')
  return (text: string) => {
    const terms: string[] = []
    const masked = text.replace(termPattern, key => '\uE000' + (terms.push(glossary[key]) - 1) + '\uE001')
    return converter.convertSync(masked).replace(/\uE000(\d+)\uE001/g, (_, id) => terms[Number(id)])
  }
}
const traditional = taiwanConverter(taiwanTerms)
// Search copy has its own terminology. Preserve the reviewed body and navigation.
const traditionalSearch = taiwanConverter({
  ...taiwanTerms,
  前台:'前景', 后台:'背景', 会话日志中记录的:'工作階段記錄中的', 包的目录结构:'套件的目錄結構',
  实验性包:'實驗性套件', 独立成包:'獨立封裝成套件', 计划模式:'計畫模式', 会话固定:'工作階段釘選',
  固定的会话:'釘選的工作階段', 图标:'圖示', 排查:'排解',
  智能体:'智能體', 会话:'工作階段', 运行时:'執行階段', 上下文:'上下文', 跟踪:'追蹤', 通过:'透過',
  评审:'審查', 接入:'串接', 并为:'並為', 参数:'參數', 校验:'驗證', 代理:'代理伺服器',
  终端:'終端機', 插件包:'外掛套件', 工作区包:'工作區套件',
  的包:'的套件', 按包:'依套件', 扩展功能:'擴充功能', 扩展:'擴充', 实现:'實作', 当前:'目前',
  流式:'串流', 返回:'回傳', 热重载:'熱重新載入', 注册表:'登錄表', 文本:'文字', 脱敏:'遮蔽敏感資訊',
  消息块:'訊息區塊', 提示词:'提示詞', 组装:'組合', 标识:'識別碼', 进程:'處理程序', 进程句柄:'處理程序控制代碼',
  超时:'逾時', 补丁:'修補檔', 审批:'核准', 审计:'稽核', 内存:'記憶體', 获取:'取得',
  客户端:'用戶端', 协议:'通訊協定', 地址:'位址', 右侧边栏:'右側邊欄', 标签页:'分頁', 复用:'重複使用',
  反向代理:'反向代理伺服器', 首个:'第一個', 编写:'撰寫', 句柄:'控制代碼', 编排:'協調',
  日志:'記錄', 会话日志:'工作階段記錄', 查找:'尋找', 提供方:'提供者', 宿主:'主機端',
})
const active: DerivedLocale[] = []
const labels = navigationLabels()
const fragments = new Map<string, Set<string>>()
const required = units(fragments)
const routes = new Set(contentMap.target_pages.map(page=>page.neutral_route))
for (const config of locales) {
  const {locale,route_prefix,og_locale} = config
  const source = config.source as LocaleId
  const path = resolve(repoRoot,'translations',locale+'.json')
  const dictionary:Record<string,string> = existsSync(path) ? readJson(path) : {}
  if (source === 'en-US') {
    const missing = required.filter(key=>!Object.hasOwn(dictionary,key) || !dictionary[key]?.trim())
    if (missing.length) {
      console.log(locale, 'pending', missing.length, 'of', required.length)
      continue
    }
  }
  const translate = (text:string) => source === 'zh-CN' ? traditional(text) : dictionary[text]
  const searchCopy = source === 'en-US' ? readSearchCopy(locale) : undefined
  const item:DerivedLocale = {...config,source,pages:{},labels:Object.fromEntries(
    [...labels].map(([en,zh])=>[en,translate(source === 'zh-CN'?zh:en)])
  )}
  function localLink(url:string) {
    const neutral = source === 'en-US' ? url.replace(/^\/en\//,'/') : url
    return routes.has(neutral.split(/[?#]/)[0]) ? route_prefix+neutral : url
  }
  for (const target of contentMap.target_pages) {
    const meta = seo.pages[target.page_id]?.[source]
    if (!meta) continue
    const {indexability}=meta
    const title=translate(meta.title)
    // Some source excerpts begin with an empty Markdown heading anchor.
    const description=translate(meta.description).replace(/^<a id="[^"]+">\s*<\/a>\s*/, '')
    const route=route_prefix+target.neutral_route
    const search = indexability === 'index' ? reviewedSearch(
      searchCopy ? searchCopy[target.page_id] : meta.search && {
        title: traditionalSearch(meta.search.title),
        description: traditionalSearch(meta.search.description),
      }, route) : undefined
    item.pages[target.page_id]={title,description,indexability,search}
    const original=readFileSync(outputMarkdownPath(repoRoot,target.neutral_route,source),'utf8')
    const transform = source === 'en-US' ? transformEnglishBody : transformBody
    const sourceBody = original.slice(original.indexOf('\n---\n') + 5)
    const neutralBody = transform(sourceBody, translate, url => url)
    const difference = markdownDifference(sourceBody, neutralBody)
    if (difference) throw new Error(`content:project: ${route} altered the Markdown structure: ${difference}`)
    const body = transform(sourceBody, translate, localLink,
      source === 'en-US' ? new Set(fragments.get(target.neutral_route)) : undefined)
    const projected=[
      '---', 'title: '+yamlString(title), 'description: '+yamlString(description),
      ...(target.kind === 'desktop-download' ? ['tableOfContents: false'] : []),
      'editUrl: false','pagefind: '+(indexability==='index'),'lastUpdated: false','head:',
      pageHead(SITE_ORIGIN+route,locale,og_locale,item.pages[target.page_id],target.kind,item.labels),'---',body,
    ].join('\n')
    const output=resolve(generatedRoot,route.slice(1)+'.md')
    mkdirSync(dirname(output),{recursive:true})
    writeFileSync(output,projected)
  }
  active.push(item)
  console.log(locale, Object.keys(item.pages).length, 'translated pages')
}
mkdirSync(resolve(repoRoot,'.cache'),{recursive:true})
writeFileSync(resolve(repoRoot,'.cache/projected-locales.json'),stableJson(active))
