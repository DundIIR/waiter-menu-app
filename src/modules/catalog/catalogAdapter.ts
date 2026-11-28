import type { CategoryWithDishes } from './types'
import type { CatalogCategory } from './catalogView'

export function toCatalogView(categories: CategoryWithDishes[]): CatalogCategory[] {
	return categories.map(category => ({
		id: category.id, name: category.name,
		dishes: category.dishes.map(dish => ({
			id: dish.id, name: dish.name, imageUrl: dish.imageUrl,
			price: dish.price, portion: dish.weight ? `${dish.weight} г` : null,
		})),
	})).filter(category => category.dishes.length > 0)
}
