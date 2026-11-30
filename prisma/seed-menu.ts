import { Prisma, PrismaClient } from '@prisma/client'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import fixtures from './waiter-menu-fixtures.json'

// Verify both the requested URL and the Docker Compose service that owns it.
function assertLocalDockerTarget() {
	if (process.env.NODE_ENV === 'production') throw new Error('Production mode is forbidden')
	if (process.env.DOCKER_HOST !== undefined || process.env.DOCKER_CONTEXT !== undefined) throw new Error('Docker endpoint overrides are forbidden for menu seed')
	let url: URL
	try { url = new URL(process.env.POSTGRES_URL ?? '') } catch { throw new Error('Invalid POSTGRES_URL') }
	if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || url.port !== '55432' || url.pathname !== '/waiter_local' || url.username !== 'waiter_local' || [...url.searchParams].some(([key, value]) => key !== 'schema' || value !== 'public')) {
		throw new Error('Menu seed is restricted to the documented local Waiter database')
	}
	const dockerContext = 'default'
	const dockerArgs = (args: string[]) => execFileSync('docker', ['--context', dockerContext, ...args], { encoding: 'utf8' })
	const dockerEndpoint = dockerArgs(['context', 'inspect', dockerContext, '--format', '{{.Endpoints.docker.Host}}']).trim()
	const localDockerEndpoint = /^(npipe:\/\/|unix:\/\/|tcp:\/\/(localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::|\/))/i.test(dockerEndpoint)
	if (!localDockerEndpoint) throw new Error('Menu seed requires a local Docker context')

	const containerId = dockerArgs(['compose', '-p', 'waiter-local', '-f', resolve('compose.yaml'), 'ps', '-q', 'postgres']).trim()
	if (!containerId) throw new Error('Waiter local PostgreSQL container is not running')
	const [container] = JSON.parse(dockerArgs(['inspect', containerId])) as Array<{
		State: { Running: boolean }
		Config: { Env: string[]; Labels: Record<string, string> }
		NetworkSettings: {
			Ports: Record<string, Array<{ HostIp: string; HostPort: string }> | null>
			Networks: Record<string, { IPAddress: string }>
		}
	}>
	const labels = container.Config.Labels
	const env = new Map(container.Config.Env.map(entry => {
		const separator = entry.indexOf('=')
		return [entry.slice(0, separator), entry.slice(separator + 1)] as const
	}))
	const binding = container.NetworkSettings.Ports['5432/tcp']?.[0]
	const containerAddresses = Object.values(container.NetworkSettings.Networks).map(network => network.IPAddress).filter(Boolean)
	const composeFile = resolve('compose.yaml').replaceAll('\\', '/').toLowerCase()
	const configuredFiles = (labels['com.docker.compose.project.config_files'] ?? '').replaceAll('\\', '/').toLowerCase().split(',')
	if (!container.State.Running || labels['com.docker.compose.project'] !== 'waiter-local' || labels['com.docker.compose.service'] !== 'postgres' || !configuredFiles.includes(composeFile) || env.get('POSTGRES_DB') !== 'waiter_local' || env.get('POSTGRES_USER') !== 'waiter_local' || binding?.HostIp !== '127.0.0.1' || binding.HostPort !== '55432') {
		throw new Error('The database endpoint is not the confirmed Waiter Docker Compose PostgreSQL')
	}
	const containerSystemIdentifier = dockerArgs(['exec', containerId, 'psql', '-U', 'waiter_local', '-d', 'waiter_local', '-Atqc', 'SELECT system_identifier FROM pg_control_system()']).trim()
	if (!containerSystemIdentifier) throw new Error('Could not verify local PostgreSQL cluster identity')
	return { containerAddresses, containerSystemIdentifier }
}

// Long, unpunctuated source compositions require explicit interpretation.
const compositions: Record<string, string[]> = {
	'Хачапури с белыми грибами': ['хачапури лодочка', 'шампиньоны', 'белые грибы', 'лук', 'сливки'],
	'Хачапури с окороком и копченым сулугуни': ['хачапури лодочка', 'копченый окорок', 'сулугуни копченый'],
	'Цыпленок чкмерули': ['куриное бедро', 'шпинат', 'хмели-сунели', 'сливки', 'масло растительное', 'соль', 'чеснок', 'тархун', 'кинза', 'гранат'],
	'Шницель из свинины на косточке': ['свиная корейка', 'соль', 'перец черный', 'мука', 'яйцо', 'сухари панко', 'картофель', 'соус тартар', 'майонез', 'маринованные огурцы', 'сванская соль'],
	'Ребра свиные по грузински': ['свиные ребра', 'аджика', 'ткемали', 'соль', 'перец черный', 'масло растительное', 'капуста гурийская', 'капуста', 'свекла', 'перец чили', 'чеснок', 'сельдерей', 'сахар', 'фундук', 'кинза'],
	'Ассорти шашлыков по-кахетински 2.0': ['свиные щеки', 'стриплойн', 'ребра ягненка', 'шпинат', 'сливки', 'мацони', 'чеснок', 'паприка', 'лук', 'масло топленое'],
	'Традиционное ассорти шашлыков': ['свинина', 'курица', 'говядина', 'лук', 'редис', 'томатный соус', 'паприка', 'кинза'],
	'Шашлык из свининой шеи': ['свиная шея', 'томаты', 'масло растительное', 'чеснок сушеный', 'соль', 'перец черный', 'паприка', 'кинза', 'лук', 'редис', 'томатный соус'],
	'Жареный картофель': ['картофель', 'масло растительное', 'сванская соль', 'зелень'],
	'Баклажан фри подача': ['баклажан', 'соль', 'крахмал', 'соус уцхо', 'майонез'],
	'Картофель фри': ['картофель', 'соль', 'кетчуп'],
	'Аджика острая': ['аджика сладкая', 'аджика абхазская'],
}

