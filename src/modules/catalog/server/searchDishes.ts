import { prisma } from '@/server/prisma'

export function searchDishes(query: string) {
	return prisma.dish.findMany({
		where: { isPublished: true, name: { contains: query, mode: 'insensitive' } },
		include: { ingredients: true, allergens: true },
		orderBy: { name: 'asc' },
		take: 50,
	})
}
