import type { DishWithRelations } from '@/modules/catalog/types'
import { create } from 'zustand'
import type { CategoryWithDishes } from '../types'
import { closeDishLocation, getDishLocationId, openDishLocation } from '../dishNavigation'

export interface DishModalState {
	dish: DishWithRelations | null
	isOpen: boolean
	/** Номер выбора из URL; новое открытие сбрасывает локальный сеанс панели. */
	selection: number
	/** Каталог зарегистрирован только после отображения результата загрузки. */
	categories: CategoryWithDishes[] | null
	setCatalog: (categories: CategoryWithDishes[] | null) => void

	/* Запросить открытие через URL; store обновляет только контроллер каталога. */
	openDish: (dish: DishWithRelations) => void

	/* Запросить закрытие через историю браузера. */
	closeDish: () => void
}

export const useDishModalStore = create<DishModalState>((set, get) => ({
	dish: null,
	isOpen: false,
	selection: 0,
	categories: null,
	setCatalog: categories => set({ categories }),

	openDish: dish => {
		if (get().categories?.some(category => category.dishes.some(item => item.id === dish.id))) {
			openDishLocation(dish.id)
		}
	},
	closeDish: closeDishLocation,
}))

/** Однонаправленная проекция фактического URL в Zustand, без записи в историю. */
export function syncDishLocation() {
	const state = useDishModalStore.getState()
	const id = getDishLocationId()
	const dish = state.categories?.flatMap(category => category.dishes).find(item => item.id === id) ?? null
	const isOpen = dish !== null
	if (state.isOpen === isOpen && (!isOpen || state.dish === dish)) return
	useDishModalStore.setState({ dish, isOpen, selection: state.selection + 1 })
}