const aliases: Record<string, string> = {
	'лук репчатый': 'лук', 'чеснок свеж': 'чеснок', 'чеснок чищеный': 'чеснок',
	'соль сванская': 'сванская соль', 'перец черный молотый': 'перец черный',
	'копч.окорок': 'копченый окорок', 'сыр сулугуни': 'сулугуни',
	'сыр имеретинский': 'имеретинский сыр', 'имеретинский': 'имеретинский сыр',
	'сулугуни копченный': 'сулугуни копченый', 'орех грецкий': 'грецкий орех',
	'томатная паста': 'томатная паста', 'говядина': 'говядина',
}

function ingredientsFor(name: string, composition: string | undefined): string[] {
	const parts = compositions[name] ?? (composition ? composition.split(/[,()]+/) : [])
	return [...new Set(parts.map(part => part.trim().toLocaleLowerCase('ru-RU')).filter(Boolean).map(part => aliases[part] ?? part))]
}

const demoAllergens: Record<string, string[]> = {
	'Ассорти домашних сыров': ['Молоко (демонстрация)', 'Орехи (демонстрация)'],
	'Золотая хинкали': ['Молоко (демонстрация)', 'Орехи (демонстрация)'],
	'Шницель из свинины на косточке': ['Яйцо (демонстрация)', 'Глютен (демонстрация)'],
}

async function main() {
	if (process.argv.slice(2).some(argument => argument !== '--reset')) throw new Error('Unsupported local seed argument')
	const reset = process.argv.includes('--reset')
	const { containerAddresses, containerSystemIdentifier } = assertLocalDockerTarget()
	const prisma = new PrismaClient()
	try {
		await prisma.$connect()
		const [identity] = await prisma.$queryRaw<Array<{ db: string; usr: string; port: number; address: string; systemIdentifier: string; version: string }>>`
			SELECT current_database() AS db, current_user AS usr, inet_server_port() AS port,
				inet_server_addr()::text AS address, (pg_control_system()).system_identifier::text AS "systemIdentifier",
				version() AS version
		`
		const connectedAddress = identity.address?.split('/')[0]
		if (identity.db !== 'waiter_local' || identity.usr !== 'waiter_local' || identity.port !== 5432 || !identity.version.startsWith('PostgreSQL ') || !connectedAddress || !containerAddresses.includes(connectedAddress) || identity.systemIdentifier !== containerSystemIdentifier) {
			throw new Error('The active database connection does not match Waiter local PostgreSQL')
		}
		await prisma.$transaction(tx => seedMenu(tx, reset), { timeout: 120000 })
		console.log(reset ? 'Demonstration menu reset completed.' : 'Demonstration menu seed completed; existing dishes were skipped.')
	} finally { await prisma.$disconnect() }
}

// Both entry points use this transaction; only the local entry point can request reset.
export async function seedMenu(tx: Prisma.TransactionClient, reset: boolean) {
	// Serialize both seed modes and keep reset plus repopulation atomic.
	await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(741927306)) AS seed_lock`
	if (reset) await tx.dish.deleteMany({})
	for (const [categoryIndex, sourceCategory] of fixtures.categories.entries()) {
		let category = await tx.category.findFirst({ where: { name: { equals: sourceCategory.name, mode: 'insensitive' } }, orderBy: { id: 'asc' } })
		category ??= await tx.category.create({ data: { name: sourceCategory.name } })
		for (const [itemIndex, item] of sourceCategory.items.entries()) {
			// Existing dishes are never changed, including publication and relations.
			if (await tx.dish.findFirst({ where: { categoryId: category.id, name: { equals: item.name, mode: 'insensitive' } } })) continue
			const ingredientIds: { id: number }[] = []
			for (const name of ingredientsFor(item.name, 'compositionText' in item ? item.compositionText : undefined)) {
				let ingredient = await tx.ingredient.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, orderBy: { id: 'asc' } })
				ingredient ??= await tx.ingredient.create({ data: { name, price: 0, imageUrl: '' } })
				ingredientIds.push({ id: ingredient.id })
			}
			const allergenIds: { id: number }[] = []
			for (const name of demoAllergens[item.name] ?? []) {
				let allergen = await tx.allergen.findFirst({ where: { name }, orderBy: { id: 'asc' } })
				allergen ??= await tx.allergen.create({ data: { name } })
				allergenIds.push({ id: allergen.id })
			}
			const sourceDescription = 'description' in item ? item.description : undefined
			const description = sourceDescription ?? (categoryIndex % 2 === 0 && itemIndex === 0 ? 'Демонстрационный пример: насыщенный вкус, нежная текстура. Приготовлено и подано порционно; основные продукты указаны в составе.' : null)
			await tx.dish.create({ data: {
				name: item.name, categoryId: category.id, description, imageUrl: '',
				price: 35000 + categoryIndex * 3000 + itemIndex * 2000, weight: 200 + itemIndex * 50,
				isPublished: true, ingredients: { connect: ingredientIds }, allergens: { connect: allergenIds },
			} })
		}
	}
}

if (require.main === module) {
	main().catch(() => { console.error('Menu seed failed. Check the local database and configuration.'); process.exitCode = 1 })
}
