import type { DishWithRelations } from '@/modules/catalog/types'
import { create } from 'zustand'
import { closeDishLocation, openDishLocation } from '../dishNavigation'
import type { CategoryWithDishes } from '../types'

export interface DishModalState {
	dish: DishWithRelations | null
	isOpen: boolean
	/** Каталог зарегистрирован только после отображения результата загрузки. */
	categories: CategoryWithDishes[] | null
	setCatalog: (categories: CategoryWithDishes[] | null) => void

	/* Открыть модалку с конкретным блюдом */
	openDish: (dish: DishWithRelations) => void

	/* Закрыть модалку (блюдо остаётся в стейте до следующего открытия) */
	closeDish: () => void
}

export const useDishModalStore = create<DishModalState>(set => ({
	dish: null,
	isOpen: false,
	categories: null,
	setCatalog: categories => set({ categories }),

	openDish: dish => {
		set({ dish, isOpen: true })
		openDishLocation(dish.id)
	},
	closeDish: () => {
		set({ isOpen: false })
		closeDishLocation()
	},
}))
