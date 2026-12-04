'use client'

const CHANGE_EVENT = 'waiter:dish-location'
const STATE_KEY = 'waiterDish'
let closing = false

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
	closing = false
	window.dispatchEvent(new Event(CHANGE_EVENT))
}

/** Подписка на фактический адрес; переходы Next не нужны для выбора блюда. */
export function subscribeDishLocation(listener: () => void) {
	const onPopState = () => { closing = false; listener() }
	window.addEventListener('popstate', onPopState)
	window.addEventListener(CHANGE_EVENT, listener)
	return () => {
		window.removeEventListener('popstate', onPopState)
		window.removeEventListener(CHANGE_EVENT, listener)
	}
}

export function getDishLocation() {
	return typeof window === 'undefined' ? '' : relativeUrl(currentUrl())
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
	const url = currentUrl()
	if (url.pathname !== '/') return
	if (url.searchParams.get('item') === String(id)) return
	const base = catalogUrl(url)
	const hadItem = url.searchParams.has('item')
	url.searchParams.set('item', String(id))
	const state = { [STATE_KEY]: { base, item: String(id) } }
	if (hadItem) window.history.replaceState(state, '', relativeUrl(url))
	else window.history.pushState(state, '', relativeUrl(url))
	notify()
}

export function closeDishLocation() {
	if (typeof window === 'undefined' || closing) return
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
