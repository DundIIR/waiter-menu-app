import { prisma } from '@/server/prisma'
import type { DishDetailsResult } from '../types'

/** Общий серверный загрузчик для прямой ссылки и публичного API. */
export async function findDishDetails(id: number): Promise<DishDetailsResult> {
	try {
		const details = await prisma.dish.findFirst({
			where: { id, isPublished: true },
			select: {
				id: true,
				description: true,
				ingredients: { select: { id: true, name: true, imageUrl: true } },
				allergens: { select: { id: true, name: true } },
			},
		})
		return details ? { status: 'success', details } : { status: 'unavailable' }
	} catch {
		console.warn('[catalog] Dish details could not be loaded.')
		return { status: 'error' }
	}
}
