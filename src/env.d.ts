// Starlight supplies these values to the site's component overrides.
declare namespace App {
  interface Locals {
    starlightRoute: Pick<import('@astrojs/starlight/route-data').StarlightRouteData, 'id' | 'locale' | 'lang' | 'sidebar' | 'pagination'>
    t(key: 'languageSelect.accessibleLabel'): string
  }
}

declare module 'virtual:starlight/user-config' {
  const config: { locales: Record<string, { label: string; lang: string }> }
  export default config
}
