import type { CatalogCategory } from './catalogView'

/** Тестовые данные только для отдельной визуальной проверки. */
export const demoCategories: CatalogCategory[] = [
	{ id: 1, name: 'Закуски', dishes: [
		{ id: 1, name: 'Маринованные черри с кремо мацони', price: 49000, portion: '180 г', imageUrl: '/catalog/demo-dish.png' },
		{ id: 2, name: 'Сыр с томатами', price: 39000, imageUrl: '/catalog/demo-dish.png' },
		{ id: 3, name: 'Очень длинное название блюда с несколькими дополнительными словами для проверки переноса текста', price: 52000, portion: '200 г' },
		{ id: 4, name: 'Закуска без фотографии', price: 32000, portion: '150 г', imageUrl: '/catalog/missing-demo.png' },
	] },
	{ id: 2, name: 'Соусы', dishes: [
		{ id: 5, name: 'Соус из печёных томатов', price: 15000, portion: '50 г', imageUrl: '/catalog/demo-dish.png' },
		{ id: 6, name: 'Сливочный соус', price: 17000, portion: '50 г', imageUrl: '/catalog/demo-dish.png' },
		{ id: 7, name: 'Чесночный соус', price: 18000, portion: '50 г', imageUrl: '/catalog/demo-dish.png' },
	] },
	{ id: 3, name: 'Десерты', dishes: [
		{ id: 8, name: 'Десерт с ягодами', price: 45000, portion: '160 г', imageUrl: '/catalog/demo-dish.png' },
		{ id: 9, name: 'Кремовый десерт', price: 42000, imageUrl: '/catalog/demo-dish.png' },
		{ id: 10, name: 'Десерт дня', price: 40000, portion: '140 г', imageUrl: '/catalog/demo-dish.png' },
	] },
]
