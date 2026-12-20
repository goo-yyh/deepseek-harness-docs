import { derived } from '../../scripts/locales'
import copy from '../../config/site-info.json'

export const contactEmail = 'goolvyouyou@gmail.com'
export const languages = [
  { locale: 'zh-CN', route_prefix: '', native_label: '简体中文' },
  { locale: 'en-US', route_prefix: '/en', native_label: 'English' },
  ...derived,
].map(({ locale, route_prefix, native_label }) => {
  const labels = copy[locale as keyof typeof copy]
  if (!labels) throw new Error('Missing site information for ' + locale)
  return { locale, prefix: route_prefix, name: native_label, href: route_prefix + '/site-info', labels }
})
