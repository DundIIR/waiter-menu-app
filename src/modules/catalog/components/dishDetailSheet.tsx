'use client'

import { useCallback, useState } from 'react'
import { X } from 'lucide-react'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'
import type { DishWithRelations } from '../types'
import DishIngredientCard from './dishIngredientCard'
import { getDishPhotoSnapOffset } from './dishDetailPhotoSnap'
import styles from './dishDetailSheet.module.css'

interface DishDetailSheetProps {
	dish: DishWithRelations | null
	category?: string
	open: boolean
	onDismiss: () => void
	onExited: () => void
}

const PLACEHOLDER = '/catalog/dish-placeholder.png'

/** Содержимое текущего контракта; полная композиция разделов относится к 5.3.4.3. */
export function DishDetailSheet({ dish, category, open, onDismiss, onExited }: DishDetailSheetProps) {
	const [failed, setFailed] = useState(false)
	const description = dish?.description?.trim()
	const contentRef = useCallback((surface: HTMLDivElement | null) => {
		const scrollport = surface?.parentElement
		const photo = surface?.previousElementSibling
		if (!surface || !scrollport || !photo) return
		const children = Array.from(surface.children)

		const updateMinimumHeight = () => {
			// Measure the natural content, excluding the minimum height and the CTA's auto margin.
			const { paddingTop, paddingBottom, rowGap } = getComputedStyle(surface)
			const heights = children.map(child => child.getBoundingClientRect().height).filter(height => height > 0)
			const naturalHeight = heights.reduce((total, height) => total + height, 0)
				+ parseFloat(paddingTop) + parseFloat(paddingBottom) + parseFloat(rowGap) * (heights.length - 1)
			const availableHeight = scrollport.getBoundingClientRect().height - photo.getBoundingClientRect().height
			surface.toggleAttribute('data-cover-photo', naturalHeight > availableHeight)
		}

		updateMinimumHeight()
		const observer = new ResizeObserver(updateMinimumHeight)
		for (const element of [scrollport, photo, ...children]) observer.observe(element)
		return () => observer.disconnect()
	}, [])
	const photoRef = useCallback((photo: HTMLDivElement | null) => {
		const scrollport = photo?.parentElement
		if (!photo || !scrollport) return
		const updateFocusability = () => {
			const content = photo.nextElementSibling
			const close = photo.querySelector('button')
			// Перекрытый крестик исключается и из клавиатурного фокуса.
			photo.inert = !!content && !!close && content.getBoundingClientRect().top <= close.getBoundingClientRect().bottom
		}
		scrollport.addEventListener('scroll', updateFocusability, { passive: true })
		return () => scrollport.removeEventListener('scroll', updateFocusability)
	}, [])
	const image = !failed && dish?.imageUrl?.trim() ? dish.imageUrl : PLACEHOLDER
	const metadata = dish ? [category, dish.weight ? `${dish.weight} г` : null,
		`${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(dish.price / 100)} ₽`].filter(Boolean) : []
	return (
		<BottomSheet open={open} title={dish?.name || 'Карточка блюда'} onDismiss={onDismiss} onExited={onExited}
			getScrollSnapOffset={dish ? getDishPhotoSnapOffset : undefined}>
			{dish && <div ref={photoRef} className={styles.photo}>
				<img src={image} alt={dish.name} draggable={false} onError={() => setFailed(true)} />
				<Button type="button" variant="catalogWhite" size="catalog36" className={styles.close} aria-label="Закрыть карточку" onClick={onDismiss}>
					<X size={18} />
				</Button>
			</div>}
			<div ref={contentRef} className={styles.content} data-sheet-surface="" data-unavailable={!dish}>
				{dish ? <>
					<header className={styles.heading}>
						<h1>{dish.name}</h1>
						{metadata.length > 0 && <p className={styles.metadata}>{metadata.join(' · ')}</p>}
					</header>
					<div className={styles.contentBody}>
						{description && <p className={styles.description}>{dish.description}</p>}
						{dish.ingredients.length > 0 && <section className={styles.section}>
							<h2>Состав</h2>
							<div className={styles.ingredients}>{dish.ingredients.map(ingredient =>
								<DishIngredientCard key={ingredient.id} name={ingredient.name} imageUrl={ingredient.imageUrl} />,
							)}</div>
						</section>}
						{dish.allergens.length > 0 && <section className={styles.section}>
							<h2>Аллергены</h2>
							<ul className={styles.allergens}>{dish.allergens.map(allergen => <li key={allergen.id}>{allergen.name}</li>)}</ul>
						</section>}
					</div>
				</> : <p role="status">Блюдо недоступно</p>}
				<div className={styles.action}>
					<Button type="button" variant="catalogAccent" size="catalogText45" className="w-full" onClick={onDismiss}>Понятно</Button>
				</div>
			</div>
		</BottomSheet>
	)
}
