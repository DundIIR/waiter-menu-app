import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, rmSync, mkdirSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { checkedFiles, established, expectedTarget, guardedDeploy, strictDirect, validateIdentity, validateLedger } from './waiter-dev-migrate.mjs'

const dsn = 'postgresql://test:test@db.prisma.io:5432/postgres?sslmode=require&sslaccept=strict'
const env = { WAITER_DEV_DATABASE_ID: 'db_j6gqc0ivigqfkqzku75tw4ix', WAITER_DEV_PROJECT_ID: 'proj_s8lz2pyv0csxggxmn32yvz9q',
  WAITER_DEV_MARKER_UUID: '11111111-1111-4111-8111-111111111111', WAITER_DEV_DIRECT_SHA256: 'a'.repeat(64) }
const rows = Object.entries(established).map(([name, checksum]) => ({ name, checksum, complete: true, reverted: false }))

test('only strict direct Prisma Postgres URL on stdin', () => {
  assert.equal(strictDirect(dsn + '\n'), dsn)
  for (const bad of [dsn.replace('db.prisma', 'pooled.db.prisma'), dsn.replace('db.prisma.io', 'localhost'),
    dsn.replace('5432', '5433'), dsn.replace('/postgres?', '/other?'), dsn.replace('postgresql:', 'https:'),
    dsn.replace('sslaccept=strict', 'sslaccept=accept_invalid_certs'), dsn.replace('sslmode=require&', ''),
    dsn + '&sslmode=require', dsn + '&schema=other', dsn + '#fragment', dsn + '\nmore', '']) {
    assert.throws(() => strictDirect(bad))
  }
})

test('fixed database/project, independently supplied marker and credential fingerprint', () => {
  const expected = expectedTarget(env)
  for (const key of Object.keys(env)) assert.throws(() => expectedTarget({ ...env, [key]: 'other' }))
  const row = { singleton: true, db_ok: true, role_matches: true, marker: expected.marker, project_id: expected.projectId,
    database_id: expected.databaseId, direct_url_sha256: expected.directHash }
  assert.doesNotThrow(() => validateIdentity([row], expected, expected.directHash))
  for (const key of Object.keys(row)) assert.throws(() => validateIdentity([{ ...row, [key]: false }], expected, expected.directHash))
  assert.throws(() => validateIdentity([row, row], expected, expected.directHash))
  assert.throws(() => validateIdentity([], expected, expected.directHash))
})

test('exact previously applied ledger; empty, incomplete, duplicate, failed or unexpected rows rejected', () => {
  assert.deepEqual(validateLedger([...rows].reverse()), [])
  for (const bad of [[], [rows[0]], [rows[0], rows[0]], [...rows, rows[1]],
    ...[{ checksum: 'a'.repeat(64) }, { name: 'other' }, { complete: false }, { reverted: true }].map(patch => [{ ...rows[0], ...patch }, rows[1]])]) {
    assert.throws(() => validateLedger(bad))
  }
})

test('only audited migration files and schema enter CLI staging', () => {
  const source = fileURLToPath(new URL('../../prisma/', import.meta.url))
  const work = mkdtempSync(join(tmpdir(), 'waiter-guard-unit-'))
  try {
    assert.equal(checkedFiles(source).size, 4)
    cpSync(join(source, 'migrations'), join(work, 'migrations'), { recursive: true })
    cpSync(join(source, 'schema.prisma'), join(work, 'schema.prisma'))
    const extra = join(work, 'migrations', '20990101000000_unapproved')
    mkdirSync(extra); assert.throws(() => checkedFiles(work), /unapproved-migration-list/)
    rmSync(extra, { recursive: true })
    appendFileSync(join(work, 'migrations', rows[0].name, 'migration.sql'), '-- new\n')
    assert.throws(() => checkedFiles(work), /unapproved-schema-or-sql/)
  } finally { rmSync(work, { recursive: true, force: true }) }
})

test('no pending: verify drift but never call deploy; all failure paths stop release', async () => {
  const events = []
  const step = (name, value) => () => { events.push(name); return value }
  assert.equal(await guardedDeploy(step('check', []), step('diff'), step('deploy')), 'checked-no-op')
  assert.deepEqual(events, ['check', 'diff'])
  await assert.rejects(guardedDeploy(() => { throw Error('history') }, () => assert.fail('diff invoked'), () => assert.fail('deploy invoked')), /history/)
  await assert.rejects(guardedDeploy(() => [], () => { throw Error('drift') }, () => assert.fail('deploy invoked')), /drift/)
  await assert.rejects(guardedDeploy(() => [{ name: rows[0].name, checksum: rows[0].checksum }], () => {}, () => assert.fail('deploy invoked')), /unapproved-pending/)
})
