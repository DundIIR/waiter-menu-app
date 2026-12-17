import type { Allergen, Category, Dish, Ingredient } from '@prisma/client'

export type DishWithRelations = Dish & { ingredients: Ingredient[]; allergens: Allergen[] }
export type CategoryWithDishes = Category & { dishes: DishWithRelations[] }

export type CatalogDishSummary = Pick<Dish, 'id' | 'name' | 'imageUrl' | 'categoryId' | 'price' | 'weight'>
export type CatalogCategorySummary = Pick<Category, 'id' | 'name'> & { dishes: CatalogDishSummary[] }

export type DishDetails = Pick<Dish, 'id' | 'description'> & {
	ingredients: Pick<Ingredient, 'id' | 'name' | 'imageUrl'>[]
	allergens: Pick<Allergen, 'id' | 'name'>[]
}

export type DishDetailsResult =
	| { status: 'success'; details: DishDetails }
	| { status: 'unavailable' | 'error' }

export type InitialDishDetails = { id: number; result: Promise<DishDetailsResult> }
