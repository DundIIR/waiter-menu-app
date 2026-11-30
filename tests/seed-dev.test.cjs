const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const vm = require('node:vm')
const ts = require('typescript')
const { createRequire } = require('node:module')

function load(file, mocks = {}, globals = {}) {
	const filename = path.resolve(file)
	const realRequire = createRequire(filename)
	const requireMock = name => name in mocks ? mocks[name] : realRequire(name)
	requireMock.resolve = realRequire.resolve
	const module = { exports: {} }
	if (globals.main) requireMock.main = module
	const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
	}).outputText
	vm.runInThisContext('(function(require,module,exports,__dirname,process,console) {' + code + '\n})')(
		requireMock, module, module.exports, path.dirname(filename), globals.process ?? process, globals.console ?? console,
	)
	return module.exports
}

const guards = load('prisma/seed-dev-target.ts')
const target = guards.railwayDevTarget
const devEnv = {
	RAILWAY_PROJECT_ID: target.projectId, RAILWAY_ENVIRONMENT_ID: target.environmentId,
	RAILWAY_ENVIRONMENT_NAME: 'dev', RAILWAY_SERVICE_ID: target.serviceId, RAILWAY_SERVICE_NAME: 'waiter-menu-app',
	POSTGRES_URL: `postgresql://${target.user}:test-secret@${target.host}:5432/${target.database}`,
	NODE_ENV: 'production',
}

test('Dev target requires all audited Railway identities, permits deployed production Node mode', () => {
	assert.equal(guards.assertRailwayDevTarget(devEnv, []).checkOnly, false)
	assert.equal(guards.assertRailwayDevTarget(devEnv, ['--check']).checkOnly, true)
	for (const key of ['RAILWAY_PROJECT_ID', 'RAILWAY_ENVIRONMENT_ID', 'RAILWAY_ENVIRONMENT_NAME', 'RAILWAY_SERVICE_ID', 'RAILWAY_SERVICE_NAME']) {
		assert.throws(() => guards.assertRailwayDevTarget({ ...devEnv, [key]: undefined }, []), /audited Railway/)
		assert.throws(() => guards.assertRailwayDevTarget({ ...devEnv, [key]: 'prod' }, []), /audited Railway/)
	}
	for (const args of [['--reset'], ['--check', '--reset'], ['--reset=false'], ['--railway-dev'], ['--unknown']]) {
		assert.throws(() => guards.assertRailwayDevTarget(devEnv, args), /cloud reset is forbidden/)
	}
})

test('Dev target rejects alternate hosts, databases, roles and routing URL options', () => {
	for (const [part, value] of [['hostname', '127.0.0.1'], ['hostname', 'proxy.rlwy.net'], ['port', '6543'], ['pathname', '/postgres'], ['username', 'postgres'], ['password', ''], ['hash', '#test'], ['search', '?schema=private'], ['search', '?host=production'], ['search', '?options=-csearch_path=private']]) {
		const url = new URL(devEnv.POSTGRES_URL)
		url[part] = value
		assert.throws(() => guards.assertRailwayDevTarget({ ...devEnv, POSTGRES_URL: url.toString() }, []), /endpoint/)
	}
	assert.throws(() => guards.assertRailwayDevTarget({ ...devEnv, POSTGRES_URL: 'invalid' }, []), /configuration/)
	assert.throws(() => guards.assertRailwayDevTarget({ ...devEnv, POSTGRES_URL: devEnv.POSTGRES_URL.replace('postgresql:', 'https:') }, []), /endpoint/)
	assert.doesNotThrow(() => guards.assertRailwayDevTarget({ ...devEnv, POSTGRES_URL: devEnv.POSTGRES_URL + '?schema=public' }, []))
})

test('actual connection rejects Production and any unrecognized cluster despite correct Dev labels', async () => {
	const identity = { db: target.database, usr: target.user, port: 5432, systemIdentifier: target.systemIdentifier }
	await guards.assertDevConnection({ $queryRaw: async () => [identity] })
	for (const change of [{ db: 'other' }, { usr: 'other' }, { port: 6543 }, { systemIdentifier: target.productionSystemIdentifier }, { systemIdentifier: 'unknown' }]) {
		await assert.rejects(guards.assertDevConnection({ $queryRaw: async () => [{ ...identity, ...change }] }), /audited Dev/)
	}
	await assert.rejects(guards.assertDevConnection({ $queryRaw: async () => [] }), /audited Dev/)
})

