/** Keep semantic tables intact while providing a keyboard-scrollable surface. */
export default function rehypeTableScroll() {
  return (tree, file) => {
    const head = file.data?.astro?.frontmatter?.head
    const locale = Array.isArray(head)
      ? head.find(entry => entry?.attrs?.property === 'og:locale')?.attrs.content
      : /(?:^|\/)en\//.test((file.path ?? '').replaceAll('\\', '/')) ? 'en_US' : 'zh_CN'
    const label = ({
      en_US: 'Scrollable table', zh_TW: '可橫向捲動的表格', ja_JP: '横にスクロールできる表',
      ko_KR: '가로로 스크롤할 수 있는 표', ru_RU: 'Таблица с горизонтальной прокруткой',
      es_ES: 'Tabla con desplazamiento horizontal', fr_FR: 'Tableau à défilement horizontal',
      de_DE: 'Horizontal scrollbare Tabelle', pt_PT: 'Tabela com deslocamento horizontal',
      id_ID: 'Tabel yang dapat digulir secara horizontal', vi_VN: 'Bảng có thể cuộn ngang',
      tr_TR: 'Yatay kaydırılabilir tablo',
    })[locale] ?? '可横向滚动的表格'

    function visit(node) {
      if (!Array.isArray(node.children)) return
      node.children = node.children.map((child) => {
        if (child.type === 'element' && child.tagName === 'table') {
          return {
            type: 'element',
            tagName: 'div',
            properties: { className: ['docs-table-scroll'], role: 'region', tabIndex: 0, ariaLabel: label, 'data-scroll-label': label },
            children: [child],
          }
        }
        visit(child)
        return child
      })
    }
    visit(tree)
  }
}
