'use client'
import type { CategoryWithDishes } from '../types'
import { toCatalogView } from '../catalogAdapter'
import { useDishModalStore } from '../store/dishModal'
import { CatalogScreen } from './catalogScreen'

export default function CatalogBridge({ categories }: { categories: CategoryWithDishes[] }) {
	const openDish = useDishModalStore(state => state.openDish)
	return <CatalogScreen categories={toCatalogView(categories)} onSelect={id => {
		const dish = categories.flatMap(category => category.dishes).find(item => item.id === id)
		if (dish) openDish(dish)
	}} />
}
