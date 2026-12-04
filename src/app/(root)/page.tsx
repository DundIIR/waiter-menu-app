import CatalogBridge from '@/modules/catalog/components/catalogBridge'
import { findDishes } from '@/modules/catalog/server/findDishes'
import { CatalogLoadError } from '@/modules/catalog/components/catalogLoadError'
import { Suspense } from 'react'
import { CatalogLoading } from '@/modules/catalog/components/catalogLoading'

// Меню тянем из базы на каждый запрос: страница больше не зависит от searchParams,
// и без этого Next пререндерил бы её один раз на сборке и отдавал устаревшее меню.
export const dynamic = 'force-dynamic'

async function CatalogContent() {
	// Загружаем опубликованное меню для отображения по категориям.
	const categories = await findDishes().catch(() => {
		// Ожидаемая ошибка источника данных не должна обрушать страницу или попадать в интерфейс.
		console.warn('[catalog] Menu could not be loaded; check database availability.')
		return null
	})
	if (categories === null) return <CatalogLoadError />

	return <CatalogBridge categories={categories} />
}

export default function Home() {
	return <Suspense fallback={<CatalogLoading />}><CatalogContent /></Suspense>
}
