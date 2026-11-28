import { prisma } from '@/server/prisma'

/**
 * Отдаёт всё опубликованное меню одним запросом.
 */
export const findDishes = async () => {
	const categories = await prisma.category.findMany({
		include: {
			dishes: {
				where: { isPublished: true },
				orderBy: { id: 'desc' },
				include: {
					ingredients: true,
					allergens: true,
				},
			},
		},
	})

	return categories
}
