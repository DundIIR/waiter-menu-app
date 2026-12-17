import type { CatalogCategorySummary } from './types'
import type { CatalogCategory } from './catalogView'
import { formatDishPortion } from './dishFormatting'

export function toCatalogView(categories: CatalogCategorySummary[]): CatalogCategory[] {
	return categories.map(category => ({
		id: category.id, name: category.name,
		dishes: category.dishes.map(dish => ({
			id: dish.id, name: dish.name, imageUrl: dish.imageUrl,
			price: dish.price, portion: formatDishPortion(dish.weight),
		})),
	})).filter(category => category.dishes.length > 0)
}
