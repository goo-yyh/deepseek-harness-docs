/** Keep only horizontally overflowing tables in the keyboard and landmark order. */
export function updateScrollRegion(region: HTMLElement): void {
  if (region.scrollWidth > region.clientWidth + 1) {
    region.setAttribute('role', 'region')
    region.setAttribute('tabindex', '0')
    const label = region.dataset.scrollLabel || (region.ownerDocument.documentElement.lang.startsWith('en')
      ? 'Scrollable table'
      : '可横向滚动的表格')
    region.setAttribute('aria-label', label)
  } else {
    region.removeAttribute('role')
    region.removeAttribute('tabindex')
    region.removeAttribute('aria-label')
  }
}

export function initTableScroll(): void {
  const regions = Array.from(document.querySelectorAll<HTMLElement>('.docs-table-scroll'))
  if (typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const element = entry.target as HTMLElement
      const region = element.classList.contains('docs-table-scroll') ? element : element.parentElement
      if (region?.classList.contains('docs-table-scroll')) updateScrollRegion(region)
    }
  })
  for (const region of regions) {
    updateScrollRegion(region)
    observer.observe(region)
    if (region.firstElementChild) observer.observe(region.firstElementChild)
  }
}
