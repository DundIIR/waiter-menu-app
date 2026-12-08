export function getDishPhotoSnapOffset(scrollport: HTMLElement): number | null {
	const surface = scrollport.querySelector('[data-sheet-surface]')
	const photo = surface?.previousElementSibling
	if (!surface || !photo) return null

	if (scrollport.hasAttribute('data-sheet-scroll-collapsed')) {
		// The out-of-flow photo keeps its dimensions for the resize observer and the reverse transition.
		return photo.getBoundingClientRect().height
	}

	const maxScroll = scrollport.scrollHeight - scrollport.clientHeight
	if (!surface.hasAttribute('data-cover-photo') || maxScroll <= 0) return null

	const cover = scrollport.scrollTop + surface.getBoundingClientRect().top - scrollport.getBoundingClientRect().top
	return cover > 0 && cover <= maxScroll + 0.5 ? cover : null
}
