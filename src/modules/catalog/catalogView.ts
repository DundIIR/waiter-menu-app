/** Данные представления каталога, независимые от источника. */
export interface CatalogDish {
	id: number
	name: string
	imageUrl?: string | null
	price: number
	portion?: string | null
}
export interface CatalogCategory {
	id: number
	name: string
	dishes: CatalogDish[]
}
