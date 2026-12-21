import { writeFileSync } from 'node:fs'
import { pageDigests, recordChanges, type ModificationHistory } from './page-modifications.ts'
import { readJson, stableJson, type ContentMap, type SeoMetadata } from './projection-model.ts'
import { derived } from './locales.ts'
import configured from '../config/docs-locales.json'

const file = 'config/page-modifications.json'
const date = process.argv[2]
if (!date || process.argv.length !== 3 || date > new Date().toISOString().slice(0, 10)) {
  throw new Error('Pass the actual UTC change date as YYYY-MM-DD. Future dates are invalid.')
}
if (configured.length !== derived.length || configured.some(x => !derived.some(y => x.locale === y.locale))) {
  throw new Error('Project all configured languages before updating page dates.')
}
const previous = readJson<ModificationHistory>(file)
const digests = pageDigests(readJson<ContentMap>('config/content-map.json'), readJson<SeoMetadata>('config/seo-metadata.json'))
const updated = recordChanges(digests, previous, date)
writeFileSync(file, stableJson(updated))
console.log('sitemap:record:', Object.keys(updated).filter(p => updated[p] !== previous[p]).length, 'new or changed pages,', digests.size, 'active pages.')
