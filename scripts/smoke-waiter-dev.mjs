// Usage: node scripts/smoke-waiter-dev.mjs <container-id from yc get waiter-dev in the verified Dev folder>
// Anonymous direct YSC HTTPS only. No DB credentials, browser, cookies or mutations.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const id = process.argv[2]
assert(process.argv.length === 3 && /^bba[a-z0-9]{17}$/.test(id ?? ''), 'Pass the verified YSC container ID (not a URL)')
assert(process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0', 'TLS certificate verification must remain enabled')
const base = new URL(`https://${id}.containers.yandexcloud.net/`)
const fixture = JSON.parse(await readFile(new URL('../prisma/waiter-menu-fixtures.json', import.meta.url), 'utf8'))
assert(fixture.testData && fixture.categories.length === 11, 'Expected agreed synthetic catalog')
const firstDish = fixture.categories[0].items[0].name
const names = fixture.categories.flatMap(c => c.items.map(item => item.name))
assert(names.length === 33 && new Set(names).size === 33, 'Expected distinct 33 synthetic dishes')
const measurements = []
const timeout = 60_000
const maxBody = 3 * 1024 * 1024
let step = 'startup'
const sha = data => createHash('sha256').update(data).digest('hex')

async function get(path, label, mime, status = 200) {
  step = label
  const url = new URL(path, base)
  assert(url.origin === base.origin && !url.username && !url.password, 'Refusing off-origin request')
  assert(measurements.length < 36, 'Request budget exceeded')
  const start = performance.now()
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(timeout), credentials: 'omit' })
  const headersMs = performance.now() - start
  assert(res.status === status, `expected ${status}, got ${res.status}`)
  assert(mime.test(res.headers.get('content-type') ?? ''), 'unexpected content type')
  const bytes = []
  let length = 0
  for await (const chunk of res.body) {
    length += chunk.length
    assert(length <= maxBody, 'oversized response')
    bytes.push(chunk)
  }
  assert(length > 0, 'empty response')
  measurements.push({ label, status, headersMs: Math.round(headersMs), totalMs: Math.round(performance.now() - start), bytes: length })
  return Buffer.concat(bytes, length)
}
function rendered(html) { return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '') }
function checkHome(html) {
  const page = rendered(html)
  assert((page.match(/<section\b[^>]*\bid="category-\d+"/g) ?? []).length === fixture.categories.length, 'SSR category section count does not match')
  for (const { name } of fixture.categories) assert(page.includes('>'+name+'</h2>'), 'SSR category heading missing')
  for (const name of names) assert(page.includes('>'+name+'</span>'), 'SSR dish card missing')
}
async function sameFile(path, local, label, mime) {
  const remote = await get(path, label, mime)
  assert(sha(remote) === sha(await readFile(new URL(local, import.meta.url))), 'asset SHA-256 differs from checkout')
}
async function run() {
  const html = (await get('/', 'catalog-first', /text\/html/i)).toString()
  checkHome(html)
  for (let i=1; i<=2; i++) checkHome((await get('/', `catalog-repeat-${i}`, /text\/html/i)).toString())
  const rows = JSON.parse(await get('/api/dishes?query='+encodeURIComponent(firstDish.toLowerCase()), 'search-hit', /application\/json/i))
  assert(Array.isArray(rows) && rows.length === 1 && rows[0].name === firstDish && rows[0].isPublished === true, 'unexpected synthetic search result')
  const dish = rows[0].id
  assert(Number.isSafeInteger(dish) && dish > 0, 'unexpected dish ID')
  const missing = JSON.parse(await get('/api/dishes?query=waiter-smoke-no-match-544', 'search-miss', /application\/json/i))
  assert(Array.isArray(missing) && missing.length === 0, 'search filter did not exclude unrelated dishes')
  const details = JSON.parse(await get('/api/dishes/'+dish, 'dish-api', /application\/json/i))
  assert(details.id === dish && typeof details.description === 'string' && details.description.length > 10 &&
    Array.isArray(details.ingredients) && details.ingredients.length && Array.isArray(details.allergens), 'invalid detail contract')
  const deepPath = '/?item='+dish
  const deep = (await get(deepPath, 'dish-deep-link', /text\/html/i)).toString()
  checkHome(deep)
  assert(deep.includes(details.description) && !html.includes(details.description), 'specific detail missing from deep-link SSR response')
  for (const [path, label] of [['/api/users','users-denied'],['/api/auth/session','auth-denied']]) {
    const json = JSON.parse(await get(path, label, /application\/json/i, 404))
    assert(typeof json.message === 'string' && !Array.isArray(json), 'unexpected protected route response')
  }

  // A normal request for a tiny local asset, not a malformed image or an exploit.
  // The permanent Dev build intentionally serves original assets without an image optimizer.
  await get('/_next/image?url=%2Fcatalog%2Fgika.webp&w=64&q=75', 'image-optimizer-disabled', /.*/, 404)

  const sheetPaths = [...new Set([...html.matchAll(/href="(\/_next\/static\/[^"?#]+\.css)"/g)].map(m=>m[1]))]
  assert(sheetPaths.length && sheetPaths.length <= 8, 'expected a small set of referenced static stylesheets')
  let fontPath
  for (const [i,path] of sheetPaths.entries()) {
    const css = (await get(path, 'css-'+i, /text\/css/i)).toString()
    const src = css.match(/url\(["']?([^)"']*nunito[^)"']*\.woff2)["']?\)/i)?.[1]
    if (src) {
      const url = new URL(src, new URL(path,base))
      assert(url.origin === base.origin && url.pathname.startsWith('/_next/static/media/'), 'unexpected font location')
      fontPath = url.pathname
    }
  }
  assert(fontPath, 'no referenced Nunito font')
  await sameFile(fontPath, '../src/app/fonts/nunito-variable.woff2', 'nunito', /woff2|application\/font/i)
  const js = html.match(/src="(\/_next\/static\/chunks\/[^"?#]+\.js)"/)?.[1]
  assert(js, 'no Next client chunk')
  await get(js, 'next-client-js-sample', /javascript/i)
  for (const name of ['gika','dato','tati','dish-placeholder','ingredient-placeholder']) {
    await sameFile('/catalog/'+name+'.webp', '../public/catalog/'+name+'.webp', name, /image\/webp/i)
  }
  const manifest = JSON.parse(await get('/manifest.webmanifest','manifest',/application\/(?:manifest\+)?json/i))
  assert(manifest.start_url === '/' && manifest.lang === 'ru', 'unexpected manifest')
  for (const size of [192,512]) {
    const path='/icons/icon-'+size+'.png'
    assert(manifest.icons.some(icon=>icon.src===path), 'missing icon reference')
    await sameFile(path, '../public'+path, 'icon-'+size, /image\/png/i)
  }
  return { origin: base.origin, deepLink: base.origin+deepPath, categories: fixture.categories.length, dishes: names.length,
    note: 'First request may be cold; confirm from YSC lifecycle/metrics. Client interactions are not tested.', measurements }
}
try {
  console.log(JSON.stringify(await run(), null, 2))
} catch (error) {
  console.error(JSON.stringify({ failedStep: step, reason: error?.name === 'AssertionError' ? error.message : error?.name, measurements }))
  process.exitCode = 1
}
