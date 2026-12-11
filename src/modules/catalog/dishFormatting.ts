const rubles = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

export function formatDishPrice(price: number) {
	return `${rubles.format(price / 100)} ₽`
}

export function formatDishPortion(weight: number) {
	return weight ? `${weight} г` : null
}
