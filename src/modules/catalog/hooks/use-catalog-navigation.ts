'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { CatalogCategory } from '../catalogView'
import { catalogScrollRoot, catalogPinnedTop, CATALOG_POSITION_TOLERANCE } from './use-catalog-scroll'

const scrollBehavior = (): ScrollBehavior => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
const SCROLL_IDLE_MS = 180
const SCROLL_TIMEOUT_MS = 4000
const ACTIVE_CATEGORY_OFFSET_PX = 100

/** Навигация документа: выбранная категория удерживается до завершения перехода. */
export function useCatalogNavigation(categories: CatalogCategory[], panelRef: RefObject<HTMLDivElement | null>) {
	const navigationRef = useRef<HTMLElement>(null)
	const railRef = useRef<HTMLDivElement>(null)
	const [activeId, setActiveId] = useState(categories[0]?.id)
	const [compact, setCompact] = useState(false)
	const activeRef = useRef(activeId)
	const compactRef = useRef(false)
	const navigateRef = useRef<((id: number | null) => void) | null>(null)

	useEffect(() => {
		const panel = panelRef.current
		const navigation = navigationRef.current
		const rail = railRef.current
		if (!panel || !navigation || !rail || !categories.length) return
		const scrollRoot = catalogScrollRoot()
		const interactionRoot = panel.closest<HTMLElement>('.app-shell') ?? panel

		const headings = categories.map(category => panel.querySelector<HTMLElement>(`#category-title-${category.id}`))
		const tail = panel.querySelector<HTMLElement>('[data-catalog-tail]')
		const lastSection = headings.at(-1)?.parentElement
		let frame = 0
		let layoutChanged = true
		let railChanged = true
		let previousTail = -1
		let previousMaskHeight: number | undefined
		let disposed = false
		let pending: {
			/** null обозначает возврат документа в начало. */
			heading: HTMLElement | null
			top: number
			lastY: number
			movedAt: number
		} | null = null
		let timeout: ReturnType<typeof setTimeout> | undefined

		const centerActive = () => {
			const link = rail.querySelector<HTMLElement>(`[data-category-id="${activeRef.current}"]`)
			if (!link) return
			const railRect = rail.getBoundingClientRect()
			const linkRect = link.getBoundingClientRect()
			const left = rail.scrollLeft + linkRect.left - railRect.left - (rail.clientWidth - linkRect.width) / 2
			rail.scrollTo({ left, behavior: scrollBehavior() })
		}

		const measureLayout = () => {
			if (layoutChanged) {
				layoutChanged = false
				if (lastSection && tail) {
					const viewportHeight = Math.max(window.innerHeight, window.visualViewport?.height ?? 0)
					const bottomPadding = Number.parseFloat(getComputedStyle(panel).paddingBottom) || 0
					const requiredTail = Math.ceil(Math.max(0, viewportHeight - catalogPinnedTop(navigation) - navigation.getBoundingClientRect().height - lastSection.getBoundingClientRect().height - bottomPadding))
					if (requiredTail !== previousTail) {
						tail.style.setProperty('--catalog-scroll-tail', `${requiredTail}px`)
						previousTail = requiredTail
					}
				}
			}
		}

		const destinationFor = (heading: HTMLElement) => {
			const maximum = Math.max(0, scrollRoot.scrollHeight - window.innerHeight)
			const line = catalogPinnedTop(navigation) + navigation.getBoundingClientRect().height
			const top = window.scrollY + heading.getBoundingClientRect().top - line
			return Math.max(0, Math.min(maximum, top))
		}
		const targetPosition = () => {
			return pending?.heading ? destinationFor(pending.heading) : 0
		}
		const startScroll = () => {
			if (!pending) return
			pending.top = targetPosition()
			pending.lastY = window.scrollY
			pending.movedAt = performance.now()
			window.scrollTo({ top: pending.top, behavior: scrollBehavior() })
		}
		const stopScrolling = () => {
			window.scrollTo({ top: window.scrollY, behavior: 'instant' })
		}

		const finishPending = (stop = false) => {
			if (!pending) return
			pending = null
			clearTimeout(timeout)
			if (stop) stopScrolling()
			schedule()
		}

		const update = (now: number) => {
			frame = 0
			const geometryChanged = layoutChanged
			measureLayout()

			const pinnedTop = catalogPinnedTop(navigation)
			const panelTop = panel.getBoundingClientRect().top
			const distance = Math.max(0, panelTop - pinnedTop)
			const maskHeight = Math.max(0, pinnedTop - distance)
			if (maskHeight !== previousMaskHeight) {
				navigation.style.setProperty('--catalog-mask-height', `${maskHeight}px`)
				previousMaskHeight = maskHeight
			}
			const nextCompact = panelTop <= pinnedTop + CATALOG_POSITION_TOLERANCE
			if (nextCompact !== compactRef.current) {
				compactRef.current = nextCompact
				setCompact(nextCompact)
			}
			if (pending) {
				if (geometryChanged && Math.abs(targetPosition() - pending.top) > CATALOG_POSITION_TOLERANCE) startScroll()
				const position = window.scrollY
				if (Math.abs(position - pending.lastY) > CATALOG_POSITION_TOLERANCE) {
					pending.lastY = position
					pending.movedAt = now
				}
				if (Math.abs(position - pending.top) <= CATALOG_POSITION_TOLERANCE) finishPending()
				else if (now - pending.movedAt >= SCROLL_IDLE_MS) finishPending(true)
			}
			if (!pending) {
				const line = navigation.getBoundingClientRect().bottom + ACTIVE_CATEGORY_OFFSET_PX
				let nextId = categories[0].id
				for (let index = 0; index < headings.length; index++) {
					const heading = headings[index]
					if (heading && heading.getBoundingClientRect().top <= line + CATALOG_POSITION_TOLERANCE) nextId = categories[index].id
					else break
				}
				if (nextId !== activeRef.current) {
					activeRef.current = nextId
					setActiveId(nextId)
					railChanged = true
				}
			}
			if (railChanged) {
				railChanged = false
				centerActive()
			}
			if (pending) schedule()
		}

		const schedule = () => {
			if (!frame && !disposed) frame = requestAnimationFrame(update)
		}
		const resize = () => {
			layoutChanged = true
			schedule()
		}
		navigateRef.current = id => {
			const heading = id === null ? null : headings[categories.findIndex(category => category.id === id)]
			if (id !== null && !heading) return
			finishPending(true)
			layoutChanged = true
			measureLayout()
			pending = { heading: heading ?? null, top: 0, lastY: 0, movedAt: performance.now() }
			const nextId = id ?? categories[0].id
			if (activeRef.current !== nextId) {
				activeRef.current = nextId
				setActiveId(nextId)
			}
			centerActive()
			railChanged = false
			startScroll()
			timeout = setTimeout(() => finishPending(true), SCROLL_TIMEOUT_MS)
			schedule()
		}
		const interrupt = () => finishPending(true)
		const pointerDown = (event: PointerEvent) => {
			// A second category click replaces the target without briefly re-enabling scrollspy.
			if (!(event.target instanceof Node) || !navigation.contains(event.target)) interrupt()
		}
		const keyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
			if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
			if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) interrupt()
		}
		const visibilityChange = () => { if (document.hidden) interrupt() }
		const observer = new ResizeObserver(entries => {
			if (entries.some(entry => entry.target === rail)) railChanged = true
			resize()
		})
		observer.observe(scrollRoot)
		observer.observe(panel)
		observer.observe(navigation)
		observer.observe(rail)
		if (lastSection) observer.observe(lastSection)
		window.addEventListener('scroll', schedule, { passive: true })
		window.addEventListener('resize', resize)
		window.addEventListener('pageshow', resize)
		// Passive listeners only cancel a programmatic transition; gestures remain native.
		window.addEventListener('wheel', interrupt, { passive: true })
		interactionRoot.addEventListener('touchmove', interrupt, { passive: true })
		window.addEventListener('pointerdown', pointerDown, { passive: true })
		window.addEventListener('keydown', keyDown)
		document.addEventListener('visibilitychange', visibilityChange)
		window.visualViewport?.addEventListener('resize', resize)
		void document.fonts.ready.then(resize)
		schedule()

		return () => {
			disposed = true
			navigateRef.current = null
			clearTimeout(timeout)
			if (pending) stopScrolling()
			cancelAnimationFrame(frame)
			navigation.style.removeProperty('--catalog-mask-height')
			observer.disconnect()
			window.removeEventListener('scroll', schedule)
			window.removeEventListener('resize', resize)
			window.removeEventListener('pageshow', resize)
			window.removeEventListener('wheel', interrupt)
			interactionRoot.removeEventListener('touchmove', interrupt)
			window.removeEventListener('pointerdown', pointerDown)
			window.removeEventListener('keydown', keyDown)
			document.removeEventListener('visibilitychange', visibilityChange)
			window.visualViewport?.removeEventListener('resize', resize)
		}
	}, [categories, panelRef])

	const scrollToCategory = useCallback((id: number) => navigateRef.current?.(id), [])
	const scrollToTop = useCallback(() => navigateRef.current?.(null), [])
	return { navigationRef, railRef, activeId, compact, scrollToCategory, scrollToTop }
}
