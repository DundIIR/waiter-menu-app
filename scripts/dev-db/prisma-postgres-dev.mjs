/** Manual, fail-closed Waiter Dev database runner. See README; never invoke from CI or app startup. */
import { spawn } from 'node:child_process'
import { createHash, timingSafeEqual } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const load = createRequire(import.meta.url)
const namedMigrations = {
  '20261106000000_init': 'f8963ad18d7cd7bf09a33e84bcdf4390739c6a266ae78a76853b5e6d1f489c93',
  '20261106010000_add_dishes': '7b0f474ba0c727d1c06762315920f7ec224167bdaeb25ab0931f2ccb4f2c6838',
}
const files = {
  'schema.prisma': '0f10a1e2e5b4d0c4f62e79addc5b84563ba73a7c153a15d11d4961c8216f6775',
  'seed-menu.ts': '94ba18cdac9e4a46e644ee45cdbb421bb29ea1ef5a11ccb36dd37297bcf4f013',
  'seed-dev-target.ts': 'd51ab0d035218278e43c5b4ea3ea194af859d24f431c43dd524685905d4df664',
  'waiter-menu-fixtures.json': '8d74fb04a1356f5625eef58aee7c7f9315ef98b43d0de1f63c03556cb30a7dd7',
  'migrations/migration_lock.toml': '162ff5818ed32b5113b4fb76482715281a9f8809c6ebd1b72dd604de469f1746',
  ...Object.fromEntries(Object.entries(namedMigrations).map(([name, hash]) => ['migrations/' + name + '/migration.sql', hash])),
}
const expectedSeed = { Category: 11, Dish: 33, Ingredient: 133, Allergen: 4 }
const hasSeq = ['User', 'Category', 'Product', 'Ingredient', 'ProductItem', 'Cart', 'CartItem', 'Order',
  'VerificationCode', 'Story', 'StoryItem', 'Dish', 'Allergen']