function migrations() {
	return fs.readdirSync('prisma/migrations', { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => ({
		migration_name: entry.name, checksum: crypto.createHash('sha256').update(fs.readFileSync(`prisma/migrations/${entry.name}/migration.sql`)).digest('hex'),
		finished: true, rolledBack: false,
	}))
}

test('migration gate rejects missing, additional, duplicate, unfinished and altered migrations', async () => {
	const expected = migrations()
	await guards.assertDevMigrations({ $queryRaw: async () => expected })
	for (const rows of [[], expected.slice(1), [...expected, expected[0]], [expected[0], expected[0]],
		...['checksum', 'finished', 'rolledBack'].map(key => expected.map((row, i) => i ? row : { ...row, [key]: key === 'checksum' ? 'changed' : key === 'rolledBack' }))]) {
		await assert.rejects(guards.assertDevMigrations({ $queryRaw: async () => rows }), /migration history/)
	}
})

test('schema gate uses read-only Prisma diff, hides CLI errors and rejects schema drift', () => {
	let call
	load('prisma/seed-dev-target.ts', { 'node:child_process': { execFileSync: (...args) => { call = args } } }).assertDevSchema(devEnv.POSTGRES_URL)
	assert.ok(call[1].includes('diff'))
	assert.ok(call[1].includes('--from-schema-datasource'))
	assert.ok(call[1].includes('--exit-code'))
	assert.ok(!call[1].includes(devEnv.POSTGRES_URL))
	assert.equal(call[2].env.POSTGRES_URL, devEnv.POSTGRES_URL)
	assert.equal(call[2].stdio, 'pipe')
	for (const status of [1, 2]) {
		const fail = load('prisma/seed-dev-target.ts', { 'node:child_process': { execFileSync: () => { throw Object.assign(new Error('test-secret'), { status }) } } })
		assert.throws(() => fail.assertDevSchema(devEnv.POSTGRES_URL), error => /schema drift/.test(error.message) && !error.message.includes('test-secret'))
	}
})

test('Dev entrypoint only writes after all gates, --check never starts menu transaction', async () => {
	for (const failure of [null, 'target', 'connection', 'transactionConnection', 'migrations', 'schema']) {
		for (const checkOnly of [false, true]) {
			let seeded = 0
			let connected = 0
			let identityChecks = 0
			const messages = []
			const mockProcess = { env: devEnv, argv: ['node', 'seed-dev.ts'], exitCode: 0 }
			const stage = name => () => { if (failure === name) throw new Error('test-secret') }
			const tx = { $executeRaw: async () => {} }
			class PrismaClient {
				constructor() { connected++ }
				async $transaction(fn) { return fn(tx) }
				async $disconnect() {}
			}
			load('prisma/seed-dev.ts', {
				'@prisma/client': { PrismaClient },
				'./seed-menu': { seedMenu: async (actualTx, reset) => { assert.equal(actualTx, tx); assert.equal(reset, false); seeded++ } },
				'./seed-dev-target': {
					assertRailwayDevTarget: () => { stage('target')(); return { checkOnly, connectionUrl: devEnv.POSTGRES_URL } },
					assertDevConnection: () => { stage('connection')(); if (++identityChecks === 2) stage('transactionConnection')() },
					assertDevMigrations: stage('migrations'), assertDevSchema: stage('schema'),
				},
			}, { process: mockProcess, console: { log: text => messages.push(text), warn: text => messages.push(text), error: text => messages.push(text) } })
			await new Promise(resolve => setImmediate(resolve))
			assert.equal(connected, failure === 'target' ? 0 : 1)
			assert.equal(seeded, !failure && !checkOnly ? 1 : 0)
			assert.equal(mockProcess.exitCode, failure && !(checkOnly && failure === 'transactionConnection') ? 1 : 0)
			assert.ok(messages.every(text => !text.includes('test-secret')))
		}
	}
})

test('local entrypoint still rejects cloud URLs, production, Docker overrides and cloud-mode arguments before connecting', async () => {
	const localEnv = { POSTGRES_URL: 'postgresql://waiter_local:test-secret@127.0.0.1:55432/waiter_local' }
	for (const [changes, args] of [[{ NODE_ENV: 'production' }, []], [{ DOCKER_HOST: '' }, []], [{ DOCKER_CONTEXT: '' }, []],
		[{ POSTGRES_URL: devEnv.POSTGRES_URL }, []], [{ POSTGRES_URL: devEnv.POSTGRES_URL }, ['--reset']],
		[{}, ['--railway-dev']], [{ POSTGRES_URL: localEnv.POSTGRES_URL + '?host=production' }, []]]) {
		let connections = 0
		let dockerCalls = 0
		const mockProcess = { env: { ...localEnv, ...changes }, argv: ['node', 'seed-menu.ts', ...args], exitCode: 0 }
		load('prisma/seed-menu.ts', {
			'@prisma/client': { PrismaClient: class { constructor() { connections++ } } },
			'node:child_process': { execFileSync: () => { dockerCalls++; throw new Error('Unexpected Docker invocation') } },
		}, { main: true, process: mockProcess, console: { error: () => {} } })
		await new Promise(resolve => setImmediate(resolve))
		assert.equal(mockProcess.exitCode, 1)
		assert.equal(connections, 0)
		assert.equal(dockerCalls, 0)
	}
})

test('shared menu seed skips existing dishes including hidden ones and is idempotent', async () => {
	const fixtures = require('../prisma/waiter-menu-fixtures.json')
	const existing = { id: 1, categoryId: 1, name: fixtures.categories[0].items[0].name, isPublished: false, price: 123, ingredients: ['existing'] }
	const original = structuredClone(existing)
	const dishes = [existing]
	const categories = fixtures.categories.map((category, i) => ({ id: i + 1, name: category.name }))
	const tx = {
		$queryRaw: async () => [],
		category: { findFirst: async ({ where }) => categories.find(row => row.name.toLowerCase() === where.name.equals.toLowerCase()) },
		dish: {
			findFirst: async ({ where }) => dishes.find(row => row.categoryId === where.categoryId && row.name.toLowerCase() === where.name.equals.toLowerCase()),
			create: async ({ data }) => { dishes.push({ ...data, id: dishes.length + 1 }); return dishes.at(-1) },
			deleteMany: () => { throw new Error('Cloud must not reset') },
		},
		ingredient: { findFirst: async () => ({ id: 1 }) }, allergen: { findFirst: async () => ({ id: 1 }) },
	}
	const { seedMenu } = load('prisma/seed-menu.ts')
	await seedMenu(tx, false)
	assert.equal(dishes.length, fixtures.categories.reduce((total, category) => total + category.items.length, 0))
	assert.deepEqual(existing, original)
	const snapshot = structuredClone(dishes)
	await seedMenu(tx, false)
	assert.deepEqual(dishes, snapshot)
})
