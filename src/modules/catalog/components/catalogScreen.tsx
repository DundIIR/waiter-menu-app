'use client'

import { useState } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import type { CatalogCategory, CatalogDish } from '../catalogView'

export function ProductCard({ dish, onSelect }: { dish: CatalogDish; onSelect?: (id: number) => void }) {
	const [failed, setFailed] = useState(false)
	const image = !failed && dish.imageUrl ? dish.imageUrl : '/catalog/dish-placeholder.png'
	return (
		<button type="button" onClick={() => onSelect?.(dish.id)} className="relative flex min-h-[167px] w-full flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--catalog-orange)]">
			<div className="absolute inset-x-0 bottom-0 top-[34px] rounded-[var(--catalog-radius)] bg-[var(--catalog-muted)]" />
			<img src={image} alt="" onError={() => setFailed(true)} className="relative mx-auto h-[82px] w-[92px] object-contain" />
			<div className="relative -mt-[8px] flex w-full flex-1 flex-col gap-[9px] px-[9px] pb-[9px] pt-[8px]">
				<span className="line-clamp-3 break-words text-[12px] font-semibold leading-[1.16]">{dish.name}</span>
				<div className="mt-auto flex items-center justify-between gap-1">
					{dish.portion && <span className="text-[10px] text-[#242424cc]">{dish.portion}</span>}
					<Chip className="ml-auto min-h-[18px] bg-white px-2 py-1 text-[10px] leading-none text-[#242424cc]">{new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(dish.price / 100)} ₽</Chip>
				</div>
			</div>
		</button>
	)
}

export function CatalogScreen({ categories, onSelect }: { categories: CatalogCategory[]; onSelect?: (id: number) => void }) {
	return (
		<div className="min-h-[calc(100dvh-63px)] rounded-t-[25px] bg-white pb-[calc(90px+env(safe-area-inset-bottom))] pt-[18px]">
			<div className="mx-auto w-[min(354px,calc(100%-21px))]">
				{categories.length > 0 && <nav aria-label="Категории меню" className="mb-[18px] flex gap-[18px] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					{categories.map((category, index) => <a key={category.id} href={`#category-${category.id}`}><Chip active={index === 0}>{category.name}</Chip></a>)}
				</nav>}
				<div className="flex flex-col gap-[26px]">
					{categories.length ? categories.map(category => <section key={category.id} id={`category-${category.id}`} aria-labelledby={`category-title-${category.id}`}>
						<h2 id={`category-title-${category.id}`} className="mb-[9px] text-[27px] font-bold leading-[1.14] tracking-[-0.8px]">{category.name}</h2>
						<div className="grid grid-cols-3 gap-[var(--catalog-gap)]">{category.dishes.map(dish => <ProductCard key={dish.id} dish={dish} onSelect={onSelect} />)}</div>
					</section>) : <p className="py-20 text-center text-[#242424cc]">Нет подходящих блюд</p>}
				</div>
			</div>
			<div className="fixed bottom-[calc(18px+env(safe-area-inset-bottom))] right-[max(18px,calc((100vw-354px)/2))] z-10 flex items-center gap-[9px]">
				<Button type="button" variant="catalog" size="catalog35" aria-label="Фильтры" aria-disabled="true" className="shadow-[0_3px_10px_#201a121a]"><SlidersHorizontal size={15} /></Button>
				<Button type="button" variant="catalogAccent" size="catalog44" aria-label="Поиск" aria-disabled="true" className="shadow-[0_3px_10px_#201a1224]"><Search size={19} /></Button>
			</div>
		</div>
	)
}
