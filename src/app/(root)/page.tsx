import CatalogBridge from '@/modules/catalog/components/catalogBridge'
import { findDishes } from '@/modules/catalog/server/findDishes'
import { CatalogLoadError } from '@/modules/catalog/components/catalogLoadError'
import { Suspense } from 'react'
import { CatalogLoading } from '@/modules/catalog/components/catalogLoading'
import { GikaWarmup } from '@/modules/catalog/components/gikaIllustration'
import { parseDishId } from '@/modules/catalog/dishId'
import { findDishDetails } from '@/modules/catalog/server/findDishDetails'
import type { CatalogCategorySummary, InitialDishDetails } from '@/modules/catalog/types'

export const dynamic = 'force-dynamic'

async function CatalogContent({ catalog, initial }: {
	catalog: Promise<CatalogCategorySummary[] | null>
	initial: Promise<InitialDishDetails | null>
}) {
	const categories = await catalog
	if (categories === null) return <CatalogLoadError />

	// Ждём только ID и запуска запроса. Результат подробностей передаётся потоком.
	return <CatalogBridge categories={categories} initialDetails={await initial} />
}

export default function Home({ searchParams }: { searchParams: Promise<{ item?: string | string[] }> }) {
	const catalog = findDishes().catch(() => {
		// Ожидаемая ошибка источника данных не должна обрушать страницу или попадать в интерфейс.
		console.warn('[catalog] Menu could not be loaded; check database availability.')
		return null
	})
	const initial = searchParams.then(({ item }) => {
		const id = parseDishId(item)
		return id === null ? null : { id, result: findDishDetails(id) }
	})
	return <>
		<GikaWarmup />
		<Suspense fallback={<CatalogLoading />}><CatalogContent catalog={catalog} initial={initial} /></Suspense>
	</>
}