const seedTables = ['Category', 'Dish', 'Ingredient', 'Allergen', '_DishToIngredient', '_AllergenToDish']
const publicTables = [...hasSeq, '_IngredientToProduct', '_CartItemToIngredient', '_DishToIngredient', '_AllergenToDish', '_prisma_migrations'].sort()
const emptyTables = publicTables.filter(table => !seedTables.includes(table) && table !== '_prisma_migrations')
const sha256 = value => createHash('sha256').update(value).digest('hex')
const hex = /^[0-9a-f]{64}$/
const identifier = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,99}$/
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
class RunnerError extends Error {}
function need(ok, code) { if (!ok) throw new RunnerError(code) }
function keys(value, names) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...names].sort())
}
function sameHex(left, right) {
  return hex.test(left) && hex.test(right) && timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'))
}
async function request() {
  need(!process.stdin.isTTY, 'stdin-pipe-required')
  let input = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    input += chunk
    need(input.length < 8192, 'stdin-too-large')
  }
  try { return JSON.parse(input) } catch { throw new RunnerError('invalid-json') }
}
function validate(action, value) {
  const pooled = action === 'verify-pooled'
  const needsMarker = pooled || action === 'apply'
  need(keys(value, needsMarker ? ['target', 'attestation', 'url', 'marker'] : ['target', 'attestation', 'url']), 'invalid-input-shape')
  const { target, attestation, url, marker } = value
  need(keys(target, ['workspaceId', 'projectId', 'databaseId', 'name', 'region', 'plan']), 'invalid-target')
  need(target.name === 'waiter-dev' && target.region === 'eu-central-1' && target.plan === 'free' &&
    ['workspaceId', 'projectId', 'databaseId'].every(k => typeof target[k] === 'string' && identifier.test(target[k])), 'unapproved-target')
  need(keys(attestation, ['workspaceId', 'projectId', 'databaseId', 'credentialId', 'username', 'kind', 'source', 'urlSha256']), 'invalid-attestation')
  need(['workspaceId', 'projectId', 'databaseId'].every(k => attestation[k] === target[k]) &&
    typeof attestation.credentialId === 'string' && identifier.test(attestation.credentialId) &&
    typeof attestation.username === 'string' && /^[A-Za-z0-9_!-]{3,254}$/.test(attestation.username) &&
    attestation.source === 'empty' && attestation.kind === (pooled ? 'pooled' : 'direct'), 'attestation-mismatch')
  if (needsMarker) need(typeof marker === 'string' && uuid.test(marker), 'invalid-marker')
  need(typeof url === 'string' && url.length < 4096 && !/[\x00-\x20\x7f\\#]/.test(url), 'invalid-url')
  let parsed
  try { parsed = new URL(url) } catch { throw new RunnerError('invalid-url') }
  let username, password
  try { username = decodeURIComponent(parsed.username); password = decodeURIComponent(parsed.password) } catch { throw new RunnerError('invalid-url-encoding') }
  need(['postgres:', 'postgresql:'].includes(parsed.protocol) &&
    parsed.hostname === (pooled ? 'pooled.db.prisma.io' : 'db.prisma.io') && parsed.port === '5432' &&
    parsed.pathname === '/postgres' && !parsed.hash && username === attestation.username && parsed.password.length > 0, 'unapproved-endpoint')
  const allow = { sslmode: 'require', sslaccept: 'strict', schema: 'public' }
  const opts = [...parsed.searchParams]
  need(opts.every(([k, v]) => Object.hasOwn(allow, k) && allow[k] === v) && new Set(opts.map(([k]) => k)).size === opts.length &&
    parsed.search === '?' + opts.map(([k, v]) => k + '=' + v).join('&') &&
    parsed.searchParams.get('sslmode') === 'require' && parsed.searchParams.get('sslaccept') === 'strict', 'unapproved-url-options')
  need(typeof attestation.urlSha256 === 'string' && sameHex(sha256(url), attestation.urlSha256), 'credential-url-mismatch')
  return { ...value, passwordDigest: sha256(JSON.stringify([username, password])) }
}

const step = { name: 'input' }
let work, client, priorCwd
const locked = async tx => {
  const [result] = await tx.$queryRaw`SELECT pg_catalog.pg_try_advisory_xact_lock(1748270365) AS locked`
  need(result?.locked === true, 'another-dev-operation-active')
}
async function identify(tx) {
  const [row] = await tx.$queryRaw`SELECT pg_catalog.current_database() AS database, current_user::text AS role,
    session_user::text AS session_role, pg_catalog.current_setting('server_version_num') AS version`
  need(row?.database === 'postgres' && typeof row.role === 'string' && row.role === row.session_role &&
    Math.floor(Number(row.version) / 10000) === 17, 'unexpected-database-identity-or-version')
  return row
}
async function guardPresent(tx) {
  const [row] = await tx.$queryRaw`SELECT pg_catalog.to_regnamespace('waiter_dev_guard') IS NOT NULL AS present`
  return row?.present === true
}
async function requireEmptyPublic(tx) {
  // Managed Prisma Postgres includes pg_stat_statements in public on a new DB.
  // Ignore only known members of that extension, never ordinary application tables.
  const [row] = await tx.$queryRaw`WITH n AS (
    SELECT pg_catalog.to_regnamespace('public')::oid AS oid
  ), members AS (
    SELECT d.classid,d.objid FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_extension e ON e.oid=d.refobjid
      WHERE d.refclassid='pg_catalog.pg_extension'::regclass AND d.deptype='e' AND e.extname='pg_stat_statements'
  ), provider_objects AS (
    SELECT m.classid,m.objid FROM members m JOIN pg_catalog.pg_class c ON c.oid=m.objid
      WHERE m.classid='pg_catalog.pg_class'::regclass AND c.relkind='v' AND c.relname IN ('pg_stat_statements','pg_stat_statements_info')
    UNION ALL SELECT m.classid,m.objid FROM members m JOIN pg_catalog.pg_proc p ON p.oid=m.objid
      WHERE m.classid='pg_catalog.pg_proc'::regclass
    UNION ALL SELECT m.classid,m.objid FROM members m JOIN pg_catalog.pg_type t ON t.oid=m.objid
      WHERE m.classid='pg_catalog.pg_type'::regclass
    UNION ALL SELECT 'pg_catalog.pg_extension'::regclass::oid,e.oid FROM pg_catalog.pg_extension e WHERE e.extname='pg_stat_statements'
  ), objects AS (
    SELECT 'pg_catalog.pg_class'::regclass::oid AS classid,c.oid AS objid FROM pg_catalog.pg_class c JOIN n ON c.relnamespace=n.oid
    UNION SELECT 'pg_catalog.pg_proc'::regclass::oid,p.oid FROM pg_catalog.pg_proc p JOIN n ON p.pronamespace=n.oid
    UNION SELECT 'pg_catalog.pg_type'::regclass::oid,t.oid FROM pg_catalog.pg_type t JOIN n ON t.typnamespace=n.oid
  )
  SELECT n.oid IS NOT NULL AS present, EXISTS(
    SELECT 1 FROM objects o WHERE NOT EXISTS(SELECT 1 FROM provider_objects e WHERE e.classid=o.classid AND e.objid=o.objid)
  ) AS occupied FROM n`
  need(row?.present && !row.occupied, 'public-schema-not-fresh')
}
async function requireFresh(tx) {
  await identify(tx)
  await requireEmptyPublic(tx)
  need(!(await guardPresent(tx)), 'target-already-marked')
}
async function guard(tx, input) {
  const identity = await identify(tx)
  need(await guardPresent(tx), 'missing-guard-schema')
  const rows = await tx.$queryRaw`SELECT singleton, marker::text AS marker, workspace_id, project_id, database_id, session_role,
    direct_credential_id, direct_url_sha256, direct_password_digest, seed_digest
    FROM waiter_dev_guard.target`
  const row = rows[0], target = input.target
  need(rows.length === 1 && row.singleton === true && row.marker === input.marker && row.workspace_id === target.workspaceId &&
    row.project_id === target.projectId && row.database_id === target.databaseId && row.session_role === identity.session_role, 'database-marker-mismatch')
  if (input.attestation.kind === 'direct') {
    need(row.direct_credential_id === input.attestation.credentialId &&
      sameHex(row.direct_url_sha256?.trim(), input.attestation.urlSha256), 'operator-credential-changed')
  } else {
    need(row.direct_credential_id !== input.attestation.credentialId && !sameHex(row.direct_password_digest?.trim(), input.passwordDigest),
      'runtime-reuses-operator-credential')
  }
  return row.seed_digest?.trim() ?? null
}
function cli(args, url, smokeCode) {
  return new Promise((ok, fail) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|SystemRoot|WINDIR|ComSpec|PATHEXT|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|ProgramData|SystemDrive|LANG)$/i.test(k)))
    const child = spawn(process.execPath, [load.resolve('prisma/build/index.js'), 'migrate', ...args], {
      cwd: work, env: { ...env, POSTGRES_URL: url, CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' },
      stdio: 'ignore', windowsHide: true, timeout: 60000,
    })
    child.on('error', () => fail(new RunnerError(smokeCode)))
    child.on('close', code => code === 0 ? ok() : fail(new RunnerError(smokeCode)))
  })
}
async function relations(tx) {
  const rows = await tx.$queryRaw`SELECT c.relname::text AS name
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f') AND NOT (
      c.relkind='v' AND c.relname IN ('pg_stat_statements','pg_stat_statements_info')
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_extension e ON e.oid=d.refobjid
        WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=c.oid AND d.refclassid='pg_catalog.pg_extension'::regclass AND d.deptype='e' AND e.extname='pg_stat_statements')
    )`
  need(JSON.stringify(rows.map(row => row.name).sort()) === JSON.stringify(publicTables), 'public-relations-differ')
  const sequences = await tx.$queryRaw`SELECT c.relname::text AS name
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'S'`
  need(JSON.stringify(sequences.map(row => row.name).sort()) === JSON.stringify(hasSeq.map(t => t + '_id_seq').sort()), 'public-sequences-differ')
  const objects = await tx.$queryRaw`SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
      AND NOT (EXISTS(SELECT 1 FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_extension e ON e.oid=d.refobjid
          WHERE d.classid='pg_catalog.pg_proc'::regclass AND d.objid=p.oid AND d.refclassid='pg_catalog.pg_extension'::regclass AND d.deptype='e' AND e.extname='pg_stat_statements'))
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
        JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal
    ) AS unexpected`
  need(!objects[0]?.unexpected, 'unexpected-public-routine-or-trigger')
}
async function tableCount(tx, table) {
  // identifiers below come only from the fixed constant table lists above.
  const [row] = await tx.$queryRawUnsafe('SELECT count(*)::text AS count FROM public."' + table + '"')
  return Number(row.count)
}
async function digest(tx, expected) {
  await relations(tx)
  for (const table of emptyTables) need(await tableCount(tx, table) === 0, 'unexpected-nonfixture-rows')
  const checks = {}
  for (const table of seedTables) {
    const count = await tableCount(tx, table)
    const bound = Object.hasOwn(expectedSeed, table) ? expectedSeed[table] : 2000
    need(expected ? count <= bound && (Object.hasOwn(expectedSeed, table) ? count === bound : count > 0) : count === 0, 'unexpected-fixture-count')
    checks[table] = count
  }
  if (expected) {
    const [row] = await tx.$queryRaw`SELECT count(*)::int AS num FROM public."Dish" WHERE "isPublished"`
    need(row.num === 33, 'dish-publication-mismatch')
  }
  const pieces = []
  for (const table of [...seedTables, '_prisma_migrations']) {
    const [row] = await tx.$queryRawUnsafe(
      'SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE "C"), \'[]\'::jsonb)::text AS data FROM public."' + table + '" t')
    pieces.push([table, sha256(row.data)])
  }
  for (const table of hasSeq) {
    const [row] = await tx.$queryRawUnsafe('SELECT last_value::text AS last, is_called FROM public."' + table + '_id_seq"')
    if (!expected || !seedTables.includes(table)) need(row.last === '1' && row.is_called === false, 'unexpected-unused-sequence-state')
    pieces.push([table + '_id_seq', row.last, row.is_called])
  }
  return { counts: { ...checks, User: 0 }, sha256: sha256(JSON.stringify(pieces)) }
}
function staging() {
  need(load('prisma/package.json').version === '6.15.0' && load('@prisma/client/package.json').version === '6.15.0', 'prisma-version-not-locked')
  const cur = realpathSync(tmpdir())
  work = mkdtempSync(join(cur, 'waiter-prisma-dev-'))
  need(dirname(realpathSync(work)) === cur, 'staging-path-invalid')
  mkdirSync(join(work, 'prisma'))
  for (const [file, hash] of Object.entries(files)) {
    const from = join(root, 'prisma', file), to = join(work, 'prisma', file)
    need(sha256(readFileSync(from)) === hash, 'audited-input-files-changed')
    mkdirSync(dirname(to), { recursive: true })
    cpSync(from, to)
    need(sha256(readFileSync(to)) === hash, 'staging-checksum-mismatch')
  }
  for (const name of ['@prisma/client', '.prisma/client']) cpSync(join(root, 'node_modules', name), join(work, 'node_modules', name), { recursive: true })
  need(!existsSync(join(work, '.env')) && !existsSync(join(work, 'prisma/.env')), 'staging-has-dotenv')
  // Windows locks a loaded DLL until process exit; reference the installed binary, not a temporary copy.
  if (process.platform === 'win32') {
    const nativeEngine = join(root, 'node_modules/.prisma/client/query_engine-windows.dll.node')
    need(existsSync(nativeEngine), 'locked-native-client-not-generated')
    process.env.PRISMA_QUERY_ENGINE_LIBRARY = nativeEngine
  }
  priorCwd = process.cwd()
  process.chdir(work)
  load('ts-node').register({ skipProject: true, transpileOnly: true, compilerOptions: {
    module: 'CommonJS', moduleResolution: 'node', resolveJsonModule: true, esModuleInterop: true,
  } })
  return createRequire(join(work, 'runner.cjs'))
}
const readOnly = async tx => { await tx.$executeRaw`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY` }

