import { Prisma } from '@prisma/client'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Read-only audit on 2026-12-01: environment-specific volume instances and
// pg_control_system() in both database containers, also verified from the Dev app.
// These are identities, not credentials. A recreated/restored cluster requires a new audit.
export const railwayDevTarget = Object.freeze({
	projectId: 'd8dc8ed5-66fd-475c-a529-b78d09942d4a',
	environmentId: 'cd68fabb-9f2d-45c9-b931-6a2ac6d218b5',
	serviceId: 'b8199863-0bb5-4e6b-9908-0b9ad171aea3',
	systemIdentifier: '7705070423283920954',
	productionSystemIdentifier: '7705055750513385530',
	host: 'waiter-postgres.railway.internal',
	database: 'waiter',
	user: 'waiter',
})

export function assertRailwayDevTarget(env: NodeJS.ProcessEnv, args: string[]) {
	if (args.some(argument => argument !== '--check')) throw new Error('Only --check is supported; cloud reset is forbidden')
	if (env.RAILWAY_PROJECT_ID !== railwayDevTarget.projectId ||
		env.RAILWAY_ENVIRONMENT_ID !== railwayDevTarget.environmentId || env.RAILWAY_ENVIRONMENT_NAME !== 'dev' ||
		env.RAILWAY_SERVICE_ID !== railwayDevTarget.serviceId || env.RAILWAY_SERVICE_NAME !== 'waiter-menu-app') {
		throw new Error('seed:dev requires the audited Railway Dev application service')
	}
	let url: URL
	try { url = new URL(env.POSTGRES_URL ?? '') } catch { throw new Error('Invalid Dev connection configuration') }
	if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== railwayDevTarget.host ||
		url.port !== '5432' || url.pathname !== `/${railwayDevTarget.database}` || url.username !== railwayDevTarget.user ||
		!url.password || url.hash || [...url.searchParams].some(([key, value]) => key !== 'schema' || value !== 'public')) {
		throw new Error('seed:dev requires the audited private Dev database endpoint')
	}
	return { checkOnly: args.includes('--check'), connectionUrl: env.POSTGRES_URL! }
}

export async function assertDevConnection(db: Prisma.TransactionClient) {
	const [identity] = await db.$queryRaw<Array<{ db: string; usr: string; port: number; systemIdentifier: string }>>`
		SELECT current_database() AS db, current_user AS usr, inet_server_port() AS port,
			(pg_catalog.pg_control_system()).system_identifier::text AS "systemIdentifier"
	`
	if (!identity || identity.db !== railwayDevTarget.database || identity.usr !== railwayDevTarget.user ||
		identity.port !== 5432 || identity.systemIdentifier === railwayDevTarget.productionSystemIdentifier ||
		identity.systemIdentifier !== railwayDevTarget.systemIdentifier) {
		throw new Error('Active connection does not match the audited Dev PostgreSQL cluster')
	}
}

export async function assertDevMigrations(db: Prisma.TransactionClient) {
	const directory = resolve(__dirname, 'migrations')
	const expected = readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isDirectory())
		.map(entry => ({ name: entry.name, checksum: createHash('sha256').update(readFileSync(join(directory, entry.name, 'migration.sql'))).digest('hex') }))
	const applied = await db.$queryRaw<Array<{ migration_name: string; checksum: string; finished: boolean; rolledBack: boolean }>>`
		SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
			rolled_back_at IS NOT NULL AS "rolledBack" FROM public._prisma_migrations
	`
	if (!expected.length || applied.length !== expected.length || expected.some(migration => {
		const matches = applied.filter(row => row.migration_name === migration.name)
		return matches.length !== 1 || !matches[0].finished || matches[0].rolledBack || matches[0].checksum !== migration.checksum
	})) throw new Error('Dev migration history does not exactly match repository migrations')
}

export function assertDevSchema(connectionUrl: string) {
	const schema = resolve(__dirname, 'schema.prisma')
	// Prisma 6 diff is read-only. No shadow database, generated SQL execution or migration.
	// Suppress raw CLI output because connection details may appear in errors.
	try {
		execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'diff',
			'--from-schema-datasource', schema, '--to-schema-datamodel', schema, '--exit-code'], {
			env: { ...process.env, POSTGRES_URL: connectionUrl }, stdio: 'pipe', timeout: 60000,
		})
	} catch { throw new Error('Dev schema drift check failed; no data was written') }
}
