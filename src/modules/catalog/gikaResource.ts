// Один документ: успешный Promise хранит blob URL даже после закрытия панели.
let attempted = false
let resource: Promise<string | null> | undefined

async function downloadGika(signal: AbortSignal) {
	const response = await fetch('/catalog/gika.webp', { signal, priority: 'low' })
	if (!response.ok) throw new Error('Gika unavailable')
	const blob = await response.blob()
	if (signal.aborted) return null
	if (!blob.size || blob.type !== 'image/webp') throw new Error('Invalid Gika image')

	const url = URL.createObjectURL(blob)
	signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true })
	const image = new Image()
	image.src = url
	await image.decode()
	return signal.aborted ? null : url
}

/** После неудачи повтор возможен только по новому появлению ошибки на экране. */
export function loadGika() {
	if (resource) return resource
	attempted = true
	const controller = new AbortController()
	function release() {
		window.removeEventListener('pagehide', onHide)
		resource = undefined
		controller.abort()
	}
	function onHide(event: PageTransitionEvent) {
		// В BFCache тот же документ может вернуться с уже открытой панелью.
		if (!event.persisted) release()
	}
	window.addEventListener('pagehide', onHide)
	resource = downloadGika(controller.signal).catch(() => {
		if (!controller.signal.aborted) release()
		return null
	})
	return resource
}

/** Оставляем браузеру кадр для первой отрисовки оболочки до фонового запроса. */
export function scheduleGikaWarmup() {
	if (attempted) return
	let frame = requestAnimationFrame(() => {
		frame = requestAnimationFrame(() => {
			if (!attempted) void loadGika()
		})
	})
	return () => cancelAnimationFrame(frame)
}
