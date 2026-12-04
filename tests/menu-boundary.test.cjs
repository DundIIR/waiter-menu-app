const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, mocks = {}) {
	const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
	}).outputText
	const module = { exports: {} }
	vm.runInThisContext('(function(require, module, exports) {' + code + '\n})')(
		name => name in mocks ? mocks[name] : require(name), module, module.exports,
	)
	return module.exports
}

function findElementByType(node, type) {
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = findElementByType(child, type)
			if (found) return found
		}
		return undefined
	}
	if (!node || typeof node !== 'object') return undefined
	return node.type === type ? node : findElementByType(node.props?.children, type)
}

test('only GET requests for dishes pass the API boundary', () => {
	const NextResponse = { next: () => ({ status: 200 }), json: (_, options) => ({ status: options.status }) }
	const { middleware } = load('src/middleware.ts', { 'next/server': { NextResponse } })
	const request = (pathname, method = 'GET') => ({ nextUrl: { pathname }, method })
	assert.equal(middleware(request('/api/dishes')).status, 200)
	for (const [path, method] of [['/api/dishes', 'POST'], ['/api/users', 'GET'], ['/api/users', 'POST'], ['/api/auth/session', 'GET'], ['/api/auth/verify', 'GET'], ['/api/cart', 'GET'], ['/api/cart/1', 'PATCH'], ['/api/checkout/callback', 'POST'], ['/api/products/search', 'GET'], ['/api/ingredients', 'GET'], ['/api/stories', 'GET'], ['/checkout', 'GET'], ['/profile', 'GET'], ['/not-auth', 'GET']]) {
		assert.equal(middleware(request(path, method)).status, 404, `${method} ${path}`)
	}
})

test('dish endpoint only returns published dishes', async () => {
	let query
	const prisma = { dish: { findMany: async args => { query = args; return [] } } }
	const { searchDishes } = load('src/modules/catalog/server/searchDishes.ts', {
		'@/server/prisma': { prisma },
	})
	const NextResponse = { json: body => body }
	const api = load('src/app/api/dishes/route.ts', {
		'@/modules/catalog/server/searchDishes': { searchDishes }, 'next/server': { NextResponse },
	})
	await api.GET({ nextUrl: new URL('http://localhost/api/dishes?query=test') })
	assert.equal(query.where.isPublished, true)
	assert.equal(query.where.name.contains, 'test')
	assert.equal(query.where.name.mode, 'insensitive')
	assert.deepEqual(query.include, { ingredients: true, allergens: true })
	assert.equal(query.take, 50)
	await api.GET({ nextUrl: new URL(`http://localhost/api/dishes?query=${'a'.repeat(120)}`) })
	assert.equal(query.where.name.contains.length, 100)
})

test('catalog loads only published dishes with their relations', async () => {
	let query
	const prisma = { category: { findMany: async args => { query = args; return [] } } }
	const { findDishes } = load('src/modules/catalog/server/findDishes.ts', {
		'@/server/prisma': { prisma },
	})
	await findDishes()
	assert.equal(query.include.dishes.where.isPublished, true)
	assert.deepEqual(query.include.dishes.include, { ingredients: true, allergens: true })
})

test('dish modal opens the selected dish and closes', () => {
	const { useDishModalStore } = load('src/modules/catalog/store/dishModal.ts')
	const dish = { id: 42, name: 'Test dish' }
	useDishModalStore.getState().openDish(dish)
	assert.equal(useDishModalStore.getState().isOpen, true)
	assert.equal(useDishModalStore.getState().dish, dish)
	useDishModalStore.getState().closeDish()
	assert.equal(useDishModalStore.getState().isOpen, false)
})

test('catalog card opens the modal with its dish', () => {
	const { useDishModalStore } = load('src/modules/catalog/store/dishModal.ts')
	const store = selector => selector ? selector(useDishModalStore.getState()) : useDishModalStore.getState()
	const { toCatalogView } = load('src/modules/catalog/catalogAdapter.ts')
	const { ProductCard, CatalogScreen } = load('src/modules/catalog/components/catalogScreen.tsx', {
		react: { useState: value => [value, () => {}], useRef: current => ({ current }) },
		'@/components/ui/button': { Button: () => null },
		'@/components/ui/chip': { Chip: () => null },
		'@/components/ui/app-toast': { showUnavailableToast: () => {} },
		'./catalogNavigation': { CatalogNavigation: () => null },
		'./catalogEmpty': { CatalogEmpty: () => null },
	})
	const CatalogBridge = load('src/modules/catalog/components/catalogBridge.tsx', {
		'../catalogAdapter': { toCatalogView },
		'../store/dishModal': { useDishModalStore: store },
		'./catalogScreen': { CatalogScreen },
	}).default
	const DishView = () => null
	const DishModal = load('src/modules/catalog/components/dishModal.tsx', {
		'@/components/ui/dialog': {
			Dialog: () => null, DialogContent: () => null, DialogDescription: () => null, DialogTitle: () => null,
		},
		'@/modules/catalog/store/dishModal': { useDishModalStore: store },
		'./dishView': { default: DishView },
	}).default
	const dish = { id: 42, name: 'Test dish', price: 100, weight: 100, imageUrl: '/test', ingredients: [], allergens: [] }
	const bridge = CatalogBridge({ categories: [{ id: 1, name: 'Test', dishes: [dish] }] })
	assert.deepEqual(bridge.props.categories[0].dishes[0], {
		id: 42, name: 'Test dish', price: 100, portion: '100 г', imageUrl: '/test',
	})
	const screen = CatalogScreen(bridge.props)
	const card = findElementByType(screen, ProductCard)
	assert.ok(card, 'catalog renders a selectable dish card')
	ProductCard(card.props).props.onClick()
	const modal = DishModal()
	assert.equal(modal.props.open, true)
	assert.equal(modal.props.children.props.children[2].props.dish, dish)
	modal.props.onOpenChange(false)
	assert.equal(useDishModalStore.getState().isOpen, false)
})
