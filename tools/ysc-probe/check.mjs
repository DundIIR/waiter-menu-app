import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import http2 from 'node:http2'
import tls from 'node:tls'
import { performance } from 'node:perf_hooks'
import { createGunzip, createBrotliDecompress, createInflate } from 'node:zlib'

const args = process.argv.slice(2)
const probes = [
  { key: 'waiter_transport_probe', field: 'session' },
  { key: 'waiter_transport_probe_aux', field: 'sessionAux' },
]
const foldedProbe = /,\s*waiter_transport_probe(?:_aux)?=/
const instanceMarker = /<span id="probe-instance" data-nonce="([0-9a-f]{16})" data-uptime-ms="([0-9]+)"/
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const markers = ['<span id="probe-shell">', '<span id="probe-data">']
const bounded = 512 * 1024
const decoder = { gzip: createGunzip, br: createBrotliDecompress, deflate: createInflate }

function base(raw, local) {
  const u = new URL(raw)
  if (u.username || u.password || u.search || u.hash) throw Error('Use a base URL without credentials, query or fragment')
  if (local ? u.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(u.hostname) : u.protocol !== 'https:') {
    throw Error(local ? 'Local mode requires a literal HTTP loopback address' : 'External targets require verified HTTPS')
  }
  if (!u.pathname.endsWith('/')) u.pathname += '/'
  return u
}

// No proxy, redirects, persistent credentials, TLS overrides or ambient cookies.
async function request(url, proto, { method = 'GET', cookie, encoding = 'identity' } = {}) {
  const started = performance.now()
  const headers = { 'accept-encoding': encoding, 'cache-control': 'no-cache', 'user-agent': 'WaiterTransportProbe/1', ...(cookie ? { cookie } : {}) }
  let conn, req, decoded, httpAgent
  let timer
  try {
    const response = await new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        const error = Error('request exceeded 20 s')
        req?.destroy(error)
        conn?.destroy(error)
        decoded?.destroy(error)
        reject(error)
      }, 20000)
      if (proto === 'h2') {
        conn = http2.connect(url.origin, { ALPNProtocols: ['h2'], rejectUnauthorized: true })
        conn.on('error', reject)
        req = conn.request({ ':method': method, ':path': url.pathname + url.search, ...headers })
        req.once('response', h => resolve({
          input: req, headers: h, status: h[':status'], proto: conn.alpnProtocol,
        }))
      } else {
        const transport = url.protocol === 'https:' ? https : http
        // Give the edge a normal HTTP/1.1 keep-alive request, but use a fresh connection per sample.
        // The direct YSC endpoint on DundIR-PC could hang with agent:false / Connection: close.
        httpAgent = new transport.Agent({ keepAlive: true, maxSockets: 1 })
        req = transport.request(url, { method, headers, agent: httpAgent, ...(transport === https ? { ALPNProtocols: ['http/1.1'], rejectUnauthorized: true } : {}) }, res => {
          resolve({ input: res, headers: res.headers, status: res.statusCode, proto: 'http/' + res.httpVersion })
        })
      }
      req.on('error', reject)
      req.end()
    })
    assert.equal(response.proto, proto, 'negotiated protocol mismatch')
    const coding = String(response.headers['content-encoding'] ?? 'identity').toLowerCase()
    const headersMs = performance.now() - started
    const input = response.input
    if (coding === 'identity') decoded = input
    else {
      assert(Object.hasOwn(decoder, coding), 'unsupported response encoding: ' + coding)
      decoded = decoder[coding]()
      input.on('error', error => decoded.destroy(error))
      input.pipe(decoded)
    }
    let body = '', firstMs
    const seen = []
    let instance
    for await (const chunk of decoded) {
      const ms = performance.now() - started
      firstMs ??= ms
      body += chunk.toString('latin1')
      if (body.length > bounded) throw Error('probe body too large')
      markers.forEach((marker, i) => { if (seen[i] === undefined && body.includes(marker)) seen[i] = ms })
      if (!instance) {
        const match = instanceMarker.exec(body)
        if (match) instance = { processNonce: match[1], processUptimeMs: Number(match[2]), instanceMs: ms }
      }
    }
    return { status: response.status, headers: response.headers, body, seen, instance, firstMs, headersMs, totalMs: performance.now() - started, coding }
  } finally {
    clearTimeout(timer)
    decoded?.destroy()
    req?.destroy()
    conn?.destroy()
    httpAgent?.destroy()
  }
}

