'use client'

import { useRef, useState } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import type { CatalogCategory, CatalogDish } from '../catalogView'
import { CatalogNavigation } from './catalogNavigation'
import { showUnavailableToast } from '@/components/ui/app-toast'

export function ProductCard({ dish, onSelect }: { dish: CatalogDish; onSelect?: (id: number) => void }) {
	const [failed, setFailed] = useState(false)
	const image = !failed && dish.imageUrl ? dish.imageUrl : '/catalog/dish-placeholder.png'
	return (
		<button type="button" onClick={() => onSelect?.(dish.id)} className="relative flex min-h-[167px] min-w-0 w-full flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-accent">
			<div className="absolute inset-x-0 bottom-0 top-[34px] rounded-[var(--catalog-radius)] bg-muted">
				<div aria-hidden="true" className="absolute inset-x-0 top-[38px] h-[2px] bg-card" />
			</div>
			<img src={image} alt="" onError={() => setFailed(true)} className="relative mx-auto h-[82px] w-[calc(100%_-_20px)] object-contain" />
			<div className="relative -mt-[8px] flex w-full flex-1 flex-col gap-[9px] p-[9px]">
				<span className="line-clamp-3 break-words text-[12px] font-semibold leading-[1.16] [overflow-wrap:anywhere]">{dish.name}</span>
				<div className="mt-auto flex flex-wrap items-center justify-between gap-[3px]">
					{dish.portion && <span className="min-w-0 break-words text-[10px] text-muted-foreground [overflow-wrap:anywhere]">{dish.portion}</span>}
					<Chip className="ml-auto min-h-[18px] max-w-full whitespace-normal break-all bg-card px-[9px] py-[3px] text-[10px] font-semibold leading-[12px] text-muted-foreground">{new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(dish.price / 100)} ₽</Chip>
				</div>
			</div>
		</button>
	)
}

export function CatalogScreen({ categories, onSelect }: { categories: CatalogCategory[]; onSelect?: (id: number) => void }) {
	const panelRef = useRef<HTMLDivElement>(null)
	return (
		<div ref={panelRef} className="catalog-panel">
			{categories.length > 0 && <CatalogNavigation categories={categories} panelRef={panelRef} />}
			<div className="app-content-insets min-w-0">
				<div className="flex flex-col gap-[var(--catalog-section-gap)]">
					{categories.length ? categories.map(category => <section key={category.id} id={`category-${category.id}`} aria-labelledby={`category-title-${category.id}`}>
						<h2 id={`category-title-${category.id}`} className="mb-[9px] text-[27px] font-bold leading-[1.14] tracking-[-0.8px]">{category.name}</h2>
						<div className="grid grid-cols-3 items-stretch gap-[var(--catalog-gap)]">{category.dishes.map(dish => <ProductCard key={dish.id} dish={dish} onSelect={onSelect} />)}</div>
					</section>) : <p className="py-[81px] text-center text-muted-foreground">Нет подходящих блюд</p>}
				</div>
			</div>
			{categories.length > 0 && <div data-catalog-tail className="catalog-scroll-tail" aria-hidden="true" />}
		</div>
	)
}

export function CatalogActions() {
	return (
		<div className="catalog-actions">
			<Button type="button" variant="catalog" size="catalog36" aria-label="Фильтры" onClick={showUnavailableToast} className="shadow-[0_3px_10px_var(--shadow-soft)]"><SlidersHorizontal size={15} /></Button>
			<Button type="button" variant="catalogAccent" size="catalog54" aria-label="Поиск" onClick={showUnavailableToast} className="shadow-[0_3px_10px_var(--shadow-strong)]"><Search size={19} /></Button>
		</div>
	)
}
