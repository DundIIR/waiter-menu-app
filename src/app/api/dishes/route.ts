import { NextRequest, NextResponse } from 'next/server'
import { searchDishes } from '@/modules/catalog/server/searchDishes'

export async function GET(request: NextRequest) {
	const query = (request.nextUrl.searchParams.get('query') ?? '').trim().slice(0, 100)
	const dishes = await searchDishes(query)
	return NextResponse.json(dishes, { headers: { 'Cache-Control': 'no-store' } })
}
