'use client'

export const CATALOG_POSITION_TOLERANCE = 0.5

/** Единственная вертикальная область прокрутки — документ. */
export function catalogScrollRoot() {
	return document.scrollingElement ?? document.documentElement
}

/** Вычисленный top категорий включает safe area и согласованные 9 px. */
export function catalogPinnedTop(navigation: HTMLElement) {
	return Number.parseFloat(getComputedStyle(navigation).top) || 0
}
