'use client'

import { useEffect, useMemo } from 'react'
import { Container } from '@/components/layout/container'
import { Title } from '@/components/ui/title'
import type { CategoryWithDishes } from '@/modules/catalog/types'
import { useCategoryStore } from '@/modules/catalog/store/category'
import ProductsGroupList from './productsGroupList'
import TopBar from './topBar'

export default function HomeClient({ categories }: { categories: CategoryWithDishes[] }) {
	const setCategories = useCategoryStore(state => state.setCategories)
	const visibleCategories = useMemo(
		() => categories.filter(category => category.dishes.length > 0),
		[categories],
	)

	useEffect(() => {
		setCategories(visibleCategories)
	}, [setCategories, visibleCategories])

	return (
		<>
			<div className="bg-white">
				<Container className="py-8">
					<Title text="Меню" size="lg" className="font-extrabold" />
				</Container>
			</div>
			<TopBar />
			<Container>
				<div className="mb-20 flex flex-col gap-16">
					{visibleCategories.length === 0 ? (
						<p className="py-20 text-center text-gray-400">Меню пока пусто</p>
					) : (
						visibleCategories.map(category => (
							<ProductsGroupList
								key={category.id}
								title={category.name}
								products={category.dishes}
								categoryId={category.id}
							/>
						))
					)}
				</div>
			</Container>
		</>
	)
}
