'use client'

import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CatalogImage } from './catalogImage'

interface DishIngredientCardProps {
	imageUrl?: string | null
	name: string
	className?: string
	/** Показывает значок только для подтверждённого вложенного состава. */
	hasNestedComposition?: boolean
}

export default function DishIngredientCard({ imageUrl, name, className, hasNestedComposition }: DishIngredientCardProps) {
	return (
		<div
			className={cn(
				'relative flex min-h-[115px] w-full min-w-0 flex-col items-center justify-between gap-[9px] rounded-[var(--catalog-radius)] bg-muted p-[9px] text-center text-foreground',
				className,
			)}>
			{hasNestedComposition && (
				<span className="absolute right-[9px] top-[9px] flex size-[18px] items-center justify-end text-foreground/35">
					<Info size={12} aria-hidden="true" />
					<span className="sr-only">Есть вложенный состав</span>
				</span>
			)}
			<CatalogImage
				width={70}
				height={70}
				src={imageUrl}
				placeholder="ingredient"
				alt=""
				className="h-[70px] w-[70px] max-w-full object-contain"
			/>
			<span className="line-clamp-3 w-full text-[13px] font-semibold leading-[1.25] [overflow-wrap:anywhere]">{name}</span>
		</div>
	)
}
