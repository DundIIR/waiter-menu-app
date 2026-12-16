'use client'

import { useCallback, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Skeleton } from '@/components/ui/skeleton'
import { StateScreen } from '@/components/ui/state-screen'
import { formatDishPortion, formatDishPrice } from '../dishFormatting'
import type { CatalogDishSummary, DishDetails, DishDetailsResult } from '../types'
import DishIngredientCard from './dishIngredientCard'
import { CatalogImage } from './catalogImage'
import { GikaIllustration } from './gikaIllustration'
import { getDishPhotoSnapOffset } from './dishDetailPhotoSnap'
import styles from './dishDetailSheet.module.css'

interface DishDetailSheetProps {
	dish: CatalogDishSummary
	request: DishDetailsResult | { status: 'loading' }
	category?: string
	open: boolean
	onRetry: () => void
	onDismiss: () => void
	onExited: () => void
}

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

function SkeletonParagraph() {
	return (
		<div className={styles.skeletonParagraph}>
			<Skeleton className={styles.placeholder} />
			<Skeleton className={styles.placeholder} />
		</div>
	)
}

function DishDetailSkeleton() {
	return (
		<div className={styles.skeleton} aria-hidden="true">
			<SkeletonParagraph />
			<div className={styles.section}>
				<Skeleton className={`${styles.placeholder} ${styles.compositionTitle}`} />
				<div className={styles.ingredients}>
					{Array.from({ length: 6 }, (_, index) => (
						<div key={index} className={styles.skeletonIngredient}>
							<Skeleton className={`${styles.placeholder} ${styles.skeletonImage}`} />
							<Skeleton className={styles.placeholder} />
						</div>
					))}
				</div>
			</div>
			{Array.from({ length: 6 }, (_, index) => (
				<div key={index} className={styles.section}>
					<Skeleton className={`${styles.placeholder} ${styles.sectionTitle}`} />
					<SkeletonParagraph />
				</div>
			))}
		</div>
	)
}

function DishDetailError({ onRetry }: { onRetry: () => void }) {
	return (
		<div className={styles.error}>
			<StateScreen
				role="alert"
				headingLevel={2}
				illustration={<GikaIllustration size={180} />}
				title="Ой, потеряли связь!"
				description="Не удалось загрузить подробности. Проверь подключение и попробуем ещё раз?"
				action={{ label: 'Повторить', onClick: onRetry }}
			/>
		</div>
	)
}

function DishDetailContent({ details }: { details: DishDetails }) {
	const ingredients = details.ingredients.filter(ingredient => ingredient.name.trim())
	const allergens = details.allergens.filter(allergen => allergen.name.trim())
	return (
		<>
			<DishDetailSection text={details.description} />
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
		</>
	)
}

export function DishDetailSheet({ dish, request, category, open, onRetry, onDismiss, onExited }: DishDetailSheetProps) {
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
	const metadata = [category?.trim(), formatDishPortion(dish.weight), formatDishPrice(dish.price)].filter(Boolean)
	const loading = request.status === 'loading'
	return (
		<BottomSheet open={open} title={dish.name || 'Карточка блюда'} onDismiss={onDismiss} onExited={onExited}
			scrollLocked={loading} getScrollSnapOffset={request.status === 'success' ? getDishPhotoSnapOffset : undefined}>
			<div ref={photoRef} className={styles.photo}>
				<CatalogImage src={dish.imageUrl} placeholder="dish" alt={dish.name} draggable={false} />
				<Button type="button" variant="catalogWhite" size="catalog36" className={styles.close} aria-label="Закрыть карточку" onClick={onDismiss}>
					<X size={18} />
				</Button>
			</div>
			<div ref={contentRef} className={styles.content} data-sheet-surface="">
				<header className={styles.heading}>
					<h1>{dish.name}</h1>
					{metadata.length > 0 && <p className={styles.metadata}>{metadata.join(' · ')}</p>}
					<span role="status" className="sr-only">{loading ? 'Загружаем подробности блюда…' : ''}</span>
				</header>
				<div className={styles.contentBody} aria-busy={loading}>
					{request.status === 'success' ? <DishDetailContent details={request.details} />
						: request.status === 'error' ? <DishDetailError onRetry={onRetry} />
							: <DishDetailSkeleton />}
				</div>
				<div className={styles.action}>
					{request.status !== 'error' && <Button type="button" variant="catalogAccent" size="catalogText45" className="w-full"
						tabIndex={loading ? -1 : undefined} onClick={onDismiss}>Понятно</Button>}
				</div>
			</div>
		</BottomSheet>
	)
}
