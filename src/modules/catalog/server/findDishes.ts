import { prisma } from '@/server/prisma'
import type { CatalogCategorySummary } from '../types'

/**
 * Отдаёт всё опубликованное меню одним запросом.
 */
export function findDishes(): Promise<CatalogCategorySummary[]> {
	return prisma.category.findMany({
		select: {
			id: true,
			name: true,
			dishes: {
				where: { isPublished: true },
				orderBy: { id: 'desc' },
				select: {
					id: true,
					name: true,
					imageUrl: true,
					categoryId: true,
					price: true,
					weight: true,
				},
			},
		},
	})
}
