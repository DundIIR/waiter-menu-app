// Usage: node scripts/docker-smoke.mjs waiter-dev-local:5.4-docker
// No DB, registry, secrets or persistent volumes. The DB-backed rehearsal is separate.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const image = process.argv[2]
const ysc = process.argv[3] === '--ysc'
assert(process.argv.length === (ysc ? 4 : 3), 'Unexpected smoke arguments')
assert(image && !image.startsWith('-'), 'Pass a locally built image tag')
assert(!['DOCKER_HOST', 'DOCKER_CONTEXT'].some(key => key in process.env), 'Refusing Docker endpoint overrides')
function docker(...args) {
  return execFileSync('docker', ['--context', 'default', ...args], { encoding: 'utf8', timeout: 45_000 }).trim()
}
const endpoint = docker('context', 'inspect', 'default', '--format', '{{.Endpoints.docker.Host}}')
assert(/^(?:unix:\/\/\/var\/run\/docker\.sock|npipe:\/\/\/\/\.\/pipe\/docker_engine)$/.test(endpoint),
  'Default local Docker socket required')
const bytes = Number(docker('image', 'inspect', '--format', '{{.Size}}', image))
const port = '8181' // Not the default: exercise the YSC PORT contract.
const id = docker('create', '--pull=never', '--platform=linux/amd64', '--cpus=1', ysc ? '--memory=256m' : '--memory=512m',
  '-p', `127.0.0.1::${port}`, '-e', `PORT=${port}`,
  '-e', 'POSTGRES_URL=postgresql://smoke@127.0.0.1:1/unreachable', image)
assert.match(id, /^[0-9a-f]{64}$/)
try {
  const started = performance.now()
  docker('start', id)
  const published = docker('port', id, `${port}/tcp`)
  assert.match(published, /^127\.0\.0\.1:\d+$/)
  const base = `http://${published}`
  const get = path => fetch(base + path, { signal: AbortSignal.timeout(5000), redirect: 'manual' })
  const waitUntil = performance.now() + 30_000
  let ready = false
  do {
    try {
      const r = await get('/manifest.webmanifest')
      if (r.ok && (await r.json()).start_url === '/') { ready = true; break }
    } catch { /* The Node process may not have bound its socket yet. */ }
    await sleep(100)
  } while (performance.now() < waitUntil)
  assert(ready, 'Production server never served its manifest on PORT')
  const startupMs = Math.round(performance.now() - started)
  const idleMemory = docker('stats', '--no-stream', '--format', '{{.MemUsage}}', id)
  const r = await get('/')
  assert.equal(r.status, 200)
  const html = await r.text() // This intentionally exercises the DB-unavailable page, not a seeded catalog.
  const stylesheets = [...html.matchAll(/href="(\/_next\/static\/chunks\/[^"]+\.css)"/g)].map(m => m[1])
  let font
  for (const path of new Set(stylesheets)) {
    const sheet = await get(path)
    assert.equal(sheet.status, 200, path)
    assert.match(sheet.headers.get('content-type') ?? '', /text\/css/, path)
    const src = (await sheet.text()).match(/url\(["']?([^)"']*nunito[^)"']*\.woff2)["']?\)/i)?.[1]
    if (src) {
      const url = new URL(src, base + path)
      assert.equal(url.origin, base)
      assert(url.pathname.startsWith('/_next/static/media/'))
      font = url.pathname
    }
  }
  assert(font, 'Nunito missing from the stylesheets served to the browser')
  const chunk = html.match(/src="(\/_next\/static\/chunks\/[^"]+\.js)"/)?.[1]
  assert(chunk, 'Missing Next client chunk')
  for (const [path, mime] of [[font, /font\/woff2|application\/font-woff2/], [chunk, /javascript/],
    ...['gika', 'dato', 'tati', 'dish-placeholder', 'ingredient-placeholder'].map(name => [`/catalog/${name}.webp`, /image\/webp/])]) {
    const asset = await get(path)
    assert.equal(asset.status, 200, path)
    assert.match(asset.headers.get('content-type') ?? '', mime, path)
    assert((await asset.arrayBuffer()).byteLength > 0, path)
  }
  for (const path of ['/api/users', '/api/auth/session']) assert.equal((await get(path)).status, 404, path)
  if (ysc) assert.equal((await get('/_next/image?url=%2Fcatalog%2Fgika.webp&w=64&q=75')).status, 404)
  const warmedMemory = docker('stats', '--no-stream', '--format', '{{.MemUsage}}', id)
  const runtime = docker('exec', id, 'node', '-e', `
    const assert = require('node:assert/strict'), fs = require('node:fs');
    assert(process.getuid() !== 0);
    assert(fs.statSync('/etc/ssl/certs/ca-certificates.crt').size > 0);
    for(const f of ['.env', '.git', 'tools', 'docs', 'tests', 'src', 'prisma/migrations']) assert(!fs.existsSync(f), f);
    const prisma = require('@prisma/client'), sharp = require('sharp'), bcrypt = require('bcrypt');
    assert(fs.readdirSync('node_modules/.prisma/client').some(f => /^libquery_engine-debian-openssl-3.*node$/.test(f)));
    assert(bcrypt.compareSync('smoke', bcrypt.hashSync('smoke', 4)));
    sharp({create:{width:1,height:1,channels:3,background:'white'}}).png().toBuffer().then(buf => {
      assert(buf.length > 0); console.log(JSON.stringify({node:process.version,next:require('next/package.json').version,
        prisma:prisma.Prisma.prismaVersion.client,sharp:sharp.versions.sharp,uid:process.getuid()}));
    });
  `)
  console.log(JSON.stringify({ imageBytes: bytes, startupMs, idleMemory, warmedMemory, runtime: JSON.parse(runtime) }, null, 2))
} finally {
  docker('rm', '--force', id) // Only the exact disposable container created by this invocation.
}
