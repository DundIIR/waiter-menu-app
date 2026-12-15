import type { DishDetails, DishDetailsResult } from './types'

/** Только клиентский запрос для выбора, который не получил серверный результат. */
export async function requestDishDetails(id: number, signal: AbortSignal): Promise<DishDetailsResult> {
	const response = await fetch(`/api/dishes/${id}`, { signal, cache: 'no-store' })
	if (response.status === 404) return { status: 'unavailable' }
	if (!response.ok) return { status: 'error' }
	const details = await response.json() as DishDetails
	return details.id === id ? { status: 'success', details } : { status: 'error' }
}
