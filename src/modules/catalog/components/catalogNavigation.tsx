'use client'

import type { RefObject } from 'react'
import Image from 'next/image'
import { Chip } from '@/components/ui/chip'
import type { CatalogCategory } from '../catalogView'
import { useCatalogNavigation } from '../hooks/use-catalog-navigation'

/** Панель подписывается на прокрутку отдельно от сетки карточек. */
export function CatalogNavigation({ categories, panelRef }: { categories: CatalogCategory[]; panelRef: RefObject<HTMLDivElement | null> }) {
	const { navigationRef, railRef, activeId, compact, scrollToCategory, scrollToTop } = useCatalogNavigation(categories, panelRef)
	return (
		<nav ref={navigationRef} aria-label="Категории меню" className="catalog-navigation" data-compact={compact}>
			<div className="catalog-navigation-surface app-content-insets">
				<div className="catalog-home-slot" aria-hidden={!compact}>
					<div className="catalog-home-clip">
						<button type="button" onClick={scrollToTop} tabIndex={compact ? 0 : -1} aria-label="В начало каталога" className="flex size-[36px] items-center justify-center rounded-[9px] focus-visible:outline-2 focus-visible:outline-action-accent">
							<Image src="/logo.svg" alt="" width={36} height={36} />
						</button>
					</div>
				</div>
				<div ref={railRef} className="catalog-category-rail">
					{categories.map(category => (
						<a key={category.id} href={`#category-${category.id}`} data-category-id={category.id} aria-current={activeId === category.id ? 'location' : undefined} onClick={event => {
							if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
							event.preventDefault()
							scrollToCategory(category.id)
						}} className="shrink-0 rounded-full focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-action-accent">
							<Chip active={activeId === category.id} className={`inline-grid px-[12px] text-foreground transition-[background-color] duration-[275ms] ease-in-out motion-reduce:transition-none ${activeId === category.id ? 'font-semibold' : 'font-medium'}`}>
								<span aria-hidden="true" className="invisible col-start-1 row-start-1 font-medium">{category.name}</span>
								<span aria-hidden="true" className="invisible col-start-1 row-start-1 font-semibold">{category.name}</span>
								<span className="col-start-1 row-start-1">{category.name}</span>
							</Chip>
						</a>
					))}
				</div>
			</div>
		</nav>
	)
}
