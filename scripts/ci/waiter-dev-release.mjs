// Release control plane: fixed Dev destinations; no implicit cloud/CLI profile.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { appendFile, lstat, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const repo = 'DundIIR/waiter-menu-app', branch = 'refs/heads/dev'
const container = 'bbavg8ffs3t0nlqk65r7', folder = 'b1greb4ettllmbmv3no4'
const runtime = 'ajeq32ec1lodpbk1vndk', runtimeSecret = 'e6qu5pqimi6nclveolgf'
const secretVersion = 'e6qn3s3ee1bl01bcqtqk'
const base = 'https://' + container + '.containers.yandexcloud.net'
const api = 'https://serverless-containers.api.cloud.yandex.net/containers/v1'
const host = 'registry.yandexcloud.net', image = host + '/cn1amum386pau9k1oftv/waiter-dev-app'
const idRx = /^[a-z0-9]{20}$/, shaRx = /^[a-f0-9]{40}$/, digestRx = /^sha256:[0-9a-f]{64}$/
const bootstrapId = 'bba98srq6lko2jf6r3vj', bootstrapDigest = 'sha256:b215370d50e71ff0f57c753dd268edc39eb9a0265426bee587faee06ab7d45a2'
const env = process.env
class Stop extends Error {}
function need(test, code) { if (!test) throw new Stop(code) }
function hash(data) { return createHash('sha256').update(data).digest('hex') }
function id(v) { need(typeof v === 'string' && idRx.test(v), 'invalid-resource-id'); return v }
function checkedDigest(v) { need(typeof v === 'string' && digestRx.test(v), 'invalid-digest'); return v }
function token(v) { need(typeof v === 'string' && v.length >= 12 && v.length < 32768 && !/\s/.test(v), 'invalid-token'); return v }
function bearer(t) { return { Authorization: 'Bearer ' + token(t) } }
function tool(bin, args, { input, extra = {}, soft = false, timeout = 120000 } = {}) {
  const r = spawnSync(bin, args, { shell: false, input, timeout, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024,
    env: { PATH: env.PATH, HOME: tmpdir(), LANG: 'C', ...extra } })
  need(!r.error && r.status !== null, 'child-outcome-unknown')
  need(soft || r.status === 0, 'child-failed')
  return r
}
const phases = new Set(['release', 'baseline', 'before-submit', 'candidate', 'rollback'])
const routes = Object.freeze({
  'github-ref':'github-api',
  'github-oidc':'github-actions-oidc',
  'iam-exchange':'yandex-iam-sts',
  'migration-payload':'yandex-lockbox',
  'container-get':'yandex-serverless-containers-api',
  'revision-list':'yandex-serverless-containers-api',
  'revision-get':'yandex-serverless-containers-api',
  'revision-deploy':'yandex-serverless-containers-api',
  'operation-get':'yandex-operation-api',
  'catalog-html':'waiter-dev-public-https',
  'catalog-api':'waiter-dev-public-https',
  'catalog-asset':'waiter-dev-public-https'
})
function diagnostic(route, phase, code) {
  need(Object.hasOwn(routes, route) && phases.has(phase), 'invalid-request-label')
  return phase + '/' + routes[route] + '/' + route + ': ' + code
}
const uuidRx = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const errorReasons = new Map([
  ['PERMISSION_DENIED','permission-denied'], ['ACCESS_DENIED','access-denied'],
  ['IAM_PERMISSION_DENIED','iam-permission-denied'], ['IAM_PERMISSION_MISSING','iam-permission-missing'],
  ['RESOURCE_NOT_FOUND','resource-not-found'], ['SECURITY_POLICY_VIOLATION','security-policy'],
  ['SERVICE_DISABLED','service-disabled'], ['BILLING_ACCOUNT_INACTIVE','billing-inactive']
])
const errorResources = new Map([
  ['serviceAccount','service-account'], ['iam.serviceAccount','service-account'],
  ['yandex.cloud.iam.v1.ServiceAccount','service-account'],
  ['yandex.cloud.serverless.containers.v1.Container','serverless-container'],
  ['yandex.cloud.resourcemanager.v1.Folder','folder'],
  ['yandex.cloud.lockbox.v1.Secret','lockbox-secret'],
  ['yandex.cloud.cloudregistry.v1.Registry','registry'],
  ['yandex.cloud.containerregistry.v1.Registry','registry']
])
function correlationId(value) { return typeof value === 'string' && value.length === 36 && uuidRx.test(value) ? value : undefined }
async function boundedStatus(r) {
  const maxBytes = 16 * 1024
  const type = r.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()
  if (!r.body) return null
  if (type && type !== 'application/json' && type !== 'application/problem+json') {
    void r.body.cancel().catch(() => {})
    return null
  }
  const reader = r.body.getReader()
  let complete = false
  let size = 0
  const chunks = []
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) { complete = true; break }
      size += value.byteLength
      if (size > maxBytes) return null
      chunks.push(value)
    }
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return result && typeof result === 'object' && !Array.isArray(result) ? result : null
  } finally {
    if (!complete) void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
async function revisionDenial(r) {
  let cid
  try { cid = correlationId(r.headers.get('x-request-id')) } catch { /* Missing diagnostic header. */ }
  let detail = []
  try {
    // Official REST errors use google.rpc.Status. Never emit message, arbitrary strings, or resource IDs.
    const status = await boundedStatus(r)
    if (Number.isInteger(status?.code) && status.code >= 1 && status.code <= 16) detail.push('grpc=' + status.code)
    const reasons = new Set(), resources = new Set()
    for (const info of Array.isArray(status?.details) ? status.details.slice(0,16) : []) {
      if (info?.['@type'] === 'type.googleapis.com/google.rpc.RequestInfo') cid ??= correlationId(info.requestId)
      if (info?.['@type'] === 'type.googleapis.com/google.rpc.ErrorInfo') {
        if (errorReasons.has(info.reason)) reasons.add(errorReasons.get(info.reason))
        if (errorResources.has(info.metadata?.resourceType)) resources.add(errorResources.get(info.metadata.resourceType))
      }
      if (info?.['@type'] === 'type.googleapis.com/google.rpc.ResourceInfo' && errorResources.has(info.resourceType)) {
        resources.add(errorResources.get(info.resourceType))
      }
    }
    if (reasons.size === 1) detail.push('reason=' + [...reasons][0])
    if (resources.size === 1) detail.push('resource-type=' + [...resources][0])
  } catch {
    // Best-effort diagnostics must not hide the original HTTP failure.
    detail = []
  }
  if (cid) detail.push('request-id=' + cid)
  return detail.length ? ' [' + detail.join(', ') + ']' : ''
}
export async function request(url, init, route, phase = 'release', fetcher = fetch) {
  const fail = code => new Stop(diagnostic(route, phase, code))
  diagnostic(route, phase, '')
  let r
  try {
    r = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(45000) })
  } catch {
    throw fail('transport-error')
  }
  if (!r.ok) {
    const code = Number.isInteger(r.status) && r.status >= 100 && r.status <= 599 ? 'http-' + r.status : 'http-error'
    const details = r.status === 403 && url === api + '/revisions:deploy' && init?.method === 'POST' &&
      route === 'revision-deploy' && (phase === 'candidate' || phase === 'rollback') ? await revisionDenial(r) : ''
    throw fail(code + details)
  }
  const parts = []; let n = 0
  try {
    for await (const part of r.body) {
      n += part.length
      if (n > 2 ** 22) throw fail('response-too-large')
      parts.push(part)
    }
  } catch (e) {
    throw e instanceof Stop ? e : fail('response-read-error')
  }
  return { data: Buffer.concat(parts), type: r.headers.get('content-type') || '' }
}
async function json(url, init, route, phase = 'release') {
  const {data} = await request(url, init, route, phase)
  try {
    return JSON.parse(data.toString('utf8'))
  } catch {
    throw new Stop(diagnostic(route, phase, 'invalid-json'))
  }
}
function checkpoint(step) { console.log('Waiter Dev checkpoint: ' + step) }
function safeCode(e) { return e instanceof Stop ? e.message : 'unverified-outcome' }

