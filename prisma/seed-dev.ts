import { PrismaClient } from '@prisma/client'
import { seedMenu } from './seed-menu'
import { assertDevConnection, assertDevMigrations, assertDevSchema, assertRailwayDevTarget } from './seed-dev-target'

async function main() {
	// Deliberately no dotenv loader: use the deployed service's actual environment.
	const { checkOnly, connectionUrl } = assertRailwayDevTarget(process.env, process.argv.slice(2))
	const prisma = new PrismaClient({ datasources: { db: { url: connectionUrl } } })
	try {
		await prisma.$transaction(async tx => {
			await tx.$executeRaw`SET TRANSACTION READ ONLY`
			await assertDevConnection(tx)
			await assertDevMigrations(tx)
		})
		assertDevSchema(connectionUrl)
		if (checkOnly) {
			console.log('Railway Dev identity, migration checksums and schema verified; no data was written.')
			return
		}
		console.warn('DEMONSTRATION DATA: prices, weights, compositions and allergens are not verified restaurant information.')
		await prisma.$transaction(async tx => {
			// Check the actual transaction connection again before the first write.
			await assertDevConnection(tx)
			await assertDevMigrations(tx)
			await seedMenu(tx, false)
		}, { timeout: 120000 })
		console.log('Demonstration Dev menu seed completed; existing dishes were skipped.')
	} finally { await prisma.$disconnect() }
}

main().catch(() => {
	// Do not expose Prisma errors, credentials or URLs in service logs.
	console.error('Dev seed failed. Check the audited service, database identity, migrations and schema. Cloud reset is forbidden.')
	process.exitCode = 1
})