async function run(action, input) {
  step.name = 'staging'
  // Only dependencies staged from the repository. No .env, overrideable engine, or project runtime config.
  const staged = staging()
  const { PrismaClient, Prisma } = staged('@prisma/client')
  need(Prisma.prismaVersion.client === '6.15.0', 'generated-client-version-not-locked')
  need(staged('./prisma/waiter-menu-fixtures.json').testData === true, 'synthetic-fixtures-required')
  const { assertDevMigrations } = staged('./prisma/seed-dev-target.ts')
  const { seedMenu } = staged('./prisma/seed-menu.ts')
  client = new PrismaClient({ datasourceUrl: input.url, errorFormat: 'minimal', log: [] })
  step.name = action
  if (action === 'inspect-public') {
    return await client.$transaction(async tx => {
      await readOnly(tx)
      await identify(tx)
      const details = await tx.$queryRaw`WITH n AS (
        SELECT oid FROM pg_catalog.pg_namespace WHERE nspname='public'
      ), objects AS (
        SELECT 'class'::text AS kind, c.relkind::text AS subkind, c.oid, 'pg_catalog.pg_class'::regclass::oid AS classid FROM pg_catalog.pg_class c JOIN n ON c.relnamespace=n.oid
        UNION ALL SELECT 'proc', p.prokind::text, p.oid, 'pg_catalog.pg_proc'::regclass::oid FROM pg_catalog.pg_proc p JOIN n ON p.pronamespace=n.oid
        UNION ALL SELECT 'type', t.typtype::text, t.oid, 'pg_catalog.pg_type'::regclass::oid FROM pg_catalog.pg_type t JOIN n ON t.typnamespace=n.oid
      ) SELECT o.kind, o.subkind, COALESCE(e.extname::text,'none') AS extension, count(*)::int AS count
        FROM objects o LEFT JOIN pg_catalog.pg_depend d ON d.classid=o.classid AND d.objid=o.oid AND d.refclassid='pg_catalog.pg_extension'::regclass AND d.deptype='e'
        LEFT JOIN pg_catalog.pg_extension e ON e.oid=d.refobjid GROUP BY 1,2,3 ORDER BY 1,2,3`
      const [summary] = await tx.$queryRaw`SELECT
        pg_catalog.to_regnamespace('public') IS NOT NULL AS "hasPublic",
        pg_catalog.to_regclass('public._prisma_migrations') IS NOT NULL AS "hasLedger",
        pg_catalog.to_regnamespace('waiter_dev_guard') IS NOT NULL AS "hasGuard"`
      return { summary, details: details.map(row => ({ ...row, extension: /^[a-zA-Z0-9_-]+$/.test(row.extension) ? row.extension : 'unknown' })) }
    })
  }
  if (action === 'preflight') {
    await client.$transaction(async tx => { await readOnly(tx); await requireFresh(tx) })
    return { fresh: true, pgMajor: 17 }
  }
  if (action === 'bootstrap') {
    return await client.$transaction(async tx => {
      await locked(tx)
      await requireFresh(tx)
      const identity = await identify(tx)
      await tx.$executeRaw`CREATE SCHEMA waiter_dev_guard`
      await tx.$executeRaw`CREATE TABLE waiter_dev_guard.target (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        marker uuid NOT NULL UNIQUE DEFAULT pg_catalog.gen_random_uuid(),
        workspace_id text NOT NULL, project_id text NOT NULL, database_id text NOT NULL, session_role text NOT NULL,
        direct_credential_id text NOT NULL, direct_url_sha256 char(64) NOT NULL,
        direct_password_digest char(64) NOT NULL, seed_digest char(64)
      )`
      const [row] = await tx.$queryRaw`INSERT INTO waiter_dev_guard.target
        (workspace_id, project_id, database_id, session_role, direct_credential_id, direct_url_sha256, direct_password_digest) VALUES
        (${input.target.workspaceId}, ${input.target.projectId}, ${input.target.databaseId}, ${identity.session_role},
         ${input.attestation.credentialId}, ${input.attestation.urlSha256}, ${input.passwordDigest})
        RETURNING marker::text AS marker`
      need(uuid.test(row?.marker), 'database-generated-marker-invalid')
      return { workspaceId: input.target.workspaceId, projectId: input.target.projectId, databaseId: input.target.databaseId, marker: row.marker }
    })
  }
  if (action === 'verify-pooled') {
    return await client.$transaction(async tx => {
      await readOnly(tx)
      const receipt = await guard(tx, input)
      need(receipt, 'seed-receipt-missing')
      await assertDevMigrations(tx)
      const result = await digest(tx, true)
      need(sameHex(receipt, result.sha256), 'seed-receipt-no-longer-matches')
      return { pooledReadOnly: true, counts: result.counts, digest: result.sha256 }
    }, { timeout: 60000 })
  }
  const schema = join(work, 'prisma/schema.prisma')
  return await client.$transaction(async tx => {
    await locked(tx)
    const priorReceipt = await guard(tx, input)
    const [ledger] = await tx.$queryRaw`SELECT pg_catalog.to_regclass('public._prisma_migrations') IS NOT NULL AS present`
    // The operator lock spans both external CLI runs. Nothing is written through
    // this transaction until the exact ledger, drift check and synthetic target agree.
    if (!ledger.present) {
      need(!priorReceipt, 'seed-receipt-without-migration-ledger')
      await requireEmptyPublic(tx)
    } else {
      await assertDevMigrations(tx)
      const current = await digest(tx, Boolean(priorReceipt))
      if (priorReceipt) need(sameHex(priorReceipt, current.sha256), 'seed-receipt-no-longer-matches')
    }
    await cli(['deploy', '--schema', schema], input.url, 'initial-migrate-deploy-failed')
    await assertDevMigrations(tx)
    const beforeReplay = await digest(tx, Boolean(priorReceipt))
    await cli(['deploy', '--schema', schema], input.url, 'repeat-migrate-deploy-failed')
    await assertDevMigrations(tx)
    need(sameHex(beforeReplay.sha256, (await digest(tx, Boolean(priorReceipt))).sha256), 'migrate-replay-changed-data')
    await cli(['diff', '--from-schema-datasource', schema, '--to-schema-datamodel', schema, '--exit-code'], input.url, 'schema-drift-or-diff-error')
    need((await guard(tx, input)) === priorReceipt, 'guard-changed-during-migration')
    await assertDevMigrations(tx)
    await seedMenu(tx, false)
    const result = await digest(tx, true)
    if (priorReceipt) need(sameHex(priorReceipt, result.sha256), 'seed-rerun-changed-data')
    await seedMenu(tx, false)
    need(sameHex(result.sha256, (await digest(tx, true)).sha256), 'second-seed-changed-data')
    if (!priorReceipt) {
      const updated = await tx.$executeRaw`UPDATE waiter_dev_guard.target SET seed_digest = ${result.sha256} WHERE singleton AND seed_digest IS NULL`
      need(updated === 1, 'seed-receipt-not-written')
    }
    return { migrations: Object.keys(namedMigrations), repeatedDeployUnchanged: true, schemaDrift: 0,
      repeatedSeedUnchanged: true, counts: result.counts, digest: result.sha256 }
  }, { timeout: 240000, isolationLevel: 'ReadCommitted' })
}