export function context(e, mode, checkout) {
  need(['publish', 'migrate', 'deploy'].includes(mode), 'unknown-command')
  need(e.GITHUB_ACTIONS === 'true' && e.GITHUB_EVENT_NAME === 'push' && e.GITHUB_REF === branch &&
    e.GITHUB_REPOSITORY === repo && e.GITHUB_REPOSITORY_ID === '1303114442' &&
    e.GITHUB_REPOSITORY_OWNER_ID === '101698239', 'not-dev-push')
  need(shaRx.test(e.GITHUB_SHA) && e.WAITER_DEPLOY_SHA === e.GITHUB_SHA && checkout === e.GITHUB_SHA, 'wrong-commit')
  return { sha: checkout, stage: mode === 'migrate' ? 'waiter-dev-migrate' : 'waiter-dev' }
}
async function liveHead(sha) {
  const ref = await json('https://api.github.com/repos/' + repo + '/git/ref/heads/dev', { headers: {
    ...bearer(env.GH_TOKEN), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } }, 'github-ref')
  need(ref.ref === branch && ref.object?.type === 'commit' && ref.object.sha === sha, 'stale-dev-head')
}
export function checkClaims(p, aud, ctx, now = Date.now() / 1000) {
  need(aud === 'https://github.com/' + repo + '/actions/' + ctx.stage &&
    p.iss === 'https://token.actions.githubusercontent.com' && p.aud === aud &&
    p.repository === repo && p.repository_id === '1303114442' && p.repository_owner_id === '101698239' &&
    p.sub === 'repo:DundIIR@101698239/waiter-menu-app@1303114442:environment:' + ctx.stage &&
    p.ref === branch && p.event_name === 'push' && p.sha === ctx.sha && p.environment === ctx.stage &&
    Number.isFinite(p.exp) && p.exp > now && Number.isFinite(p.nbf) && p.nbf <= now + 30, 'oidc-claims-mismatch')
}
export function requestEndpoint(input) {
  const u = new URL(input)
  // GitHub-hosted runner OIDC endpoints use regional service names under this DNS boundary.
  need(u.protocol === 'https:' && !u.port && !u.username && !u.password && !u.hash &&
    u.hostname.endsWith('.actions.githubusercontent.com'), 'unexpected-oidc-host')
  return u
}
async function iam(ctx) {
  const aud = env.WAITER_YC_OIDC_AUDIENCE
  need(aud === 'https://github.com/' + repo + '/actions/' + ctx.stage, 'invalid-audience')
  const sa = id(ctx.stage === 'waiter-dev-migrate' ? env.WAITER_YC_MIGRATION_SA_ID : env.WAITER_YC_DEPLOY_SA_ID)
  need(sa !== runtime, 'runtime-identity-forbidden')
  const url = requestEndpoint(env.ACTIONS_ID_TOKEN_REQUEST_URL)
  url.searchParams.set('audience', aud)
  const jwt = token((await json(url, { headers: bearer(env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) }, 'github-oidc')).value)
  const parts = jwt.split('.'); need(parts.length === 3 && parts.every(p => /^[A-Za-z0-9_-]+$/.test(p)), 'invalid-oidc-token')
  // This is a local policy check; the federation verifies the signature against the issuer's JWKS.
  checkClaims(JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')), aud, ctx)
  const result = await json('https://auth.yandex.cloud/oauth/token', { method: 'POST', body: new URLSearchParams({
    grant_type:'urn:ietf:params:oauth:grant-type:token-exchange', requested_token_type:'urn:ietf:params:oauth:token-type:access_token',
    audience:sa, subject_token:jwt, subject_token_type:'urn:ietf:params:oauth:token-type:id_token' }) }, 'iam-exchange')
  need(result.token_type?.toLowerCase() === 'bearer', 'exchange-failed')
  return token(result.access_token)
}

async function registry(t, action) {
  const dir = await mkdtemp(join(tmpdir(), 'waiter-dev-registry-'))
  const authfile = join(dir, 'auth.json')
  try {
    tool('skopeo', ['login','--authfile',authfile,'--username','iam','--password-stdin',host], { input:t + '\n', extra:{HOME:dir} })
    return await action(authfile)
  } finally { await rm(dir, { recursive:true, force:true }) }
}
function inspect(src, auth, sha, missing = false) {
  const args = ['inspect', ...(auth ? ['--authfile',auth] : [])]
  const raw = tool('skopeo', [...args,'--raw',src], {soft:missing})
  if (raw.status !== 0) {
    // All network/auth errors are fatal; only an explicit missing manifest permits first publication.
    need(missing && /(?:manifest unknown|MANIFEST_UNKNOWN|name unknown|NAME_UNKNOWN)/.test(raw.stderr.toString()), 'registry-inspect-failed')
    return null
  }
  const config = tool('skopeo',[...args,'--config','--raw',src]).stdout
  return checkedImage(raw.stdout,config,sha)
}
export function checkedImage(manifest,config,sha) {
  const man = JSON.parse(manifest)
  need(man.schemaVersion === 2 && man.mediaType === 'application/vnd.oci.image.manifest.v1+json' &&
    digestRx.test(man.config?.digest) && Array.isArray(man.layers) && man.layers.length > 0 &&
    man.layers.every(l => digestRx.test(l.digest) && !l.urls && l.mediaType.startsWith('application/vnd.oci.image.layer.v1.tar')), 'expected-single-oci-image')
  need('sha256:' + hash(config) === man.config.digest, 'image-config-digest-mismatch')
  const cfg = JSON.parse(config)
  need(cfg.os === 'linux' && cfg.architecture === 'amd64' &&
    (sha === undefined || cfg.config?.Labels?.['org.opencontainers.image.revision'] === sha), 'image-label-or-platform-mismatch')
  return { digest:'sha256:' + hash(manifest), sha:cfg.config?.Labels?.['org.opencontainers.image.revision'] }
}
function verifyRegistry(auth, sha, dig) {
  const tag = 'docker://' + image + ':git-' + sha
  need(inspect(tag, auth, sha).digest === dig &&
    inspect('docker://' + image + '@' + checkedDigest(dig), auth, sha).digest === dig, 'registry-digest-mismatch')
}
async function archiveFor(sha) {
  const p = resolve(env.WAITER_OCI_ARCHIVE)
  need(p === join(resolve(env.RUNNER_TEMP), 'waiter-release', 'waiter.oci.tar') &&
    (await lstat(p)).isFile() && /^[a-f0-9]{64}$/.test(env.WAITER_IMAGE_SHA256), 'invalid-artifact-input')
  const h = createHash('sha256'); for await (const chunk of createReadStream(p)) h.update(chunk)
  need(h.digest('hex') === env.WAITER_IMAGE_SHA256, 'artifact-hash-mismatch')
  const src = 'oci-archive:' + p
  return {src,digest:inspect(src,null,sha).digest}
}
async function publish(ctx) {
  const {src,digest} = await archiveFor(ctx.sha)
  await registry(await iam(ctx), async auth => {
    const tag = 'docker://' + image + ':git-' + ctx.sha
    const old = inspect(tag, auth, ctx.sha, true)
    need(!old || old.digest === digest, 'tag-already-bound-to-other-image')
    await liveHead(ctx.sha)
    if (!old) tool('skopeo', ['copy','--authfile',auth,'--preserve-digests',src,tag], {timeout:300000})
    verifyRegistry(auth, ctx.sha, digest)
  })
  await appendFile(env.GITHUB_OUTPUT, 'published_digest=' + digest + '\n')
}
async function migrate(ctx) {
  const sid = id(env.WAITER_DEV_MIGRATION_LOCKBOX_ID), ver = id(env.WAITER_DEV_MIGRATION_LOCKBOX_VERSION)
  need(sid === 'e6q6s9p9ndmu9r0bqcc6' && ver === 'e6qn0ti7q610hs8igngp', 'migration-secret-pin-mismatch')
  const t = await iam(ctx)
  const data = await json('https://payload.lockbox.api.cloud.yandex.net/lockbox/v1/secrets/' + sid + '/payload?versionId=' + ver, {headers:bearer(t)}, 'migration-payload')
  need(data.versionId === ver && data.entries?.length === 1 && data.entries[0].key === 'DIRECT_URL' &&
    typeof data.entries[0].textValue === 'string', 'migration-secret-shape')
  await liveHead(ctx.sha)
  tool(process.execPath,['scripts/ci/waiter-dev-migrate.mjs'], {input:data.entries[0].textValue, timeout:200000, extra:{
    GITHUB_ACTIONS:'true', GITHUB_REF:branch, WAITER_DEV_PROJECT_ID:'proj_s8lz2pyv0csxggxmn32yvz9q',
    WAITER_DEV_DATABASE_ID:'db_j6gqc0ivigqfkqzku75tw4ix', WAITER_DEV_MARKER_UUID:env.WAITER_DEV_MARKER_UUID,
    WAITER_DEV_DIRECT_SHA256:env.WAITER_DEV_DIRECT_SHA256 }})
}
const refs = ['NEXTAUTH_SECRET','POSTGRES_URL'].map(key => ({id:runtimeSecret,versionId:secretVersion,key,environmentVariable:key}))
const fixedEnv = {NEXTAUTH_URL:base,SSL_CERT_FILE:'/etc/ssl/certs/ca-certificates.crt'}
const metadata = {gceHttpEndpoint:'DISABLED',awsV1HttpEndpoint:'DISABLED',awsV2HttpEndpoint:'DISABLED'}
export function spec(dig) {
  return {containerId:container, description:'Waiter Dev release by verified digest', serviceAccountId:runtime,
    imageSpec:{imageUrl:image + '@' + checkedDigest(dig),environment:{...fixedEnv}}, resources:{memory:'268435456',cores:'1',coreFraction:'100'},
    executionTimeout:'40s',concurrency:'4',provisionPolicy:{minInstances:'0'},secrets:refs.map(r => ({...r})),
    logOptions:{disabled:true},scalingPolicy:{zoneInstancesLimit:'1',zoneRequestsLimit:'8'},metadataOptions:{...metadata}}
}
export function compatible(rev) {
  const dig = checkedDigest(rev.image?.imageUrl?.split('@')[1])
  const s = spec(dig)
  need(rev.containerId === container && rev.status === 'ACTIVE' && rev.serviceAccountId === runtime &&
    rev.image.imageUrl === s.imageSpec.imageUrl && (!rev.image.imageDigest || rev.image.imageDigest === dig) &&
    idRx.test(rev.id) && isDeepStrictEqual(rev.image.environment, fixedEnv) &&
    !rev.image.command?.length && !rev.image.args?.length && !rev.mounts?.length && !rev.connectivity?.networkId &&
    rev.logOptions?.disabled === true && rev.executionTimeout === '40s' && String(rev.concurrency) === '4' &&
    String(rev.provisionPolicy?.minInstances ?? 0) === '0' && Object.entries(s.resources).every(([k,v])=>String(rev.resources?.[k])===v) &&
    Object.entries(s.scalingPolicy).every(([k,v])=>String(rev.scalingPolicy?.[k])===v) &&
    Object.entries(metadata).every(([k,v])=>rev.metadataOptions?.[k]===v) &&
    rev.secrets?.length === refs.length && refs.every(r => rev.secrets.some(v => isDeepStrictEqual(v,r))), 'active-config-drift')
  return dig
}
async function active(t,phase) {
  const opt = {headers:bearer(t)}
  const ct = await json(api + '/containers/' + container, opt, 'container-get', phase)
  need(ct.id === container && ct.folderId === folder && ct.name === 'waiter-dev' && ct.status === 'ACTIVE' &&
    typeof ct.url === 'string' && ct.url.replace(/\/$/,'') === base, 'wrong-container')
  const rows = []; let page = ''
  for (let i=0;i<20;i++) {
    const params = new URLSearchParams({containerId:container,pageSize:'100'})
    if (page) params.set('pageToken',page)
    const result = await json(api + '/revisions?' + params, opt, 'revision-list', phase)
    need(Array.isArray(result.revisions), 'revision-list-invalid')
    need(!result.revisions.some(r=>r.status==='PROVISIONING' || r.status==='CREATING'), 'another-operation-running')
    rows.push(...result.revisions.filter(r=>r.status==='ACTIVE')); page = result.nextPageToken || ''
    if (!page) break
  }
  need(!page && rows.length===1, 'ambiguous-active-revision')
  const rev = await json(api + '/revisions/' + id(rows[0].id),opt,'revision-get',phase)
  checkpoint(phase + ': ysc-container-and-active-revision-read')
  return rev
}
async function activate(t,dig,phase) {
  // Mutation is issued once. Timeout/ambiguous completion requires manual reconciliation.
  const op = await json(api + '/revisions:deploy',{method:'POST',headers:{...bearer(t),'Content-Type':'application/json'},body:JSON.stringify(spec(dig))}, 'revision-deploy', phase)
  const opId = id(op.id)
  checkpoint(phase + ': ysc-revision-submission-accepted')
  for (let i=0;i<60;i++) {
    const state = await json('https://operation.api.cloud.yandex.net/operations/' + opId,{headers:bearer(t)},'operation-get',phase)
    need(state.id === opId, 'unexpected-operation')
    if (state.done) {
      if (state.error) {
        const c = state.error.code
        const safe = Number.isInteger(c) && c >= 1 && c <= 16 ? 'operation-grpc-' + c : 'operation-error'
        throw new Stop(diagnostic('operation-get',phase,safe))
      }
      need(state.response?.containerId === container, diagnostic('operation-get',phase,'operation-response-mismatch'))
      const revisionId = id(state.response.id)
      checkpoint(phase + ': ysc-revision-operation-completed')
      return revisionId
    }
    await sleep(2500)
  }
  throw new Stop('operation-outcome-unknown')
}
async function smoke(phase) {
  const home = await request(base + '/',undefined,'catalog-html',phase)
  const body = home.data.toString('utf8')
  need(home.type.includes('text/html') && /id="category-[^"]+"/.test(body) && /\/_next\/static\//.test(body), 'catalog-smoke')
  const dishes = await json(base + '/api/dishes',undefined,'catalog-api',phase)
  need(Array.isArray(dishes) && dishes.some(d => typeof d.name === 'string' && d.name.length > 0 && d.isPublished === true), 'db-api-smoke')
  const asset = await request(base + '/catalog/gika.webp',undefined,'catalog-asset',phase)
  need(asset.type.includes('image/webp') && asset.data.subarray(0,4).toString()==='RIFF' &&
    asset.data.subarray(8,12).toString()==='WEBP', 'asset-smoke')
  checkpoint(phase + ': public-smoke-ok')
}

// Dependencies are injected for deterministic failure/rollback tests. Production calls only the fixed Dev APIs above.
export async function rollForward(digest, ops) {
  const prior = await ops.active('baseline')
  const old = compatible(prior)
  await ops.verifyOld(prior, old)
  await ops.smoke('baseline')
  if (old === digest) return 'already-active-and-healthy'
  await ops.head()
  const unchanged = await ops.active('before-submit')
  need(unchanged.id === prior.id && compatible(unchanged) === old, 'baseline-changed')
  const candidate = await ops.activate(digest,'candidate')
  // Never guess the revision ID or retry a mutation after an unknown operation result.
  let current = await ops.active('candidate')
  need(current.id === candidate, 'candidate-not-active')
  try {
    need(compatible(current) === digest, 'candidate-digest-drift')
    await ops.smoke('candidate')
    current = await ops.active('candidate')
    need(current.id === candidate && compatible(current) === digest, 'candidate-changed')
    return 'deployed-and-healthy'
  } catch (e) {
    ops.note?.('candidate failed: ' + safeCode(e))
    // Requires an exclusively managed container; external writes are not CAS-protected by YSC.
    // A newer Git head is not a newer serving revision. Never leave a broken candidate solely for that reason.
    current = await ops.active('rollback')
    need(current.id === candidate && current.status === 'ACTIVE' && current.image?.imageUrl === image + '@' + digest, 'manual-reconciliation-required')
    const restored = await ops.activate(old,'rollback')
    const actual = await ops.active('rollback')
    need(actual.id === restored && compatible(actual) === old, 'rollback-not-confirmed')
    await ops.smoke('rollback')
    throw new Stop('smoke-failed-prior-image-restored')
  }
}
async function deploy(ctx) {
  const digest = checkedDigest(env.WAITER_PUBLISHED_DIGEST), t = await iam(ctx)
  checkpoint('deploy-identity-exchanged')
  await registry(t, async auth => {
    verifyRegistry(auth,ctx.sha,digest)
    checkpoint('candidate-registry-digest-and-revision-label-verified')
    const verifyOld = async (rev, old) => {
      if (rev.id === bootstrapId) need(old === bootstrapDigest, 'bootstrap-image-mismatch')
      if (old === bootstrapDigest) {
        const raw = tool('skopeo',['inspect','--authfile',auth,'--raw','docker://' + image + '@' + old]).stdout
        need('sha256:' + hash(raw) === old, 'prior-image-not-retained')
      } else {
        const previous = inspect('docker://' + image + '@' + old,auth)
        need(previous.digest === old && shaRx.test(previous.sha), 'previous-image-not-traceable')
        verifyRegistry(auth,previous.sha,old)
      }
      checkpoint('baseline-registry-digest-verified')
    }
    const result = await rollForward(digest,{active:phase=>active(t,phase),verifyOld,smoke,head:()=>liveHead(ctx.sha),activate:(d,phase)=>activate(t,d,phase),note:checkpoint})
    console.log('Waiter Dev: ' + result + '; verified commit=' + ctx.sha + ' digest=' + digest)
  })
}
async function main(mode) {
  // Local execution always stops before token acquisition/network, even in a developer checkout.
  need(process.platform === 'linux' && env.GITHUB_ACTIONS === 'true' && process.argv.length === 3,'github-linux-runner-required')
  const checkout = tool('git',['rev-parse','--verify','HEAD']).stdout.toString().trim()
  const ctx = context(env,mode,checkout)
  await liveHead(ctx.sha)
  await ({publish,migrate,deploy})[mode](ctx)
  console.log('Waiter Dev ' + mode + ': verified.')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).catch(e => { console.error('Waiter Dev release stopped: ' + safeCode(e)); process.exitCode = 1 })
}
