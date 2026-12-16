'use client'

import { useEffect, useRef, useState } from 'react'
import { useDishModalStore } from '@/modules/catalog/store/dishModal'
import { DishDetailSheet } from './dishDetailSheet'
import type { CatalogDishSummary, DishDetailsResult } from '../types'
import { requestDishDetails } from '../dishDetailsRequest'
import { isDishLocationActive } from '../dishNavigation'

type DishSession = {
	key: number
	dish: CatalogDishSummary
	category?: string
	attempt: number
	initialDetails: Promise<DishDetailsResult> | null
	request: DishDetailsResult | { status: 'loading' }
}

function isCurrentSelection(key: number, id: number) {
	const state = useDishModalStore.getState()
	return state.selection === key && state.isOpen && state.dish?.id === id && isDishLocationActive(id)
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
	const retryableAttempt = useRef<number | null>(null)
	const requested = isOpen ? cachedDish?.id ?? null : null
	const ready = categories !== null

	useEffect(() => {
		if (!ready || requested === null || !cachedDish) return
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => {
				if (!isCurrentSelection(selection, cachedDish.id)) return
				const category = categories.find(group => group.id === cachedDish.categoryId)?.name
				setSession(previous => previous?.key === selection ? previous : {
					key: selection, dish: cachedDish, category, initialDetails, attempt: 0, request: { status: 'loading' },
				})
			})
		})
		return () => cancelAnimationFrame(frame)
	}, [ready, requested, categories, cachedDish, selection, initialDetails])

	const sessionKey = session?.key
	const sessionId = session?.dish.id
	const attempt = session?.attempt
	const serverResult = session?.initialDetails
	useEffect(() => {
		if (sessionKey !== selection || sessionId === undefined || requested !== sessionId || attempt === undefined) return
		if (!isCurrentSelection(sessionKey, sessionId)) return
		const controller = new AbortController()
		const apply = (request: DishDetailsResult) => {
			if (controller.signal.aborted || !isCurrentSelection(sessionKey, sessionId)) return
			if (request.status === 'unavailable') {
				closeDish()
				return
			}
			if (request.status === 'error') retryableAttempt.current = attempt
			setSession(previous => previous?.key === sessionKey && previous.attempt === attempt
				? { ...previous, request } : previous)
		}
		const result = serverResult ?? requestDishDetails(sessionId, controller.signal)
		void result.then(apply, () => apply({ status: 'error' }))
		return () => {
			retryableAttempt.current = null
			controller.abort()
		}
	}, [sessionKey, sessionId, serverResult, attempt, selection, requested, closeDish])

	if (!session) return null
	const retry = () => {
		if (session.request.status !== 'error' || retryableAttempt.current !== session.attempt) return
		if (!isCurrentSelection(session.key, session.dish.id)) return
		// Закрываем повторный клик до следующего рендера. Серверный результат был только для первого запроса.
		retryableAttempt.current = null
		setSession(previous => previous === session ? {
			...session, initialDetails: null, attempt: session.attempt + 1, request: { status: 'loading' },
		} : previous)
	}
	return <DishDetailSheet key={session.key} dish={session.dish} category={session.category}
		request={session.request} onRetry={retry}
		open={ready && requested !== null && session.key === selection}
		onDismiss={() => {
			if (isCurrentSelection(session.key, session.dish.id)) closeDish()
		}}
		onExited={() => {
			setSession(previous => previous?.key === session.key ? null : previous)
		}} />
}
