import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import { unified } from '@astrojs/markdown-remark'
import remarkMermaid from './src/integrations/remark-mermaid.mjs'
import rehypeHeadingAnchors from './src/integrations/rehype-heading-anchors.mjs'
import rehypeTableScroll from './src/integrations/rehype-table-scroll.mjs'
import { buildStarlightSidebar } from './scripts/navigation-model.ts'
import { derived } from './scripts/locales.ts'

const root = new URL('.', import.meta.url).pathname
const contentMap = JSON.parse(readFileSync(resolve(root, 'config/content-map.json'), 'utf8'))
const navigation = JSON.parse(readFileSync(resolve(root, 'config/navigation.json'), 'utf8'))
const seo = JSON.parse(readFileSync(resolve(root, 'config/seo-metadata.json'), 'utf8'))
const sidebar = buildStarlightSidebar(navigation, contentMap, seo, derived)

export default defineConfig({
  site: 'https://www.deepseek-harness-docs.com',
  output: 'static',
  // A single 200+ MB content module exhausts V8 when all locales are built.
  experimental: { collectionStorage: 'chunked' },
  trailingSlash: 'never',
  redirects: {
    '/': '/start',
    '/en': '/en/start',
    ...Object.fromEntries(derived.map(({ route_prefix }) => [route_prefix, route_prefix + '/start'])),
    ...Object.fromEntries(derived.filter(({ source }) => source === 'zh-CN')
      .map(({ route_prefix }) => [route_prefix + '/api/cordis/inherited', '/en/api/cordis/inherited'])),
    '/api/cordis/inherited': '/en/api/cordis/inherited',
  },
  build: { format: 'directory' },
  markdown: { processor: unified({ remarkPlugins: [remarkMermaid], rehypePlugins: [rehypeHeadingAnchors, rehypeTableScroll] }) },
  integrations: [
    starlight({
      title: 'DeepSeek Harness Docs',
      description: 'Multilingual documentation for DeepSeek Harness.',
      favicon: '/favicon.svg',
      locales: {
        root: { label: '简体中文', lang: 'zh-CN' },
        en: { label: 'English', lang: 'en-US' },
        ...Object.fromEntries(derived.map(({ route_prefix, native_label, locale }) =>
          [route_prefix.slice(1), { label: native_label, lang: locale }])),
      },
      defaultLocale: 'root',
      sidebar,
      social: [{ icon: 'github', label: 'DeepSeek Harness on GitHub', href: 'https://github.com/deepseek-ai/deepseek-harness' }],
      lastUpdated: false,
      credits: false,
      customCss: ['./src/styles/docs.css'],
      components: {
        Head: './src/components/Head.astro',
        Header: './src/components/DocsHeader.astro',
        Sidebar: './src/components/DocsSidebar.astro',
        MarkdownContent: './src/components/DocsContent.astro',
        Pagination: './src/components/TopicPagination.astro',
        TableOfContents: './src/components/PageOutline.astro',
        SocialIcons: './src/components/HeaderContact.astro',
        LanguageSelect: './src/components/LanguageSwitcher.astro',
        ThemeSelect: './src/components/ThemeToggle.astro',
      },
    }),
  ],
})
