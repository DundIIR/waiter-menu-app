export function getDishPhotoSnapOffset(scrollport: HTMLElement): number | null {
	const surface = scrollport.querySelector('[data-sheet-surface][data-cover-photo]')
	const maxScroll = scrollport.scrollHeight - scrollport.clientHeight
	if (!surface || maxScroll <= 0) return null

	const cover = scrollport.scrollTop + surface.getBoundingClientRect().top - scrollport.getBoundingClientRect().top
	return cover > 0 && cover <= maxScroll + 0.5 ? Math.min(Math.round(cover), maxScroll) : null
}
