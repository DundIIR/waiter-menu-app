/**
 * Release-only contract: exact operator DSN on stdin from the pinned migration-only
 * Lockbox version. Never use as an app entrypoint. No seed/reset/resolve.
 * Prisma 6 CLI: https://www.prisma.io/docs/orm/v6/reference/prisma-cli-reference
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const load = createRequire(import.meta.url)
const version = '6.15.0'
const databaseId = 'db_j6gqc0ivigqfkqzku75tw4ix'
const projectId = 'proj_s8lz2pyv0csxggxmn32yvz9q'
// These are verified, *already applied* migrations, not permission to apply them.
// There is deliberately no dynamic allowlist. Approving a new pending migration
// requires separate review of its exact SQL hash, a pre-migration schema baseline,
// and compatibility with the last known-good app revision (expand-only).
export const established = Object.freeze({
  '20261106000000_init': 'f8963ad18d7cd7bf09a33e84bcdf4390739c6a266ae78a76853b5e6d1f489c93',
  '20261106010000_add_dishes': '7b0f474ba0c727d1c06762315920f7ec224167bdaeb25ab0931f2ccb4f2c6838',
})
const schemaHash = '82b667c18e279c867c880ecf4899c24c1cd0c885d877a310e65859546abb3046'
const providerHash = '162ff5818ed32b5113b4fb76482715281a9f8809c6ebd1b72dd604de469f1746'
const sha = value => createHash('sha256').update(value).digest('hex')
class GateError extends Error {}
function need(ok, code) { if (!ok) throw new GateError(code) }

export function expectedTarget(env) {
  need(env.WAITER_DEV_DATABASE_ID === databaseId && env.WAITER_DEV_PROJECT_ID === projectId, 'unexpected-project-or-database')
  const marker = env.WAITER_DEV_MARKER_UUID
  need(typeof marker === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(marker), 'invalid-dev-marker')
  const directHash = env.WAITER_DEV_DIRECT_SHA256
  need(typeof directHash === 'string' && /^[a-f0-9]{64}$/.test(directHash), 'invalid-direct-attestation')
  return { databaseId, projectId, marker, directHash }
}

export function strictDirect(input) {
  const dsn = input.replace(/\r?\n$/, '')
  need(dsn.length > 0 && dsn.length < 4096 && !/[\s\\#]/u.test(dsn) &&
    [...dsn].every(c => c.charCodeAt(0) >= 33 && c.charCodeAt(0) < 127), 'invalid-direct-url')
  let u
  try { u = new URL(dsn) } catch { throw new GateError('invalid-direct-url') }
  need(['postgres:', 'postgresql:'].includes(u.protocol) && u.hostname === 'db.prisma.io' &&
    u.port === '5432' && u.pathname === '/postgres' && u.username && u.password, 'not-dev-direct-endpoint')
  const options = { sslmode: 'require', sslaccept: 'strict', schema: 'public' }, pairs = [...u.searchParams]
  need(u.search === '?' + pairs.map(([k,v]) => k + '=' + v).join('&') &&
    pairs.every(([k,v]) => Object.hasOwn(options, k) && v === options[k]) &&
    new Set(pairs.map(([k]) => k)).size === pairs.length &&
    u.searchParams.has('sslmode') && u.searchParams.has('sslaccept'), 'unsafe-direct-url-options')
  return dsn
}

export function validateLedger(rows) {
  const names = Object.keys(established)
  need(rows.length === names.length && names.every(name => {
    const matches = rows.filter(r => r.name === name)
    return matches.length === 1 && matches[0].checksum === established[name] &&
      matches[0].complete === true && matches[0].reverted === false
  }), 'pending-failed-or-divergent-history')
  return [] // No approved pending transitions from this prepared baseline.
}

export function validateIdentity(rows, expected, fingerprint) {
  const row = rows[0]
  need(rows.length === 1 && row.singleton === true && row.marker === expected.marker &&
    row.project_id === expected.projectId && row.database_id === expected.databaseId &&
    row.direct_url_sha256 === fingerprint && row.role_matches === true && row.db_ok === true,
  'database-or-direct-credential-not-attested')
}

export function checkedFiles(dir) {
  const files = new Map()
  need(lstatSync(dir).isDirectory(), 'not-a-prisma-directory')
  const verify = (rel, hash, normalize = false) => {
    const p = join(dir, rel)
    need(lstatSync(p).isFile(), 'nonregular-prisma-input')
    const data = readFileSync(p)
    need(sha(normalize ? data.toString('utf8').replaceAll('\r\n', '\n') : data) === hash, 'unapproved-schema-or-sql')
    files.set(rel, data)
  }
  verify('schema.prisma', schemaHash, true)
  const migrations = join(dir, 'migrations')
  need(lstatSync(migrations).isDirectory(), 'invalid-migrations-directory')
  const names = readdirSync(migrations).sort()
  need(JSON.stringify(names) === JSON.stringify([...Object.keys(established), 'migration_lock.toml'].sort()), 'unapproved-migration-list')
  verify('migrations/migration_lock.toml', providerHash)
  for (const [name, hash] of Object.entries(established)) {
    const folder = join(migrations, name)
    need(lstatSync(folder).isDirectory() && JSON.stringify(readdirSync(folder)) === '["migration.sql"]', 'unexpected-migration-content')
    verify('migrations/' + name + '/migration.sql', hash)
  }
  return files
}

async function attest(tx, expected, fingerprint) {
  const identity = await tx.$queryRaw`SELECT singleton, marker::text AS marker, project_id, database_id,
    direct_url_sha256::text AS direct_url_sha256, (session_role = session_user AND current_user = session_user) AS role_matches,
    (current_database() = 'postgres' AND pg_catalog.current_setting('server_version_num')::integer / 10000 = 17) AS db_ok
    FROM waiter_dev_guard.target`
  validateIdentity(identity, expected, fingerprint)
  return validateLedger(await tx.$queryRaw`SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS complete,
    rolled_back_at IS NOT NULL AS reverted FROM public._prisma_migrations`)
}

export async function guardedDeploy(check, diff, deploy) {
  const pending = await check()
  await diff() // migrate deploy alone does not detect schema drift.
  if (!pending.length) return 'checked-no-op'
  // Deliberately empty until separate approval adds the exact expand-only change,
  // pre/post baselines, and tests confirming compatibility with the old revision.
  const approvedPending = new Map()
  need(pending.every(({ name, checksum }) => approvedPending.has(name) && approvedPending.get(name) === checksum), 'unapproved-pending-migration')
  await deploy()
  need((await check()).length === 0, 'pending-after-deploy')
  await diff()
  return 'deployed'
}

async function main() {
  need(process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_REF === 'refs/heads/dev' &&
    process.platform === 'linux' && process.argv.length === 2, 'dev-linux-ci-required')
  const target = expectedTarget(process.env)
  need(!process.stdin.isTTY, 'piped-credential-required')
  let input = ''
  for await (const chunk of process.stdin) {
    input += chunk.toString('utf8')
    need(input.length < 4098, 'input-too-large')
  }
  const dsn = strictDirect(input)
  const fingerprint = sha(dsn)
  need(fingerprint === target.directHash, 'direct-credential-hash-mismatch')
  for (const pkg of ['prisma', '@prisma/client', '.prisma/client']) {
    need(load(pkg + '/package.json').version === version, 'locked-prisma-required')
  }
  const files = checkedFiles(join(root, 'prisma'))
  const prev = process.cwd(), work = mkdtempSync(join(tmpdir(), 'waiter-ci-migrate-'))
  let client
  try {
    writeFileSync(join(work, 'package.json'), '{"private":true}')
    for (const [file, bytes] of files) {
      const out = join(work, 'prisma', file)
      mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, bytes)
    }
    // Generated Prisma Client resolves dotenv relative to its generated directory.
    // Copy it, not the repo, so neither the client nor CLI can load a project .env.
    for (const pkg of ['@prisma/client', '.prisma/client']) {
      const to = join(work, 'node_modules', pkg)
      mkdirSync(dirname(to), { recursive: true })
      cpSync(join(root, 'node_modules', pkg), to, { recursive: true })
    }
    process.chdir(work)
    const { PrismaClient } = createRequire(join(work, 'entry.cjs'))('@prisma/client')
    client = new PrismaClient({ datasourceUrl: dsn, errorFormat: 'minimal', log: [] })
    const schema = join(work, 'prisma', 'schema.prisma')
    const cli = (args, code) => {
      const result = spawnSync(process.execPath, [load.resolve('prisma/build/index.js'), 'migrate', ...args], {
        cwd: work, stdio: 'ignore', timeout: 45000, killSignal: 'SIGKILL',
        env: { PATH: process.env.PATH, HOME: work, POSTGRES_URL: dsn, CI: 'true', CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' },
      })
      need(!result.error && result.status === 0, code)
    }
    return await client.$transaction(async tx => {
      const locks = await tx.$queryRaw`SELECT pg_catalog.pg_try_advisory_xact_lock(1748270365) AS locked`
      need(locks[0]?.locked === true, 'another-dev-db-operation-active')
      return guardedDeploy(() => attest(tx, target, fingerprint),
        () => cli(['diff', '--from-schema-datasource', schema, '--to-schema-datamodel', schema, '--exit-code'], 'schema-drift-or-diff-error'),
        () => cli(['deploy', '--schema', schema], 'migrate-deploy-failed'))
    }, { timeout: 165000, isolationLevel: 'ReadCommitted' })
  } finally {
    try { if (client) await client.$disconnect() } finally { process.chdir(prev); rmSync(work, { recursive: true, force: true }) }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(result => console.log('Waiter Dev: target, ledger and Prisma schema verified; ' + result + '.'))
    .catch(error => { console.error('Waiter Dev migration stopped: ' + (error instanceof GateError ? error.message : 'operation-failed')); process.exitCode = 1 })
}
