'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useDishModalStore } from '@/modules/catalog/store/dishModal'
import { getDishLocation, prepareDishHistory, subscribeDishLocation } from '../dishNavigation'
import { DishDetailSheet } from './dishDetailSheet'
import type { DishWithRelations } from '../types'

/** URL выбирает блюдо; локальный сеанс удерживает данные до завершения выхода. */
export default function DishModal() {
	const location = useSyncExternalStore(subscribeDishLocation, getDishLocation, () => '')
	const categories = useDishModalStore(state => state.categories)
	const cachedDish = useDishModalStore(state => state.dish)
	const closeDish = useDishModalStore(state => state.closeDish)
	const [session, setSession] = useState<{ key: number; item: string; dish: DishWithRelations | null; category?: string } | null>(null)
	const sequence = useRef(0)
	const lastSelection = useRef<string | null>(null)
	const url = location ? new URL(location, 'http://waiter.local') : null
	const requested = url?.pathname === '/' ? url.searchParams.get('item') : null
	const requestedRef = useRef(requested)
	requestedRef.current = requested
	const ready = categories !== null

	useEffect(() => {
		if (ready) prepareDishHistory()
	}, [ready])

	useEffect(() => {
		const restart = lastSelection.current !== requested
		lastSelection.current = requested
		if (!ready || requested === null) return
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => {
				const id = /^[1-9]\d*$/.test(requested) && Number.isSafeInteger(Number(requested)) ? Number(requested) : null
				const category = categories.find(group => group.dishes.some(dish => dish.id === id))
				const dish = category?.dishes.find(dish => dish.id === id) || (cachedDish?.id === id ? cachedDish : null)
				const next = {
					key: ++sequence.current, item: requested, dish, category: dish?.categoryId ? category?.name : undefined,
				}
				setSession(previous => previous?.item === requested && !restart ? previous : next)
			})
		})
		return () => cancelAnimationFrame(frame)
	}, [ready, requested, categories, cachedDish])

	if (!session) return null
	return <DishDetailSheet key={session.key} dish={session.dish} category={session.category}
		open={ready && requested !== null} onDismiss={closeDish}
		onExited={() => {
			if (requestedRef.current === null || !ready) setSession(previous => previous?.key === session.key ? null : previous)
		}} />
}
