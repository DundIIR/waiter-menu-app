import { PrismaClient } from '@prisma/client'
import fixtures from './waiter-menu-fixtures.json'

// Only the documented local Docker database is allowed, even if NODE_ENV is unset.
function assertLocalDatabase() {
	if (process.env.NODE_ENV === 'production') throw new Error('Production mode is forbidden')
	let url: URL
	try { url = new URL(process.env.POSTGRES_URL ?? '') } catch { throw new Error('Invalid POSTGRES_URL') }
	if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== '127.0.0.1' || url.port !== '55432' || url.pathname !== '/waiter_local' || url.username !== 'waiter_local' || [...url.searchParams].some(([key, value]) => key !== 'schema' || value !== 'public')) {
		throw new Error('Menu seed is restricted to the documented local Waiter database')
	}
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
	assertLocalDatabase()
	const prisma = new PrismaClient()
	try {
		await prisma.$transaction(async tx => {
			// Serializes concurrent runs of this seed without changing existing records.
			await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(741927306)) AS seed_lock`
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
						price: 350 + categoryIndex * 30 + itemIndex * 20, weight: 200 + itemIndex * 50,
						isPublished: true, ingredients: { connect: ingredientIds }, allergens: { connect: allergenIds },
					} })
				}
			}
		}, { timeout: 120000 })
		console.log('Demonstration menu seed completed; existing dishes were skipped.')
	} finally { await prisma.$disconnect() }
}

main().catch(() => { console.error('Menu seed failed. Check the local database and configuration.'); process.exitCode = 1 })
