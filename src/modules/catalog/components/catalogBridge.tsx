'use client'
import { useEffect } from 'react'
import type { CatalogCategorySummary, InitialDishDetails } from '../types'
import { toCatalogView } from '../catalogAdapter'
import { syncDishLocation, useDishModalStore } from '../store/dishModal'
import { clearDishLocation, getDishLocationId, prepareDishHistory, subscribeDishLocation } from '../dishNavigation'
import { CatalogScreen } from './catalogScreen'

export default function CatalogBridge({ categories, initialDetails }: {
	categories: CatalogCategorySummary[]
	initialDetails?: InitialDishDetails | null
}) {
	const openDish = useDishModalStore(state => state.openDish)
	const setCatalog = useDishModalStore(state => state.setCatalog)
	useEffect(() => {
		setCatalog(categories)
		let initial = initialDetails
		const sync = () => {
			const id = getDishLocationId()
			if (id === null || !categories.some(category => category.dishes.some(dish => dish.id === id))) {
				clearDishLocation()
			}
			syncDishLocation(initial)
			initial = null
		}
		const unsubscribe = subscribeDishLocation(sync)
		// Ждём кадр каталога и установки History-адаптера Next в родительском effect.
		const frame = requestAnimationFrame(() => {
			sync()
			prepareDishHistory()
		})
		return () => {
			cancelAnimationFrame(frame)
			unsubscribe()
			setCatalog(null)
			syncDishLocation()
		}
	}, [categories, initialDetails, setCatalog])
	return <CatalogScreen categories={toCatalogView(categories)} onSelect={id => {
		const dish = categories.flatMap(category => category.dishes).find(item => item.id === id)
		if (dish) openDish(dish)
	}} />
}
