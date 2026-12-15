'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { formatDishPortion, formatDishPrice } from '../dishFormatting'
import type { CatalogDishSummary, DishDetails } from '../types'
import DishIngredientCard from './dishIngredientCard'
import { getDishPhotoSnapOffset } from './dishDetailPhotoSnap'
import styles from './dishDetailSheet.module.css'

interface DishDetailSheetProps {
	dish: CatalogDishSummary | null
	details: DishDetails | null
	category?: string
	open: boolean
	onDismiss: () => void
	onExited: () => void
}

const PLACEHOLDER = '/catalog/dish-placeholder.png'

/** Общий блок для текста и списков подробностей. Пустой блок не занимает места. */
function DishDetailSection({ title, text, children }: { title?: string; text?: string | null; children?: ReactNode }) {
	const paragraph = text?.trim()
	if (!paragraph && !children) return null
	const Container = title ? 'section' : 'div'
	return (
		<Container className={styles.section}>
			{title && <h2>{title}</h2>}
			{paragraph && <p className={title ? styles.sectionText : styles.description}>{paragraph}</p>}
			{children}
		</Container>
	)
}

export function DishDetailSheet({ dish, details, category, open, onDismiss, onExited }: DishDetailSheetProps) {
	const [failedImageSource, setFailedImageSource] = useState<string | null>(null)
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
	const source = dish?.imageUrl?.trim() || PLACEHOLDER
	const image = source === failedImageSource ? PLACEHOLDER : source
	const metadata = dish ? [category?.trim(), formatDishPortion(dish.weight), formatDishPrice(dish.price)].filter(Boolean) : []
	const ingredients = details?.ingredients.filter(ingredient => ingredient.name.trim()) ?? []
	const allergens = details?.allergens.filter(allergen => allergen.name.trim()) ?? []
	return (
		<BottomSheet open={open} title={dish?.name || 'Карточка блюда'} onDismiss={onDismiss} onExited={onExited}
			getScrollSnapOffset={dish ? getDishPhotoSnapOffset : undefined}>
			{dish && <div ref={photoRef} className={styles.photo}>
				<img src={image} alt={image === PLACEHOLDER ? '' : dish.name} draggable={false}
					onError={image !== PLACEHOLDER ? () => setFailedImageSource(source) : undefined} />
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
						<DishDetailSection text={details?.description} />
						{ingredients.length > 0 && <DishDetailSection title="Состав">
							<div className={styles.ingredients}>{ingredients.map(ingredient =>
								<DishIngredientCard key={ingredient.id} name={ingredient.name.trim()} imageUrl={ingredient.imageUrl} />,
							)}</div>
						</DishDetailSection>}
						{allergens.length > 0 && <DishDetailSection title="Аллергены">
							<ul className={styles.allergens} role="list">
								{allergens.map(allergen => (
									<li key={allergen.id}><Chip className={styles.allergen}>{allergen.name.trim()}</Chip></li>
								))}
							</ul>
						</DishDetailSection>}
					</div>
				</> : <p role="status">Блюдо недоступно</p>}
				<div className={styles.action}>
					<Button type="button" variant="catalogAccent" size="catalogText45" className="w-full" onClick={onDismiss}>Понятно</Button>
				</div>
			</div>
		</BottomSheet>
	)
}
