'use client'

import { useEffect, useRef, useState } from 'react'
import { useDishModalStore } from '@/modules/catalog/store/dishModal'
import { DishDetailSheet } from './dishDetailSheet'
import type { DishWithRelations } from '../types'

/** Zustand проецирует URL, а сеанс удерживает данные до конца выхода. */
export default function DishModal() {
	const categories = useDishModalStore(state => state.categories)
	const isOpen = useDishModalStore(state => state.isOpen)
	const cachedDish = useDishModalStore(state => state.dish)
	const selection = useDishModalStore(state => state.selection)
	const closeDish = useDishModalStore(state => state.closeDish)
	const [session, setSession] = useState<{ key: number; item: number; dish: DishWithRelations; category?: string } | null>(null)
	const sequence = useRef(0)
	const lastSelection = useRef<number | null>(null)
	const requested = isOpen ? cachedDish?.id ?? null : null
	const requestedRef = useRef(requested)
	requestedRef.current = requested
	const ready = categories !== null

	useEffect(() => {
		if (!ready || requested === null || !cachedDish) {
			lastSelection.current = null
			return
		}
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => {
				if (requestedRef.current !== requested) return
				const restart = lastSelection.current !== selection
				lastSelection.current = selection
				const category = categories.find(group => group.dishes.some(dish => dish.id === requested))
				const dish = category?.dishes.find(dish => dish.id === requested) ?? cachedDish
				const next = {
					key: ++sequence.current, item: requested, dish, category: dish?.categoryId ? category?.name : undefined,
				}
				setSession(previous => previous?.item === requested && !restart ? previous : next)
			})
		})
		return () => cancelAnimationFrame(frame)
	}, [ready, requested, categories, cachedDish, selection])

	if (!session) return null
	return <DishDetailSheet key={session.key} dish={session.dish} category={session.category}
		open={ready && requested !== null} onDismiss={closeDish}
		onExited={() => {
			if (requestedRef.current === null || !ready) setSession(previous => previous?.key === session.key ? null : previous)
		}} />
}
