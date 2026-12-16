'use client'

const CHANGE_EVENT = 'waiter:dish-location'
const STATE_KEY = 'waiterDish'
let closing = false
let pendingOpen: number | null = null

function currentUrl() {
	return new URL(window.location.href)
}

function relativeUrl(url: URL) {
	return `${url.pathname}${url.search}${url.hash}`
}

function catalogUrl(url: URL) {
	const base = new URL(url)
	base.searchParams.delete('item')
	return relativeUrl(base)
}

function notify() {
	window.dispatchEvent(new Event(CHANGE_EVENT))
}

/** Подписка на фактический адрес; переходы Next не нужны для выбора блюда. */
export function subscribeDishLocation(listener: () => void) {
	const onPopState = () => {
		closing = false
		const next = pendingOpen
		pendingOpen = null
		listener()
		if (next !== null) openDishLocation(next)
	}
	window.addEventListener('popstate', onPopState)
	window.addEventListener(CHANGE_EVENT, listener)
	return () => {
		window.removeEventListener('popstate', onPopState)
		window.removeEventListener(CHANGE_EVENT, listener)
	}
}

export function getDishLocationId() {
	if (typeof window === 'undefined' || window.location.pathname !== '/') return null
	const values = currentUrl().searchParams.getAll('item')
	if (values.length !== 1 || !/^[1-9]\d*$/.test(values[0])) return null
	const id = Number(values[0])
	return Number.isSafeInteger(id) ? id : null
}

/** До popstate адрес ещё старый: поздний ответ не должен отменять отложенное открытие. */
export function isDishLocationActive(id: number) {
	return !closing && getDishLocationId() === id
}

/** Некорректный выбор оставляет каталог без новой записи истории. */
export function clearDishLocation() {
	if (window.location.pathname !== '/' || !currentUrl().searchParams.has('item')) return
	window.history.replaceState(null, '', catalogUrl(currentUrl()))
}

/** Прямая ссылка получает пару каталог/блюдо один раз после появления каталога. */
export function prepareDishHistory() {
	const url = currentUrl()
	if (!url.searchParams.has('item')) return
	const base = catalogUrl(url)
	const marker = window.history.state?.[STATE_KEY]
	if (marker?.base === base && marker?.item === url.searchParams.get('item')) return
	// Не передаём внутренние флаги Next: patched History API сам сохраняет своё дерево.
	window.history.replaceState(null, '', base)
	window.history.pushState({ [STATE_KEY]: { base, item: url.searchParams.get('item') } }, '', relativeUrl(url))
	notify()
}

export function openDishLocation(id: number) {
	if (typeof window === 'undefined') return
	if (!Number.isSafeInteger(id) || id <= 0) return
	// back() асинхронен: новый выбор выполняется после подтверждённого popstate.
	if (closing) {
		pendingOpen = id
		return
	}
	const url = currentUrl()
	if (url.pathname !== '/') return
	if (url.searchParams.get('item') === String(id)) return
	const base = catalogUrl(url)
	const hadItem = url.searchParams.has('item')
	const marker = window.history.state?.[STATE_KEY]
	const paired = marker?.base === base && marker?.item === url.searchParams.get('item')
	url.searchParams.set('item', String(id))
	const state = { [STATE_KEY]: { base, item: String(id) } }
	if (hadItem && paired) window.history.replaceState(state, '', relativeUrl(url))
	else {
		if (hadItem) window.history.replaceState(null, '', base)
		window.history.pushState(state, '', relativeUrl(url))
	}
	notify()
}

export function closeDishLocation() {
	if (typeof window === 'undefined') return
	pendingOpen = null
	if (closing) return
	const url = currentUrl()
	if (!url.searchParams.has('item')) return
	const base = catalogUrl(url)
	const marker = window.history.state?.[STATE_KEY]
	if (marker?.base === base && marker?.item === url.searchParams.get('item') && window.history.length > 1) {
		closing = true
		window.history.back()
	} else {
		window.history.replaceState(null, '', base)
		notify()
	}
}
