import { Resolver } from 'node:dns/promises'
import { once } from 'node:events'
import http from 'node:http'
import { createConnection } from 'node:net'
import { connect as connectTls } from 'node:tls'
import { performance } from 'node:perf_hooks'

const host = 'pooled.db.prisma.io'
const databasePort = 5432
const markerPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const digestPattern = /^[0-9a-f]{64}$/
const countKeys = { categories: 11, dishes: 33, publishedDishes: 33, ingredients: 133, allergens: 4 }
const port = Number(process.env.PORT ?? '8080')

// Keep Prisma debug logs off; never forward env, request headers, or DB errors.
delete process.env.DEBUG
delete process.env.RUST_LOG
delete process.env.RUST_BACKTRACE
const allowedPrismaErrors = new Set(['P1000','P1001','P1002','P1003','P1010','P1011','P1013','P1017','P2010','P2024','P2028'])

function config(env) {
  const marker = env.WAITER_DEV_MARKER
  const database = env.WAITER_DEV_DATABASE_ID
  const workspace = env.WAITER_DEV_WORKSPACE_ID
  const project = env.WAITER_DEV_PROJECT_ID
  const expectedSeedDigest = env.WAITER_DEV_SEED_DIGEST
  if (!env.POSTGRES_URL || !marker || !database) return { code: 'CONFIG_MISSING' }
  if (!markerPattern.test(marker) || !identifierPattern.test(database)) return { code: 'CONFIG_INVALID' }
  if ((workspace || project) && !(workspace && project)) return { code: 'CONFIG_INVALID' }
  if (workspace && (!identifierPattern.test(workspace) || !identifierPattern.test(project))) return { code: 'CONFIG_INVALID' }
  if (expectedSeedDigest && !digestPattern.test(expectedSeedDigest)) return { code: 'CONFIG_INVALID' }
  let url
  try { url = new URL(env.POSTGRES_URL) }
  catch { return { code: 'URL_REJECTED' } }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.host !== host + ':' + databasePort ||
      url.pathname !== '/postgres' || !url.username || !url.password || url.hash) return { code: 'URL_REJECTED' }

  const allowed = { sslmode: 'require', sslaccept: 'strict', schema: 'public' }
  for (const [k, value] of url.searchParams) {
    if (!Object.hasOwn(allowed, k) || value !== allowed[k] || url.searchParams.getAll(k).length !== 1) return { code: 'URL_REJECTED' }
  }
  if (url.searchParams.get('sslmode') !== 'require') return { code: 'URL_REJECTED' }
  // Retain the same verified DSN as Waiter. A/B on the same Linux image and credential:
  // the extra pool/socket options failed with P1001; the validated base DSN connected.
  if (!url.searchParams.has('sslaccept')) url.searchParams.set('sslaccept', 'strict')
  return { url: url.href, marker, database, workspace, project, expectedSeedDigest }
}
const elapsed = start => Math.round((performance.now() - start) * 100) / 100
const results = (status, body) => ({ status, body })
const stageError = (code, timings, error) => results(502, {
  code, timings, ...(allowedPrismaErrors.has(error?.errorCode ?? error?.code) ? { prismaCode: error.errorCode ?? error.code } : {}),
})

async function network(timings) {
  // Do not leak address records. The Prisma client still resolves and verifies its own TLS connection.
  let start = performance.now()
  let addresses
  try {
    addresses = await new Resolver({ timeout: 2500, tries: 1 }).resolve4(host)
    timings.dnsMs = elapsed(start)
    if (!addresses.length) return 'DNS_FAILED'
  } catch {
    timings.dnsMs = elapsed(start)
    return 'DNS_FAILED'
  }

  let socket, secure
  let stage = 'TCP_FAILED'
  try {
    start = performance.now()
    socket = createConnection({ host: addresses[0], port: databasePort, family: 4 })
    socket.on('error', () => {})
    await once(socket, 'connect', { signal: AbortSignal.timeout(3500) })
    timings.tcpMs = elapsed(start)
    start = performance.now()
    stage = 'TLS_FAILED'
    const timeout = AbortSignal.timeout(3500)
    const sslReply = once(socket, 'data', { signal: timeout })
    // PostgreSQL SSLRequest: length=8, SSL request code=80877103. No credentials sent.
    socket.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]))
    const [reply] = await sslReply
    if (reply.length !== 1 || reply[0] !== 83) return stage
    secure = connectTls({ socket, servername: host, rejectUnauthorized: true, minVersion: 'TLSv1.2' })
    secure.on('error', () => {})
    await once(secure, 'secureConnect', { signal: timeout })
    return secure.authorized ? null : stage
  } catch { return stage }
  finally {
    timings[stage === 'TLS_FAILED' ? 'tlsMs' : 'tcpMs'] = elapsed(start)
    secure?.destroy()
    socket?.destroy()
  }
}

