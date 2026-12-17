'use client'

import * as Dialog from '@radix-ui/react-dialog'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import styles from './bottom-sheet.module.css'

/** Фактическое смещение панели, без учёта скорости жеста. */
export const SHEET_DISMISS_THRESHOLD_PX = 120
const TRANSITION_MS = 280
// Вертикальное смещение пальца, после которого запускается переключение, в px.
const SNAP_GESTURE_THRESHOLD_PX = 8
// Длительность перехода между положениями блока, в мс.
const SNAP_DURATION_MS = 250
const SNAP_EDGE_TOLERANCE_PX = 0.5
const SNAP_COLLAPSED_ATTRIBUTE = 'data-sheet-scroll-collapsed'

function syncSurfaceAtTop(scrollport: HTMLElement, panel: HTMLElement | null) {
	const surface = scrollport.querySelector('[data-sheet-surface]')
	if (panel && surface) {
		panel.toggleAttribute('data-surface-at-top', surface.getBoundingClientRect().top <= panel.getBoundingClientRect().top)
	}
}

interface BottomSheetProps {
	/** false запускает выход; вызывающая сторона удерживает компонент до onExited. */
	open: boolean
	title: string
	children: ReactNode
	onDismiss: () => void
	onExited: () => void
	getScrollSnapOffset?: (scrollport: HTMLElement) => number | null
	/** Temporarily freeze the scrollport without disabling sheet dismissal. */
	scrollLocked?: boolean
}