let result
try {
  const argv = process.argv.slice(2)
  const dry = argv[0] === '--validate-input'
  const action = dry ? argv[1] : argv[0]
  need((dry && argv.length === 2 || !dry && argv.length === 1) &&
    ['inspect-public', 'preflight', 'bootstrap', 'apply', 'verify-pooled'].includes(action), 'unsupported-action')
  const input = validate(action, await request())
  if (dry) result = { validated: true, connectionAttempted: false }
  else {
    need(!Object.keys(process.env).some(k => /^(RAILWAY_|PG[A-Z_]|PRISMA_|POSTGRES_URL$|DATABASE_URL$|DIRECT_URL$|NODE_OPTIONS$|NODE_EXTRA_CA_CERTS$|NODE_TLS_REJECT_UNAUTHORIZED$|NODE_DEBUG|DEBUG$|RUST_LOG$|RUST_BACKTRACE$|TS_NODE_|SSL_CERT_|DOTENV_)/i.test(k)) &&
      process.env.NODE_ENV !== 'production', 'unsafe-inherited-environment')
    result = await run(action, input)
  }
} catch (error) {
  // Never emit exceptions, child stdout/stderr, URLs, credentials or provider SQL text.
  const providerCode = [error?.code, error?.errorCode].find(v => typeof v === 'string' && /^(?:P\d{4}|E[A-Z_]{3,30})$/.test(v))
  const sanitizedHint = [
    ['certificate-validation', /certificate|ssl|tls/i],
    ['transport-unreachable', /cannot reach|can't reach|connection refused|timed out|timeout/i],
    ['permission-denied', /permission denied|not allowed|access denied/i],
    ['sql-error', /syntax error|raw query failed|statement error/i],
  ].find(([, expression]) => expression.test(String(error?.message ?? '')))?.[0]
  console.error(JSON.stringify({ ok: false, stage: step.name, code: error instanceof RunnerError ? error.message : 'operation-failed', providerCode, sanitizedHint }))
  process.exitCode = 1
} finally {
  if (client) await client.$disconnect().catch(() => { process.exitCode = 1 })
  if (priorCwd) process.chdir(priorCwd)
  if (work) try {
    need(dirname(realpathSync(work)) === realpathSync(tmpdir()), 'staging-path-invalid')
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch {
    console.error(JSON.stringify({ ok: false, stage: 'cleanup', code: 'staging-cleanup-failed' }))
    process.exitCode = 1
  }
}
if (result && !process.exitCode) console.log(JSON.stringify({ ok: true, ...result }))
