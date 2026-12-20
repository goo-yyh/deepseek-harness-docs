// Public publisher ID. Keep the seller in public/ads.txt in sync.
export const client = 'ca-pub-3170956588756972'

export function adConfig(build: boolean, env: NodeJS.ProcessEnv) {
  const production = build && env.VERCEL_ENV === 'production'
  const enabled = production && env.ADSENSE_ENABLED === 'true'
  const slot = env.ADSENSE_SLOT?.trim()
  if (enabled && !/^\d{10}$/.test(slot ?? '')) {
    throw new Error('Set ADSENSE_SLOT to the 10-digit manual display unit ID before enabling ads')
  }
  return { verify: production, slot: enabled ? slot : undefined }
}