export function BottomSheet({ open, title, children, onDismiss, onExited, getScrollSnapOffset, scrollLocked = false }: BottomSheetProps) {
	const panelRef = useRef<HTMLDivElement>(null)
	const scrollRef = useRef<HTMLDivElement>(null)
	const handleRef = useRef<HTMLButtonElement>(null)
	const returnFocus = useRef(typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null)
	const suppressHandleClick = useRef(false)
	const callbacks = useRef({ onDismiss, onExited })
	callbacks.current = { onDismiss, onExited }
	const [phase, setPhase] = useState<'entering' | 'opening' | 'open' | 'settling' | 'closing'>('entering')
	const phaseRef = useRef(phase)
	phaseRef.current = phase
	const exitCompleted = useRef(false)
	const [drag, setDrag] = useState(0)
	const [dragging, setDragging] = useState(false)
	const active = useRef(false)
	const snapFrame = useRef(0)
	const scrollLockRef = useRef(scrollLocked)
	scrollLockRef.current = scrollLocked
	// Request transitions must not tear down an in-progress dismiss gesture.
	const snapOffsetRef = useRef(getScrollSnapOffset)
	snapOffsetRef.current = getScrollSnapOffset
	active.current = open && phase === 'open'

	useEffect(() => {
		// Keep the background guarded for the entire mount, including the exit animation.
		const canScrollInside = (target: EventTarget | null, deltaY: number) => {
			const scrollport = scrollRef.current
			if (scrollLockRef.current || !scrollport || !(target instanceof Node) || !scrollport.contains(target)) return false
			const maxScrollTop = scrollport.scrollHeight - scrollport.clientHeight
			if (maxScrollTop <= 0) return false
			return deltaY < 0 ? scrollport.scrollTop > 0 : scrollport.scrollTop < maxScrollTop - 0.5
		}

		let touch: { id: number; x: number; y: number } | null = null
		const trackTouch = (event: TouchEvent) => {
			if (event.type === 'touchstart') cancelAnimationFrame(snapFrame.current)
			const point = event.touches.length === 1 ? event.touches[0] : null
			touch = point ? { id: point.identifier, x: point.clientX, y: point.clientY } : null
		}
		const guardTouchScroll = (event: TouchEvent) => {
			const point = event.touches[0]
			if (event.touches.length !== 1 || !touch || touch.id !== point.identifier) return
			const dx = touch.x - point.clientX
			const dy = touch.y - point.clientY
			touch.x = point.clientX
			touch.y = point.clientY
			if (Math.abs(dy) > Math.abs(dx) && !canScrollInside(event.target, dy) && event.cancelable) {
				event.preventDefault()
			}
		}
		const guardWheelScroll = (event: WheelEvent) => {
			if (!event.ctrlKey && event.deltaY !== 0 && !canScrollInside(event.target, event.deltaY) && event.cancelable) {
				event.preventDefault()
			}
		}
		const guardKeyScroll = (event: KeyboardEvent) => {
			if (!event.cancelable || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
			const { key, target, shiftKey } = event
			if (key === 'Tab') {
				// Radix loops Tab inside the panel, but a removed or inert control can drop focus to body.
				const focused = document.activeElement
				if (panelRef.current && (!panelRef.current.contains(focused) || focused?.closest('[inert]'))) {
					event.preventDefault()
					handleRef.current?.focus({ preventScroll: true })
				}
				return
			}
			if (shiftKey && key !== ' ') return
			if (target instanceof Element) {
				if (target.closest('input, textarea, select') || (target instanceof HTMLElement && target.isContentEditable)) return
				if (key === ' ' && target.closest('button, [role="button"]')) return
			}
			const up = ['ArrowUp', 'PageUp', 'Home'].includes(key) || (key === ' ' && shiftKey)
			if (!up && !['ArrowDown', 'PageDown', 'End', ' '].includes(key)) return
			if (!canScrollInside(target, up ? -1 : 1)) event.preventDefault()
		}

		document.addEventListener('touchstart', trackTouch, { capture: true, passive: true })
		document.addEventListener('touchend', trackTouch, { capture: true, passive: true })
		document.addEventListener('touchcancel', trackTouch, { capture: true, passive: true })
		document.addEventListener('touchmove', guardTouchScroll, { capture: true, passive: false })
		document.addEventListener('wheel', guardWheelScroll, { capture: true, passive: false })
		document.addEventListener('keydown', guardKeyScroll)
		return () => {
			document.removeEventListener('touchstart', trackTouch, true)
			document.removeEventListener('touchend', trackTouch, true)
			document.removeEventListener('touchcancel', trackTouch, true)
			document.removeEventListener('touchmove', guardTouchScroll, true)
			document.removeEventListener('wheel', guardWheelScroll, true)
			document.removeEventListener('keydown', guardKeyScroll)
		}
	}, [])

	useEffect(() => {
		let frame = 0
		let timer: ReturnType<typeof setTimeout> | undefined
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
		if (open) {
			exitCompleted.current = false
			setDrag(0)
			// Два кадра сохраняют исходное положение до начала CSS-перехода.
			frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => {
				setPhase(reduced ? 'open' : 'opening')
				timer = setTimeout(() => { if (phaseRef.current === 'opening') setPhase('open') }, TRANSITION_MS + 100)
			}) })
		} else {
			setPhase('closing')
			setDragging(false)
			// Основное завершение — transitionend; резерв нужен при отмене CSS-перехода.
			timer = setTimeout(() => {
				if (!exitCompleted.current) { exitCompleted.current = true; callbacks.current.onExited() }
			}, reduced ? 0 : TRANSITION_MS + 100)
		}
		return () => { cancelAnimationFrame(frame); clearTimeout(timer) }
	}, [open])

	useEffect(() => {
		if (phase !== 'settling') return
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
		const timer = setTimeout(() => setPhase('open'), reduced ? 0 : TRANSITION_MS + 100)
		return () => clearTimeout(timer)
	}, [phase])

	useEffect(() => {
		const scrollport = scrollRef.current
		const handle = handleRef.current
		if (!scrollport || !handle) return
		let gesture: {
			x: number
			y: number
			allowed: boolean
			owner: 'pending' | 'sheet' | 'scroll' | 'snap'
			snap: { direction: number; cover: number; started: boolean } | null
			offset: number
			pointer?: number
			touch?: number
		} | null = null
		const cancelSnap = () => cancelAnimationFrame(snapFrame.current)
		const setSnapLayout = (collapsed: boolean, scrollTop: number) => {
			// Change the layout and its scroll origin in the same frame.
			scrollport.toggleAttribute(SNAP_COLLAPSED_ATTRIBUTE, collapsed)
			scrollport.scrollTop = Math.max(0, scrollTop)
			syncSurfaceAtTop(scrollport, panelRef.current)
		}
		const animateSnap = (cover: number, collapse: boolean) => {
			if (!collapse && scrollport.hasAttribute(SNAP_COLLAPSED_ATTRIBUTE)) {
				setSnapLayout(false, cover + scrollport.scrollTop)
			}
			const start = scrollport.scrollTop
			const target = collapse ? cover : 0
			const complete = () => {
				if (collapse) setSnapLayout(true, 0)
				else scrollport.scrollTop = 0
			}
			const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
			if (reduced) {
				complete()
				return
			}
			const startedAt = performance.now()
			const animate = (now: number) => {
				if (!active.current || scrollLockRef.current) return
				const progress = Math.min(1, (now - startedAt) / SNAP_DURATION_MS)
				if (progress >= 1) {
					complete()
					return
				}
				scrollport.scrollTop = start + (target - start) * (progress ** 2 * (3 - 2 * progress))
				snapFrame.current = requestAnimationFrame(animate)
			}
			snapFrame.current = requestAnimationFrame(animate)
		}
		const finish = (cancel = false) => {
			const previous = gesture
			const panel = panelRef.current
			const displacement = panel ? Math.max(0, panel.getBoundingClientRect().top - parseFloat(getComputedStyle(panel).top)) : 0
			gesture = null
			setDragging(false)
			if (cancel && previous) suppressHandleClick.current = true
			if (!cancel && previous?.owner === 'sheet' && displacement >= SHEET_DISMISS_THRESHOLD_PX && active.current) {
				active.current = false
				callbacks.current.onDismiss()
			} else {
				setDrag(0)
				if (previous?.owner === 'sheet' && active.current) setPhase('settling')
			}
		}
		const start = (x: number, y: number, fromHandle: boolean, target: EventTarget | null, fromTouch = false) => {
			if (!active.current) return false
			if (fromHandle) suppressHandleClick.current = false
			const cover = !scrollLockRef.current && fromTouch && !fromHandle ? snapOffsetRef.current?.(scrollport) ?? null : null
			const interactive = !fromHandle && target instanceof Element && target.closest('button, a, input, textarea, select')
			if (interactive && cover === null) return false
			let collapsed = scrollport.hasAttribute(SNAP_COLLAPSED_ATTRIBUTE)
			let scrollTop = scrollport.scrollTop
			if (!collapsed && cover !== null && scrollTop >= cover - SNAP_EDGE_TOLERANCE_PX) {
				// Wheel, keyboard, or an interrupted transition can leave the expanded layout scrolled past the photo.
				scrollTop = Math.max(0, scrollTop - cover)
				setSnapLayout(true, scrollTop)
				collapsed = true
			}
			const atStart = scrollTop <= SNAP_EDGE_TOLERANCE_PX
			const snap = cover === null || (collapsed && !atStart) ? null : {
				direction: collapsed ? 1 : atStart ? -1 : 0,
				cover,
				started: false,
			}
			gesture = { x, y, allowed: fromHandle || (!interactive && !collapsed && atStart), owner: 'pending', offset: 0, snap }
			return true
		}
		const move = (x: number, y: number, event: Event) => {
			if (!gesture || !active.current) { if (gesture) finish(true); return }
			const dx = x - gesture.x
			const dy = y - gesture.y
			if (gesture.owner === 'pending') {
				// Решение на первом направленном move, пока Safari ещё разрешает preventDefault.
				if (dx === 0 && dy === 0) return
				suppressHandleClick.current = true
				const vertical = Math.abs(dy) > Math.abs(dx)
				if (vertical && gesture.snap && (gesture.snap.direction === 0 || gesture.snap.direction === Math.sign(dy))) {
					gesture.owner = 'snap'
					gesture.snap.direction = Math.sign(dy)
				} else {
					gesture.owner = gesture.allowed && dy > 0 && vertical ? 'sheet' : 'scroll'
				}
			}
			if (gesture.owner === 'snap' && gesture.snap) {
				if (scrollLockRef.current) { cancelSnap(); gesture.owner = 'scroll'; return }
				if (!event.cancelable) { cancelSnap(); finish(true); return }
				// Reserve the directional touchmove before Safari commits it to native scrolling.
				event.preventDefault()
				if (!gesture.snap.started && dy * gesture.snap.direction >= SNAP_GESTURE_THRESHOLD_PX) {
					gesture.snap.started = true
					animateSnap(gesture.snap.cover, gesture.snap.direction < 0)
				}
				return
			}
			if (gesture.owner !== 'sheet') return
			suppressHandleClick.current = true
			if (!event.cancelable) { finish(true); return }
			event.preventDefault()
			gesture.offset = Math.max(0, Math.min(dy, panelRef.current?.clientHeight ?? dy))
			setDragging(true)
			setDrag(gesture.offset)
		}
		const touchStart = (event: TouchEvent) => {
			if (event.touches.length !== 1) { finish(true); return }
			const touch = event.touches[0]
			if (start(touch.clientX, touch.clientY, event.currentTarget === handle, event.target, true) && gesture) gesture.touch = touch.identifier
		}
		const touchMove = (event: TouchEvent) => {
			if (event.touches.length !== 1) { finish(true); return }
			const touch = Array.from(event.touches).find(item => item.identifier === gesture?.touch)
			if (touch) move(touch.clientX, touch.clientY, event)
		}
		const touchEnd = (event: TouchEvent) => {
			if (Array.from(event.changedTouches).some(item => item.identifier === gesture?.touch)) finish(event.type === 'touchcancel')
		}
		const pointerStart = (event: PointerEvent) => {
			if (event.pointerType === 'touch' || event.button !== 0) return
			cancelSnap()
			if (start(event.clientX, event.clientY, event.currentTarget === handle, event.target) && gesture) gesture.pointer = event.pointerId
		}
		const pointerMove = (event: PointerEvent) => {
			if (event.pointerId === gesture?.pointer) move(event.clientX, event.clientY, event)
		}
		const pointerEnd = (event: PointerEvent) => {
			if (event.pointerId === gesture?.pointer) finish(event.type === 'pointercancel')
		}
		const interrupt = () => {
			cancelSnap()
			finish(true)
		}
		const visibility = () => { if (document.hidden) interrupt() }
		const elements: HTMLElement[] = [scrollport, handle]
		for (const element of elements) {
			element.addEventListener('touchstart', touchStart, { passive: true })
			element.addEventListener('touchmove', touchMove, { passive: false })
			element.addEventListener('touchend', touchEnd)
			element.addEventListener('touchcancel', touchEnd)
			element.addEventListener('pointerdown', pointerStart)
		}
		window.addEventListener('pointermove', pointerMove, { passive: false })
		window.addEventListener('pointerup', pointerEnd)
		window.addEventListener('pointercancel', pointerEnd)
		window.addEventListener('blur', interrupt)
		document.addEventListener('visibilitychange', visibility)
		return () => {
			cancelSnap()
			for (const element of elements) {
				element.removeEventListener('touchstart', touchStart)
				element.removeEventListener('touchmove', touchMove)
				element.removeEventListener('touchend', touchEnd)
				element.removeEventListener('touchcancel', touchEnd)
				element.removeEventListener('pointerdown', pointerStart)
			}
			window.removeEventListener('pointermove', pointerMove)
			window.removeEventListener('pointerup', pointerEnd)
			window.removeEventListener('pointercancel', pointerEnd)
			window.removeEventListener('blur', interrupt)
			document.removeEventListener('visibilitychange', visibility)
		}
	}, [phase])

	const dismiss = () => { if (active.current) { active.current = false; callbacks.current.onDismiss() } }
	const height = panelRef.current?.clientHeight || 1
	const style = { '--sheet-drag': `${drag}px`, '--sheet-opacity': phase !== 'entering' && phase !== 'closing' ? Math.max(0, 1 - drag / height) : 0 } as CSSProperties
	return (
		<Dialog.Root open modal={false} onOpenChange={value => { if (!value) dismiss() }}>
			<Dialog.Portal>
				<div aria-hidden="true" data-state="open" className={styles.overlay} data-dragging={dragging} style={style} />
				<Dialog.Content
					data-bottom-sheet=""
					ref={panelRef} className={styles.panel} data-phase={phase} data-dragging={dragging} style={style}
					onTransitionEnd={event => {
						if (event.target !== event.currentTarget || event.propertyName !== 'transform') return
						if (phase === 'opening' || phase === 'settling') setPhase('open')
						if (phase === 'closing' && !exitCompleted.current) { exitCompleted.current = true; callbacks.current.onExited() }
					}}
					aria-describedby={undefined}
					onOpenAutoFocus={event => { event.preventDefault(); handleRef.current?.focus({ preventScroll: true }) }}
					onCloseAutoFocus={event => {
						event.preventDefault()
						// Radix defers this callback; a replacement sheet may already own focus.
						if (document.querySelector('[data-bottom-sheet]')) return
						const target = returnFocus.current
						if (target?.isConnected && target !== document.body && target !== document.documentElement && !target.closest('[inert]')) target.focus({ preventScroll: true })
						else {
							const catalog = document.querySelector<HTMLElement>('.app-shell')
							if (catalog) { catalog.setAttribute('tabindex', '-1'); catalog.focus({ preventScroll: true }) }
						}
					}}
					onPointerDownOutside={event => { event.preventDefault(); dismiss() }}
					onEscapeKeyDown={event => { event.preventDefault(); dismiss() }}>
					<Dialog.Title className="sr-only">{title}</Dialog.Title>
					<button ref={handleRef} type="button" className={styles.handle} aria-label="Закрыть карточку" onClick={event => {
						if (event.detail !== 0 && suppressHandleClick.current) { suppressHandleClick.current = false; return }
						dismiss()
					}}>
						<span aria-hidden="true" />
					</button>
					<div ref={scrollRef} className={styles.scrollport} data-scroll-locked={scrollLocked ? "" : undefined} onScroll={event => syncSurfaceAtTop(event.currentTarget, panelRef.current)}>
						{children}
					</div>
				</Dialog.Content>
			</Dialog.Portal>
		</Dialog.Root>
	)
}
