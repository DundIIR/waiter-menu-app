import CatalogBridge from '@/modules/catalog/components/catalogBridge'
import { findDishes } from '@/modules/catalog/server/findDishes'

// Меню тянем из базы на каждый запрос: страница больше не зависит от searchParams,
// и без этого Next пререндерил бы её один раз на сборке и отдавал устаревшее меню.
export const dynamic = 'force-dynamic'

export default async function Home() {
	// Загружаем опубликованное меню для отображения по категориям.
	const categories = await findDishes()

	return <CatalogBridge categories={categories} />
}