function syntheticHeader(headers, key, clearing) {
  const list = headers['set-cookie']
  assert(Array.isArray(list), 'missing Set-Cookie')
  const own = list.filter(entry => entry.split(';', 1)[0].startsWith(key + '='))
  assert.equal(own.length, 1, 'expected exactly one diagnostic cookie')
  // Node exposes individual HTTP fields as an array; never split on Expires commas.
  assert(!foldedProbe.test(own[0]), 'diagnostic Set-Cookie fields were combined')
  const [pair, ...fields] = own[0].split(';').map(v => v.trim())
  const attr = fields.map(v => v.toLowerCase())
  for (const expected of ['secure', 'httponly', 'samesite=lax', 'path=/', 'max-age=' + (clearing ? '0' : '120')]) assert(attr.includes(expected), 'missing cookie attribute: ' + expected)
  assert(!attr.some(v => v.startsWith('domain=')), 'cookie must stay host-only')
  const id = pair.slice(key.length + 1)
  assert(clearing ? id === '' : idPattern.test(id), 'unexpected diagnostic cookie value')
  return id
}

async function stream(target, proto, encoding) {
  const r = await request(new URL('?run=' + randomUUID(), target), proto, { encoding })
  assert.equal(r.status, 200)
  assert.match(r.headers['content-type'] || '', /text\/html/i)
  assert.match(r.headers['cache-control'] || '', /no-store/i)
  const [shell, data] = r.seen
  const ms = v => Number.isFinite(v) ? Math.round(v) : null
  console.log(JSON.stringify({ encoding: r.coding, headersMs: ms(r.headersMs), firstBodyMs: ms(r.firstMs), shellMs: ms(shell), dataMs: ms(data), gapMs: ms(data-shell), endMs: ms(r.totalMs), processNonce: r.instance?.processNonce, processUptimeMs: r.instance?.processUptimeMs, instanceMs: ms(r.instance?.instanceMs) }))
  assert(Number.isFinite(shell) && Number.isFinite(data), 'missing literal server-rendered markers')
  assert(data - shell >= 2000, 'shell and delayed data not observably separated by at least 2 s')
  assert(r.instance && Number.isSafeInteger(r.instance.processUptimeMs) && r.instance.instanceMs < data, 'missing process marker in early HTML')
}

function sessionBody(response) {
  assert.equal(response.status, 200)
  assert(response.headers['x-probe-route'] === 'session', 'unexpected session response')
  try { return JSON.parse(response.body) }
  catch { throw Error('session response is not JSON') }
}

function sessionIsEmpty(session) {
  return probes.every(({ field }) => session?.[field] === null)
}

async function test(target, label, proto) {
  const route = s => new URL(s, target)
  console.log('\n' + label + ' ' + proto)
  const check = async (name, fn) => {
    try { await fn(); console.log('PASS ' + name) }
    catch (e) { process.exitCode = 1; console.error('FAIL ' + name + ': ' + (e.code || '') + ' ' + e.message) }
  }
  await check('409 and response headers', async () => {
    const r = await request(route('status'), proto)
    assert.equal(r.status, 409); assert.equal(r.headers['x-probe-route'], 'status')
    assert.match(r.headers['cache-control'] || '', /no-store/i)
    assert.equal(JSON.parse(r.body).code, 'probe-conflict')
  })
  await check('307 redirect resolves to same target and reaches session', async () => {
    const r = await request(route('redirect'), proto)
    assert.equal(r.status, 307); assert(r.headers.location, 'Location missing')
    const dest = new URL(r.headers.location, route('redirect'))
    assert(dest.href === route('session').href, 'unexpected redirect target; not followed')
    const end = await request(dest, proto)
    assert(sessionIsEmpty(sessionBody(end)), 'redirect session should be empty')
  })
  const readSession = async cookie => sessionBody(await request(route('session'), proto, { cookie }))
  const postSession = async (operation, cookie) => {
    const response = await request(route('session?op=' + operation), proto, { method: 'POST', cookie })
    assert(sessionBody(response)?.operation === operation, 'unexpected session operation response')
    return response.headers
  }
  const cookieHeader = ids => probes.map(({ key, field }) => key + '=' + ids[field]).join('; ')

  // Each response carries both values, but every field gets its own test result.
  const inboundIds = Object.fromEntries(probes.map(({ field }) => [field, randomUUID()]))
  const incoming = readSession(cookieHeader(inboundIds))
  for (const { field } of probes) {
    await check('incoming Cookie (independent synthetic GET, ' + field + ')', async () => {
      assert((await incoming)?.[field] === inboundIds[field], 'session mismatch or incoming Cookie removed')
    })
  }
  for (const operation of ['set', 'clear']) {
    const outgoing = postSession(operation)
    for (const { key, field } of probes) {
      await check('outgoing Set-Cookie (' + operation + ', ' + field + ')', async () => {
        syntheticHeader(await outgoing, key, operation === 'clear')
      })
    }
  }
  await check('end-to-end synthetic roundtrip (set, read twice, clear, empty)', async () => {
    const set = await postSession('set')
    const ids = Object.fromEntries(probes.map(({ key, field }) => [field, syntheticHeader(set, key, false)]))
    assert(ids.session !== ids.sessionAux, 'probe identifiers should be independent')
    const cookie = cookieHeader(ids)
    for (let n = 0; n < 2; n++) {
      const session = await readSession(cookie)
      assert(probes.every(({ field }) => session?.[field] === ids[field]), 'session mismatch or incoming Cookie removed')
    }
    const clear = await postSession('clear', cookie)
    for (const { key } of probes) syntheticHeader(clear, key, true)
    assert(sessionIsEmpty(await readSession()), 'session response should be empty without a Cookie')
  })
  for (const encoding of ['identity', 'gzip, br']) await check('streaming (' + encoding + ')', () => stream(target, proto, encoding))
}

