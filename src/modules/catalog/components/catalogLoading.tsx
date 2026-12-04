'use client'

import { useLayoutEffect } from 'react'
import { CatalogSkeleton } from './catalogSkeleton'

export function CatalogLoading() {
	useLayoutEffect(() => {
		const body = document.body
		const x = window.scrollX
		const y = window.scrollY
		const saved = ['position', 'top', 'left', 'width'].map(property => ({
			property,
			value: body.style.getPropertyValue(property),
			priority: body.style.getPropertyPriority(property),
		}))
		body.style.position = 'fixed'
		body.style.top = `${-y}px`
		body.style.left = `${-x}px`
		body.style.width = '100%'
		return () => {
			for (const { property, value, priority } of saved) {
				if (value) body.style.setProperty(property, value, priority)
				else body.style.removeProperty(property)
			}
			window.scrollTo({ left: x, top: y, behavior: 'instant' })
		}
	}, [])

	return <div data-catalog-loading="true" className="pointer-events-none contents select-none"><CatalogSkeleton /></div>
}
