# DeepSeek Harness Structured Docs

这是一个基于 DeepSeek Harness 官方中英文文档构建的结构化检索站。站点使用
Astro + Starlight，将锁定的官方 Markdown 按完整语义段落投影到新的任务型菜单和
路由；不改写官方正文，也不复制官方 Guide / Development / Reference 页面边界。

## 阅读文档

| 任务 | 简体中文 | English |
| --- | --- | --- |
| 打开文档并选择语言 | [开始使用](https://www.deepseek-harness-docs.com/start) | [Getting started](https://www.deepseek-harness-docs.com/en/start) |
| 安装桌面端 | [macOS 与 Windows](https://www.deepseek-harness-docs.com/start/desktop) | [Desktop downloads](https://www.deepseek-harness-docs.com/en/start/desktop) |
| 配置模型 | [模型与提供商](https://www.deepseek-harness-docs.com/start/models) | [Models and providers](https://www.deepseek-harness-docs.com/en/start/models) |

## 产品范围

- 简体中文使用根路由，English 使用 `/en/`。
- 繁體中文位于 `/zh-TW/`。其他译本使用 `/ja/`、`/ko/`、`/ru/`、`/es/`、`/fr/`、`/de/`、`/pt/`、`/id/`、`/vi/`、`/tr/`，保留同一页面的路径。
- 每次构建根据实际译文覆盖情况生成语言菜单。仅完整语言进入构建，当前页数和索引范围见 `reports/seo-audit.json`。

## 维护译本

运行 `pnpm run docs:sync translate`，刷新中英文投影、增量翻译、重新生成各语言页面并审核覆盖范围。仅缺失或无效的词条会调用已登录的 Codex CLI 并消耗额度。单个进程默认使用 4 个并行任务，可通过 `TRANSLATION_WORKERS` 调整。中断后用同一命令续跑，避免同时启动两个写词典的进程。

仅检查时运行 `pnpm run docs:sync translate --check-only`。此命令重新生成投影，不调用模型，也不写词典。完整同步要求所有配置语言都通过检查。再运行 `pnpm run build`，复核正文、页面切换与搜索。

繁中使用 OpenCC 1.4.1 的 s2twp 从简中生成。其他语言的导航、元数据和正文取自英文投影，按原文键保存到 `translations/<locale>.json`。技术词汇和各语种用法见 `scripts/translation-units.ts` 和 `config/translation-style.json`。代码、链接目标和结构由投影程序维护。译文是本站派生内容，不修改 `docs/`。Cordis 继承 API 的官方来源只有英文。本站使用 `translations/zh-CN.json` 翻译该页，再从简中生成繁中。源段指纹变化时，先对照原文审核译文并更新 `content-map.json` 中的 `local_translation`，保留官方来源与配对记录。

站点提供七组自己的信息架构：开始使用、核心机制、构建与扩展、运行与编排、
API 与类型、示例索引、版本变化。重新组织页面只能提高独立用途与可发现性，不能
保证 Google/Bing 收录或选择本站 canonical。

## 上游内容与许可

内容来自
[`deepseek-ai/deepseek-harness`](https://github.com/deepseek-ai/deepseek-harness)。
`config/upstream-lock.json` 固定上游 commit、Git tree、control、Git blob、SHA-256 和
byte length；`config/docs-manifest.json` 维护上游 page identity 与中英配对。

上游资料按仓库内 `LICENSE` 的 MIT License 使用，归属见 `NOTICE.md`。公开文档页面
不展示来源归属区块或上游 source metadata；内部锁和投影收据继续保留完整溯源。

## AdSense 与站点说明

所有公开语言的页脚都链接到本语言的 `/site-info`。此页展示独立运营说明、联系方式、隐私政策和仓库内的 MIT 许可，不进入文档搜索和站点地图。文案在 `config/site-info.json`。

本站与 `codex_doc_cn` 共用发布商账号。公开的 `public/ads.txt` 和 Vercel Production 构建生成的 `google-adsense-account` 元标记用于审核，无须加载广告脚本。默认关闭投放，审核通过也不会自动开启。

如需投放，先确认 AdSense 中该站点已就绪、自动广告关闭，并按地区配置[用户同意管理](https://support.google.com/adsense/answer/13554116)。在 Vercel Production 设置手动展示广告单元的十位数字 `ADSENSE_SLOT` 和 `ADSENSE_ENABLED=true`，重新构建。删除开关或设为 `false` 并重新构建即可停用。

仅正式域名下正文高度达到两个视口的可索引文档允许在文末加载一个广告单元。桌面下载页、站点说明、404、本地开发、预览域名和自动化测试均不加载广告。验证开关时使用模拟请求，避免向 Google 发送测试展示或点击。

## 内容投影

真值层如下：

- `config/source-segments.json`：从锁定 Markdown AST 确定性提取的 segment。
- `config/content-map.json`：target page、neutral route、segment owner 和 page kind。
- `config/navigation.json`：七组菜单和顺序。
- `config/seo-metadata.json` 保存基础标题与描述、收录设置和英文搜索专用的 `search` 字段。调整搜索文案时保留导航和翻译使用的基础字段。
- `config/content-map.json` 的 `related_page_ids` 通过页面标识关联读者可继续访问的主题，显示时使用当前语言的导航标签。
- 英文派生语言的搜索标题和摘要单独存放在 `translations/search/<locale>.json`，按页面 ID 关联。繁中搜索文案从已审核的简中 `search` 经 OpenCC 和搜索术语表生成。更新原文或页面时复核 13 种语言的对应搜索文案。同步更新 `projection-lock.json` 中的 `seo_metadata` 及 `search_translations`，后者按配置顺序对语言与文案组成的对象计算哈希。
- `config/page-modifications.json` 按语言和路径记录内容指纹与实际修改日期。
- `config/redirects.json`：旧 URL 迁移。
- `config/projection-lock.json`：projector/framework 版本和输入 hash。
- `config/projection-state/`：各 locale 的目标 route/segment receipt。

每个 segment 只能有一个 primary owner，覆盖率必须为 100%，target page 也不能完整
复刻某一个官方 source page 的有序 segment inventory。`src/content/docs/` 是忽略的
确定性生成树，不是内容真值。

## 本地开发

要求 Node.js `>=22.19.0` 和 `package.json` 固定的 pnpm 版本。

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

默认地址：`http://127.0.0.1:5173`。

## 验证与构建

```bash
pnpm test
pnpm exec tsc --noEmit
pnpm run docs:check
pnpm run content:segments
pnpm run content:project
pnpm run content:audit
pnpm run check
pnpm run build
pnpm run seo:audit
pnpm run docs:routes
```

`build` 会顺序执行 source lock、segment、projection、Astro check/build、sitemap、SEO、
IndexNow dry-run、route 和 fragment 门禁。当前关键输出：

- `reports/content-projection-audit.json`
- `reports/projection-output.json`
- `reports/seo-audit.json`
- `dist/sitemap.xml` 及其列出的 `dist/sitemap-<locale>.xml`

构建还会生成 Pagefind 搜索，并验证 404、Mermaid、图片、内部锚点、canonical、
hreflang、robots、Open Graph、Twitter、JSON-LD、旧链接跳转和各语言的相关主题链接。

### 按页登记修改时间

在完成所有语言的投影后，若正文、译文、搜索元数据、相关链接、图片或下载内容有实质变化，
运行 `pnpm run sitemap:record YYYY-MM-DD`，日期填写本次实际修改的 UTC 日期。
如果有多批不同日期的变更，按时间顺序在每批投影完成后分别登记。复查并随改动提交
`config/page-modifications.json`。内容未变的页面保留原日期，正常构建只读校验，不会刷新日期。
初始日期依据本仓库的历史投影清单、分段内容和元数据变更记录，新增译文和下载页面按首次发布版本登记。

在 Search Console 提交根索引 `/sitemap.xml`，按其列出的子地图查看各语言的处理状态。
根索引和语言文件都位于站点根目录。每个可索引网址只出现在本语言的子地图，且保留完整的跨语言关系。
IndexNow 仅从校验通过的本地产物读取页面网址，并在发送前逐一核对线上索引及全部子地图。

## Vercel 与 Analytics

Vercel 使用：

- Install Command：`pnpm install --frozen-lockfile`
- Build Command：`pnpm run build`
- Output Directory：`dist`

`src/components/Head.astro` 通过 `@vercel/analytics/astro` 全局注入一次 Web
Analytics。仓库改动本身不能证明 Production 已部署或 Analytics 已在线收数；需要在
exact commit 部署成功后进行线上验证。

## 上游同步

使用 `.agents/skills/diff-translation/SKILL.md` 检查上游更新。

```bash
python3 .agents/skills/diff-translation/scripts/snapshot_manager.py check \
  --repo-root . --require-update
```

完整流程为 `prepare` → `discover` → `apply` → 投影核对 → `translate` → 浏览器验证
→ `verify` → `result` → 自动提交并推送到 `main` → 核对 Vercel 生产部署 → 提交 IndexNow。
仅检查、本地任务、单独翻译或没有变更时不发布。官方中文和英文只复制冻结 Git blob；catalog/control/license 或
segment ownership 漂移会 fail closed。新 segment 不会被自动分配到 target page。

## IndexNow

所有权文件：

`https://www.deepseek-harness-docs.com/3ad568e2babd4212b27130365f0c7a16.txt`

本地构建只执行 dry-run：

```bash
pnpm run build
```

完整同步由技能的 `scripts/publish.py` 自动执行。它会等待生产域名指向本次提交，
核对线上密钥、站点地图和各语言入口的 canonical，再调用以下命令。已有提交回执时请勿重复发送。

```bash
pnpm run indexnow:submit
```

HTTP `200`/`202` 只表示接收或等待验证，不代表抓取、收录、canonical 选择或排名。

## 主要目录

- `docs/`：锁定的官方中文/英文 Markdown、图片和 pairing records。
- `config/`：上游、segment、投影、导航、SEO、redirect 和 locale 真值。
- `scripts/`：source capture、projector、审计、sitemap、路由与 IndexNow。
- `src/`：Astro/Starlight content schema、组件、样式和 Markdown integration。
- `public/`：robots、品牌资源和 IndexNow key。
- `.agents/skills/diff-translation/`：官方中英文同步、多语言增量翻译、验证与恢复流程。
- `specs/0002.md`：本次产品方向和迁移实施方案。
