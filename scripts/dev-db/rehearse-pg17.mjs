/** Disposable PostgreSQL 17 rehearsal. No URL/credential arguments or project dotenv.
 * node scripts/dev-db/rehearse-pg17.mjs [--smoke-image LOCAL_IMAGE_ID]
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const load = createRequire(import.meta.url)
const args = process.argv.slice(2)
assert(args.length === 0 || (args.length === 2 && args[0] === '--smoke-image' && /^sha256:[0-9a-f]{64}$/.test(args[1])), 'Expected no arguments or --smoke-image sha256:<local image id>')
assert(!['DOCKER_HOST', 'DOCKER_CONTEXT'].some(k => k in process.env), 'Docker overrides are forbidden')
assert(process.env.NODE_ENV !== 'production', 'Production mode is forbidden')
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  /^(PATH|SystemRoot|WINDIR|ComSpec|PATHEXT|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|ProgramData|SystemDrive|LANG)$/i.test(k)))
const pgImage = 'postgres:17-bookworm@sha256:d37cf83f425854e3332fe14def56d7f1562ee512fe7b7888b9754e3b62d32a85'
const nonce = randomUUID().replaceAll('-', '')
const networkName = 'waiter-pg17-' + nonce
const dbName = 'waiter_test_' + nonce
const dbHost = 'rehearsal-db'
const password = () => randomBytes(24).toString('hex')
const operatorPass = password(), runtimePass = password()
const pgRole = 'waiter_rehearsal_migrate', runtimeRole = 'waiter_rehearsal_runtime'
const target = (host, port, role, pass) => 'postgresql://' + role + ':' + pass + '@' + host + ':' + port + '/' + dbName + '?schema=public'
const hash = data => createHash('sha256').update(data).digest('hex')
const work = mkdtempSync(join(realpathSync(tmpdir()), 'waiter-pg17-'))
const schema = join(work, 'prisma', 'schema.prisma')
let db, network, app, client, runtime, cliUrl, clusterId, publishedPort

// Child diagnostics may include connection strings. Expose operation and exit code only.
function run(bin, argv, { env = baseEnv, input, label = 'local command', timeout = 120000, bytes = false } = {}) {
  const r = spawnSync(bin, argv, { cwd: work, env, input, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  if (r.error || r.status !== 0) throw new Error(label + ' failed (' + (r.error?.code || r.status) + ')')
  return bytes ? r.stdout : r.stdout.toString('utf8').trim()
}
const docker = (argv, options) => run('docker', ['--context', 'default', ...argv], { label: 'docker ' + argv[0], ...options })
const cliFor = (connection, ...argv) => run(process.execPath, [load.resolve('prisma/build/index.js'), 'migrate', ...argv], {
  env: { ...baseEnv, POSTGRES_URL: connection, CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' }, label: 'prisma migrate ' + argv[0] })
const cli = (...argv) => cliFor(cliUrl, ...argv)
const sql = (statement, dbTarget = dbName) => docker(['exec', '-i', db, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', dbTarget], { input: statement, label: 'isolated PostgreSQL check' })
const requireId = id => { assert(/^[a-f0-9]{64}$/.test(id), 'Missing Docker resource ID'); return id }
function bind(id, port) {
  const v = docker(['port', id, port + '/tcp']).match(/^127\.0\.0\.1:(\d+)$/)
  assert(v && Number(v[1]) > 0 && v[1] !== '55432', 'Not the isolated loopback binding')
  return v[1]
}
async function identity(tx, expectedId = clusterId) {
  const [row] = await tx.$queryRaw`SELECT current_database() AS name, current_user AS role,
    current_setting('server_version_num') AS version, (pg_control_system()).system_identifier::text AS cluster`
  assert(row?.name === dbName && row.role === pgRole && Math.trunc(Number(row.version) / 10000) === 17 && row.cluster === expectedId, 'Connection identity mismatch')
}
function dumpData(targetDb) {
  const text = docker(['exec', db, 'pg_dump', '-U', 'postgres', '-d', targetDb, '--data-only', '--no-owner', '--no-privileges', '--schema=public'])
  // PostgreSQL 17 generates a random psql restriction key for each plain dump.
  return hash(text.replace(/^\\(?:un)?restrict [^\r\n]+$/gm, '').replace(/\r\n/g, '\n'))
}
async function smoke(image, dishId, name) {
  docker(['image', 'inspect', '--format', '{{.Id}}', image]) // Require an existing image; never pull it.
  app = requireId(docker(['run', '-d', '--pull=never', '--network', networkName, '-p', '127.0.0.1::3218',
    '-e', 'PORT=3218', '-e', 'HOSTNAME=0.0.0.0', '-e', 'POSTGRES_URL', image],
    { env: { ...baseEnv, POSTGRES_URL: target(dbHost, 5432, runtimeRole, runtimePass) } }))
  const origin = 'http://127.0.0.1:' + bind(app, 3218)
  const get = path => fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(6000) })
  let ready = false
  for (let i = 0; i < 50 && !ready; ++i) {
    try { const r = await get('/api/users'); ready = r.status === 404; await r.arrayBuffer() } catch {}
    if (!ready) await sleep(250)
  }
  assert(ready, 'Production image not ready')
  const home = await get('/')
  assert(home.ok && (await home.text()).includes(name), 'Synthetic dish absent from SSR HTML')
  const search = await get('/api/dishes?query=' + encodeURIComponent(name))
  assert(search.ok && (await search.json()).some(item => item.id === dishId), 'Synthetic dish absent from search')
  const details = await get('/api/dishes/' + dishId)
  assert(details.ok && (await details.json()).id === dishId, 'Synthetic detail unavailable')
  for (const [path, status] of [['/api/dishes/invalid', 400], ['/api/dishes/2147483647', 404], ['/api/users', 404]]) {
    const r = await get(path); assert.equal(r.status, status); await r.arrayBuffer()
  }
  console.log('Production image: SSR catalog, search, details, 400/404, closed users endpoint: PASS')
}

async function main() {
  const endpoint = docker(['context', 'inspect', 'default', '--format', '{{.Endpoints.docker.Host}}'])
  assert(/^npipe:\/\/\/\/\.\/pipe\/docker_engine$/.test(endpoint) || /^unix:\/\/\//.test(endpoint), 'Require local Docker socket, context default')
  assert.equal(docker(['version', '--format', '{{.Server.Os}}']), 'linux')
  // Only schema, migrations, fixture inputs and generated client are staged. No .env
  // is read via Prisma's CLI or generated schemaEnvPath, even if one exists at root.
  mkdirSync(join(work, 'prisma'))
  for (const name of ['schema.prisma', 'migrations', 'seed-dev-target.ts', 'seed-menu.ts', 'waiter-menu-fixtures.json']) {
    cpSync(join(root, 'prisma', name), join(work, 'prisma', name), { recursive: true })
  }
  for (const name of ['@prisma/client', '.prisma/client']) {
    cpSync(join(root, 'node_modules', name), join(work, 'node_modules', name), { recursive: true })
  }
  assert(!existsSync(join(work, '.env')))
  network = requireId(docker(['network', 'create', '--label', 'waiter.rehearsal=' + nonce, networkName]))
  db = requireId(docker(['run', '-d', '--network', networkName, '--network-alias', dbHost, '--label', 'waiter.rehearsal=' + nonce,
    '-p', '127.0.0.1::5432', '--tmpfs', '/var/lib/postgresql/data:rw,size=256m',
    '-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_DB=' + dbName, pgImage],
    { env: { ...baseEnv, POSTGRES_PASSWORD: password() }, timeout: 300000 }))
  publishedPort = bind(db, 5432)
  let ready = false
  for (let i = 0; i < 90 && !ready; ++i) {
    try { docker(['exec', db, 'pg_isready', '-h', '127.0.0.1', '-p', '5432', '-U', 'postgres', '-d', dbName]); ready = true } catch { await sleep(250) }
  }
  assert(ready, 'Disposable PostgreSQL failed readiness')
  clusterId = sql('SELECT system_identifier FROM pg_control_system()')
  assert(/^\d+$/.test(clusterId))
  console.log('PostgreSQL ' + sql('SHOW server_version') + '; image ' + docker(['inspect', '-f', '{{.Image}}', db]))
  assert.equal(sql("SELECT count(*) FROM pg_tables WHERE schemaname='public'"), '0')
  sql(`CREATE ROLE ${pgRole} LOGIN PASSWORD '${operatorPass}'; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${runtimePass}';
    ALTER DATABASE ${dbName} OWNER TO ${pgRole}; GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO ${pgRole};`)
  cliUrl = target('127.0.0.1', publishedPort, pgRole, operatorPass)
  const isolated = createRequire(join(work, 'driver.cjs'))
  // The committed TypeScript helpers are imported, not their legacy executable entrypoints.
  load('ts-node').register({ skipProject: true, transpileOnly: true, compilerOptions: {
    module: 'CommonJS', moduleResolution: 'node', resolveJsonModule: true, esModuleInterop: true } })
  // On Windows a loaded native DLL cannot be removed before its Node process exits.
  // Load the same installed binary from its original, stable dependency location.
  if (process.platform === 'win32') {
    const nativeEngine = join(root, 'node_modules/.prisma/client/query_engine-windows.dll.node')
    assert(existsSync(nativeEngine), 'Generate the locked native Prisma Client before rehearsal')
    process.env.PRISMA_QUERY_ENGINE_LIBRARY = nativeEngine
  }
  const { PrismaClient } = isolated('@prisma/client')
  assert.equal(isolated('./prisma/waiter-menu-fixtures.json').testData, true, 'Fixture must be marked synthetic')
  const { seedMenu } = isolated('./prisma/seed-menu.ts')
  const { assertDevMigrations } = isolated('./prisma/seed-dev-target.ts')
  client = new PrismaClient({ datasourceUrl: cliUrl })
  await client.$transaction(async tx => {
    await identity(tx)
    await assert.rejects(() => identity(tx, 'deliberately-wrong-cluster'), /Connection identity mismatch/)
  })
  console.log('Empty database, local cluster identity and wrong-target rejection: PASS')
  cli('deploy', '--schema', schema)
  const ledger = () => sql('SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')
  const migrated = ledger()
  await client.$transaction(assertDevMigrations)
  const before = dumpData(dbName)
  cli('deploy', '--schema', schema)
  assert.equal(dumpData(dbName), before)
  cli('diff', '--from-schema-datasource', schema, '--to-schema-datamodel', schema, '--exit-code')
  console.log('Applied migrations: ' + migrated + '; second deploy unchanged; checksums match; schema drift: 0')
  const seed = () => client.$transaction(async tx => {
    await identity(tx); await assertDevMigrations(tx); await seedMenu(tx, false)
  }, { timeout: 120000 })
  await seed()
  const counts = await Promise.all([client.category.count(), client.dish.count(), client.ingredient.count(), client.allergen.count(), client.user.count()])
  assert.equal(counts[0], 11); assert.equal(counts[1], 33); assert.equal(counts[4], 0)
  const first = dumpData(dbName)
  await seed(); assert.equal(dumpData(dbName), first)
  console.log('Seed categories/dishes/ingredients/allergens/users: ' + counts.join('/') + '; repeated seed unchanged')
  sql(`GRANT USAGE ON SCHEMA public TO ${runtimeRole}; GRANT SELECT ON "Category","Dish","Ingredient","Allergen","_DishToIngredient","_AllergenToDish" TO ${runtimeRole};`)
  runtime = new PrismaClient({ datasourceUrl: target('127.0.0.1', publishedPort, runtimeRole, runtimePass) })
  const [permission] = await runtime.$queryRaw`SELECT current_user AS role, has_table_privilege(current_user,'"Dish"','INSERT') AS insert, has_schema_privilege(current_user,'public','CREATE') AS ddl`
  assert(permission.role === runtimeRole && !permission.insert && !permission.ddl && await runtime.dish.count() === 33)
  console.log('Separate catalog runtime identity: reads 33 dishes; no INSERT or schema CREATE')
  const restored = 'restore_' + nonce
  sql('CREATE DATABASE ' + restored + ' OWNER ' + pgRole)
  const archive = docker(['exec', db, 'pg_dump', '-Fc', '--no-owner', '--no-privileges', '-U', 'postgres', '-d', dbName], { bytes: true })
  docker(['exec', '-i', db, 'pg_restore', '--exit-on-error', '--no-owner', '--no-privileges', '-U', pgRole, '-d', restored], { input: archive })
  assert.equal(dumpData(restored), first)
  const restoreUrl = new URL(cliUrl); restoreUrl.pathname = '/' + restored
  cliFor(restoreUrl.href, 'diff', '--from-schema-datasource', schema, '--to-schema-datamodel', schema, '--exit-code')
  console.log('Disposable pg_dump/restore: ' + archive.length + ' bytes; schema drift: 0; restored data and sequence state match')
  if (args.length) {
    const dish = await runtime.dish.findFirstOrThrow({ where: { isPublished: true }, orderBy: { id: 'asc' }, select: { id: true, name: true } })
    await smoke(args[1], dish.id, dish.name)
  }
}
try {
  await main()
} catch (error) {
  // Prisma messages may contain SQL or a credential. Only emit our own assertions
  // or safe operation labels; do not dump child stderr or the process environment.
  console.error(error?.code === 'ERR_ASSERTION' ? 'Assertion failed: ' + (error.generatedMessage ? 'result did not match' : error.message) :
    /^(docker |prisma migrate |isolated PostgreSQL check)/.test(error?.message ?? '') ? error.message : 'PG17 rehearsal failed: ' + (error?.code ?? error?.name ?? 'unknown'))
  process.exitCode = 1
} finally {
  for (const c of [runtime, client]) if (c) await c.$disconnect().catch(() => { process.exitCode = 1 })
  for (const [id, op] of [[app, ['rm', '-fv']], [db, ['rm', '-fv']], [network, ['network', 'rm']]]) {
    if (id) try { docker([...op, id]) } catch { console.error('Cleanup required for owned Docker ID ' + id); process.exitCode = 1 }
  }
  // Unique directory created by this invocation, not the repository or user data.
  assert(dirname(realpathSync(work)) === realpathSync(tmpdir()))
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
