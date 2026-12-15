import { NextResponse } from 'next/server'
import { parseDishId } from '@/modules/catalog/dishId'
import { findDishDetails } from '@/modules/catalog/server/findDishDetails'

export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	const id = parseDishId((await params).id)
	if (id === null) return NextResponse.json({ message: 'Некорректный ID блюда' }, { status: 400, headers })

	const result = await findDishDetails(id)
	if (result.status === 'success') return NextResponse.json(result.details, { headers })
	if (result.status === 'unavailable') {
		return NextResponse.json({ message: 'Блюдо недоступно' }, { status: 404, headers })
	}
	return NextResponse.json({ message: 'Не удалось загрузить блюдо' }, { status: 500, headers })
}
