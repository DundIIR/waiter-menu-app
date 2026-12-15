'use client'

import { useEffect, useRef, useState } from 'react'
import { useDishModalStore } from '@/modules/catalog/store/dishModal'
import { DishDetailSheet } from './dishDetailSheet'
import type { CatalogDishSummary, DishDetailsResult } from '../types'
import { requestDishDetails } from '../dishDetailsRequest'

type DishSession = {
	key: number
	dish: CatalogDishSummary
	category?: string
	initialDetails: Promise<DishDetailsResult> | null
	request: DishDetailsResult | { status: 'loading' }
}

/** Zustand проецирует URL, а сеанс удерживает данные до конца выхода. */
export default function DishModal() {
	const categories = useDishModalStore(state => state.categories)
	const isOpen = useDishModalStore(state => state.isOpen)
	const cachedDish = useDishModalStore(state => state.dish)
	const selection = useDishModalStore(state => state.selection)
	const closeDish = useDishModalStore(state => state.closeDish)
	const initialDetails = useDishModalStore(state => state.initialDetails)
	const [session, setSession] = useState<DishSession | null>(null)
	const requested = isOpen ? cachedDish?.id ?? null : null
	const requestedRef = useRef(requested)
	requestedRef.current = requested
	const ready = categories !== null

	useEffect(() => {
		if (!ready || requested === null || !cachedDish) return
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => {
				if (useDishModalStore.getState().selection !== selection) return
				const category = categories.find(group => group.id === cachedDish.categoryId)?.name
				setSession(previous => previous?.key === selection ? previous : {
					key: selection, dish: cachedDish, category, initialDetails, request: { status: 'loading' },
				})
			})
		})
		return () => cancelAnimationFrame(frame)
	}, [ready, requested, categories, cachedDish, selection, initialDetails])

	const sessionKey = session?.key
	const sessionId = session?.dish.id
	const serverResult = session?.initialDetails
	useEffect(() => {
		if (sessionKey !== selection || sessionId === undefined || requested !== sessionId) return
		const controller = new AbortController()
		const apply = (request: DishDetailsResult) => {
			if (controller.signal.aborted || useDishModalStore.getState().selection !== sessionKey) return
			setSession(previous => previous?.key === sessionKey ? { ...previous, request } : previous)
		}
		const result = serverResult ?? requestDishDetails(sessionId, controller.signal)
		void result.then(apply, () => apply({ status: 'error' }))
		return () => controller.abort()
	}, [sessionKey, sessionId, serverResult, selection, requested])

	if (!session) return null
	return <DishDetailSheet key={session.key} dish={session.dish} category={session.category}
		details={session.request.status === 'success' ? session.request.details : null}
		open={ready && requested !== null} onDismiss={closeDish}
		onExited={() => {
			if (requestedRef.current === null || !ready) setSession(previous => previous?.key === session.key ? null : previous)
		}} />
}
