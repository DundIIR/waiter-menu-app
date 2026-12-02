'use client'

import { FC, JSX, useState } from 'react'
import { cn } from '@/lib/utils'

interface IProps {
	imageUrl?: string | null
	name: string
	className?: string
}

const INGREDIENT_PLACEHOLDER = '/catalog/ingredient-placeholder.png'

const DishIngredientCard: FC<IProps> = ({ imageUrl, name, className }): JSX.Element => {
	const [failedImageSource, setFailedImageSource] = useState<string | null>(null)
	const source = imageUrl?.trim() || INGREDIENT_PLACEHOLDER
	const imageSource = failedImageSource === source ? INGREDIENT_PLACEHOLDER : source
	return (
		<div
			className={cn(
				'flex items-center flex-col p-2 rounded-md text-center bg-white border border-gray-100 shadow-sm',
				className,
			)}>
			<img
				width={70}
				height={70}
				src={imageSource}
				alt={name}
				onError={imageSource !== INGREDIENT_PLACEHOLDER ? () => setFailedImageSource(source) : undefined}
				className="object-contain"
			/>
			<span className="text-xs mt-1">{name}</span>
		</div>
	)
}

export default DishIngredientCard