async function bench(settings) {
  const timings = {}
  const networkError = await network(timings)
  if (networkError) return stageError(networkError, timings)

  let client
  let stage = 'PRISMA_CLIENT_FAILED'
  try {
    const { PrismaClient } = await import('@prisma/client')
    client = new PrismaClient({ datasourceUrl: settings.url, log: [], errorFormat: 'minimal' })
    stage = 'PRISMA_CONNECT_FAILED'
    let start = performance.now()
    await client.$connect()
    timings.prismaConnectMs = elapsed(start)
    stage = 'GUARD_READ_FAILED'

    return await client.$transaction(async tx => {
      start = performance.now()
      const guard = await tx.$queryRaw`
        SELECT marker::text AS marker,workspace_id,project_id,database_id,seed_digest::text AS seed_digest,
               current_database()::text AS name,current_setting('server_version_num')::integer AS version
        FROM waiter_dev_guard.target WHERE singleton LIMIT 2`
      timings.guardMs = elapsed(start)
      const row = guard[0]
      if (guard.length !== 1 || row.marker !== settings.marker || row.database_id !== settings.database ||
          row.name !== 'postgres' || row.version < 170000 || row.version >= 180000 || !digestPattern.test(row.seed_digest ?? '') ||
          (settings.workspace && (row.workspace_id !== settings.workspace || row.project_id !== settings.project)) ||
          (settings.expectedSeedDigest && row.seed_digest !== settings.expectedSeedDigest)) {
        return results(409, { code: 'GUARD_MISMATCH', timings })
      }

      stage = 'SELECT_ONE_FAILED'
      async function selectOne() {
        const t = performance.now()
        const rows = await tx.$queryRaw`SELECT 1::integer AS n`
        if (rows.length !== 1 || rows[0].n !== 1) throw Error('unexpected result')
        return elapsed(t)
      }
      timings.firstSelectOneMs = await selectOne()
      timings.warmSelectOneMs = []
      for (let i = 0; i < 7; i++) timings.warmSelectOneMs.push(await selectOne())

      stage = 'CATALOG_READ_FAILED'
      start = performance.now()
      const [counts] = await tx.$queryRaw`
        SELECT (SELECT count(*)::integer FROM public."Category") AS categories,
               (SELECT count(*)::integer FROM public."Dish") AS dishes,
               (SELECT count(*)::integer FROM public."Dish" WHERE "isPublished") AS "publishedDishes",
               (SELECT count(*)::integer FROM public."Ingredient") AS ingredients,
               (SELECT count(*)::integer FROM public."Allergen") AS allergens`
      timings.catalogMs = elapsed(start)
      if (!counts || !Object.keys(countKeys).every(k => Number.isSafeInteger(counts[k]) && counts[k] >= 0)) throw Error('unexpected aggregate')
      const observed = Object.fromEntries(Object.keys(countKeys).map(k => [k, counts[k]]))
      const expected = Object.keys(countKeys).every(k => observed[k] === countKeys[k])
      return results(expected ? 200 : 409, { code: expected ? 'OK' : 'CATALOG_MISMATCH', timings, counts: observed })
    }, { timeout: 15000, maxWait: 5000 })
  } catch (error) {
    return stageError(stage, timings, error)
  } finally {
    await client?.$disconnect().catch(() => {})
  }
}

let busy = false
let attempts = 0
const maxAttempts = 20
function json(response, status, body, headers = {}) {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers })
  response.end(JSON.stringify(body))
}
async function handle(request, response) {
  if (request.url !== '/bench') return json(response, 404, { code: 'NOT_FOUND' })
  if (request.method !== 'GET') return json(response, 405, { code: 'METHOD_NOT_ALLOWED' }, { allow: 'GET' })
  const settings = config(process.env)
  if (settings.code) return json(response, 503, { code: settings.code })
  if (busy) return json(response, 429, { code: 'BUSY' })
  if (attempts >= maxAttempts) return json(response, 429, { code: 'ATTEMPT_LIMIT' })
  attempts++
  busy = true
  try {
    const result = await bench(settings)
    return json(response, result.status, result.body)
  } finally { busy = false }
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('INVALID_PORT')
  process.exitCode = 1
} else {
  const server = http.createServer({ requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 8192 }, (request, response) => {
    handle(request, response).catch(() => {
      if (!response.headersSent) json(response, 500, { code: 'INTERNAL_ERROR' })
      else response.destroy()
    })
  })
  server.on('clientError', (_error, socket) => socket.destroy())
  server.on('error', () => { console.error('LISTEN_FAILED'); process.exitCode = 1 })
  server.listen(port, '0.0.0.0')
}