async function preflightH2(target, label) {
  const negotiated = await new Promise((resolve, reject) => {
    const s = tls.connect({
      host: target.hostname, port: target.port || 443, servername: target.hostname,
      ALPNProtocols: ['h2', 'http/1.1'], rejectUnauthorized: true,
    }, () => { resolve(s.alpnProtocol || 'none'); s.destroy() })
    s.on('error', reject)
    s.setTimeout(8000, () => { s.destroy(new Error('ALPN preflight timeout')) })
  }).catch(error => {
    console.error('FAIL ' + label + ' external ALPN: ' + (error.code || error.message))
    return 'unverified'
  })
  console.log(label + ' external ALPN: ' + negotiated)
  if (negotiated !== 'h2') {
    console.error('SKIP ' + label + ' h2 HTTP matrix: endpoint did not negotiate h2; no fallback')
    process.exitCode = 1
    return false
  }
  return true
}

function usage() {
  console.error('Usage: node check.mjs --local http://127.0.0.1:PORT/ | --direct https://DIRECT/ [--gateway https://GATEWAY/] | --gateway https://GATEWAY/')
  console.error('       node check.mjs --stream-first-only (--local|--direct|--gateway) URL (http/1.1|h2)')
  process.exitCode = 2
}

if (args[0] === '--stream-first-only') {
  const [, mode, raw, proto] = args
  const local = mode === '--local'
  if (args.length !== 4 || !['--local', '--direct', '--gateway'].includes(mode) ||
      !['http/1.1', 'h2'].includes(proto) || (local && proto !== 'http/1.1')) usage()
  else {
    console.log(mode.slice(2) + ' ' + proto + ' single first request (identity)')
    try {
      const target = base(raw, local)
      if (proto !== 'h2' || await preflightH2(target, mode.slice(2))) {
        await stream(target, proto, 'identity')
        console.log('PASS streaming (first request)')
      }
    } catch (e) {
      console.error('FAIL streaming (first request): ' + (e.code || '') + ' ' + e.message)
      process.exitCode = 1
    }
  }
} else if (args.length === 2 && args[0] === '--local') {
  await test(base(args[1], true), 'local HTTP (synthetic cookie replay; not HTTPS/browser proof)', 'http/1.1')
} else if (
  (args.length === 2 && ['--direct', '--gateway'].includes(args[0])) ||
  (args.length === 4 && args[0] === '--direct' && args[2] === '--gateway')
) {
  const targets = []
  for (let i = 0; i < args.length; i += 2) {
    targets.push([args[i] === '--direct' ? 'direct YSC' : 'API Gateway', base(args[i+1], false)])
  }
  if (targets.length === 2) assert(targets[0][1].href !== targets[1][1].href, 'supply distinct deployment URLs')
  for (const [label, target] of targets) {
    await test(target, label, 'http/1.1')
    if (await preflightH2(target, label)) await test(target, label, 'h2')
  }
} else usage()
