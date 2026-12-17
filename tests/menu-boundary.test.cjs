const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, mocks = {}, globals = {}) {
	const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
	}).outputText
	const module = { exports: {} }
	vm.runInThisContext('(function(require, module, exports, ' + Object.keys(globals).join(', ') + ') {' + code + '\n})')(
		name => name in mocks ? mocks[name] : require(name), module, module.exports,
		...Object.values(globals),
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

function navigationHarness(address = '/?filter=all#menu') {
	const events = new EventTarget()
	let entries = [{ url: new URL(address, 'http://example.test'), state: null }]
	let index = 0
	let pending = null
	const history = {
		get state() { return entries[index].state },
		get length() { return entries.length },
		pushState(state, unused, address) {
			entries = entries.slice(0, index + 1)
			entries.push({ url: new URL(address, entries[index].url), state })
			index++
		},
		replaceState(state, unused, address) {
			entries[index] = { url: new URL(address, entries[index].url), state }
		},
		back() { pending = Math.max(0, index - 1) },
		forward() { pending = Math.min(entries.length - 1, index + 1) },
	}
	const window = {
		get location() { return entries[index].url }, history,
		addEventListener: events.addEventListener.bind(events),
		removeEventListener: events.removeEventListener.bind(events),
		dispatchEvent: events.dispatchEvent.bind(events),
	}
	const navigation = load('src/modules/catalog/dishNavigation.ts', {}, { window })
	const changes = []
	navigation.subscribeDishLocation(() => changes.push(navigation.getDishLocationId()))
	return {
		navigation, history, window, changes,
		flush() {
			assert.notEqual(pending, null)
			index = pending
			pending = null
			events.dispatchEvent(new Event('popstate'))
		},
	}
}

test('dish history preserves query/hash, closes with Back and reopens with Forward', () => {
	const { navigation, history, window, changes, flush } = navigationHarness()
	navigation.openDishLocation(42)
	navigation.openDishLocation(42)
	assert.equal(history.length, 2)
	assert.equal(window.location.search, '?filter=all&item=42')
	navigation.closeDishLocation()
	navigation.closeDishLocation()
	flush()
	assert.equal(window.location.search, '?filter=all')
	assert.equal(window.location.hash, '#menu')
	history.forward()
	flush()
	assert.deepEqual(changes, [42, null, 42])
})

test('direct dish entry creates one pair and preserves it when prepared again', () => {
	const { navigation, history, window, flush } = navigationHarness('/?filter=all&item=42#menu')
	navigation.prepareDishHistory()
	navigation.prepareDishHistory()
	assert.equal(history.length, 2)
	navigation.closeDishLocation()
	flush()
	assert.equal(window.location.href, 'http://example.test/?filter=all#menu')
})

test('pending Back queues the latest opening and a later dismissal cancels it', () => {
	const { navigation, changes, flush } = navigationHarness()
	navigation.openDishLocation(42)
	navigation.closeDishLocation()
	navigation.openDishLocation(43)
	navigation.openDishLocation(44)
	flush()
	assert.deepEqual(changes, [42, null, 44])
	navigation.closeDishLocation()
	navigation.openDishLocation(42)
	navigation.closeDishLocation()
	flush()
	assert.equal(navigation.getDishLocationId(), null)
})

test('unpaired dismissal and invalid IDs safely retain other URL fields', () => {
	const direct = navigationHarness('/?filter=all&item=42#menu')
	direct.navigation.closeDishLocation()
	assert.equal(direct.history.length, 1)
	assert.equal(direct.window.location.href, 'http://example.test/?filter=all#menu')
	for (const item of ['', 'invalid', '-1', '0', '1.2', '9007199254740992', '42&item=43']) {
		const { navigation, history, window } = navigationHarness(`/?filter=all&item=${item}#menu`)
		assert.equal(navigation.getDishLocationId(), null)
		navigation.clearDishLocation()
		assert.equal(history.length, 1)
		assert.equal(window.location.href, 'http://example.test/?filter=all#menu')
	}
})

test('only GET requests for dishes pass the API boundary', () => {
	const NextResponse = { next: () => ({ status: 200 }), json: (_, options) => ({ status: options.status }) }
	const { middleware } = load('src/middleware.ts', { 'next/server': { NextResponse } })
	const request = (pathname, method = 'GET') => ({ nextUrl: { pathname }, method })
	assert.equal(middleware(request('/api/dishes')).status, 200)
	assert.equal(middleware(request('/api/dishes/42')).status, 200)
	assert.equal(middleware(request('/api/dishes/42', 'POST')).status, 404)
	assert.equal(middleware(request('/api/dishes/42/extra')).status, 404)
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

test('catalog selects only public summaries in the existing order', async () => {
	let query
	const prisma = { category: { findMany: async args => { query = args; return [] } } }
	const { findDishes } = load('src/modules/catalog/server/findDishes.ts', {
		'@/server/prisma': { prisma },
	})
	await findDishes()
	assert.deepEqual(query, {
		select: {
			id: true, name: true,
			dishes: {
				where: { isPublished: true }, orderBy: { id: 'desc' },
				select: { id: true, name: true, imageUrl: true, categoryId: true, price: true, weight: true },
			},
		},
	})
})

test('details API validates IDs, selects public details and masks source errors', async () => {
	const queries = []
	const details = {
		id: 42, description: null, ingredients: [{ id: 1, name: 'Ingredient', imageUrl: '' }],
		allergens: [{ id: 2, name: 'Allergen' }],
	}
	const prisma = { dish: { findFirst: async args => {
		queries.push(args)
		if (args.where.id === 500) throw new Error('internal database error')
		return args.where.id === 42 ? details : null
	} } }
	const loader = load('src/modules/catalog/server/findDishDetails.ts', { '@/server/prisma': { prisma } }, { console: { warn() {} } })
	const idModule = load('src/modules/catalog/dishId.ts')
	const { GET } = load('src/app/api/dishes/[id]/route.ts', {
		'@/modules/catalog/dishId': idModule, '@/modules/catalog/server/findDishDetails': loader,
		'next/server': { NextResponse: { json: (body, options) => Response.json(body, options) } },
	})
	const request = async id => {
		const response = await GET(null, { params: Promise.resolve({ id }) })
		assert.equal(response.headers.get('Cache-Control'), 'no-store')
		return response
	}
	for (const id of ['0', '01', '-1', '+42', '4.2', '42\n', '2147483648']) {
		assert.equal((await request(id)).status, 400)
	}
	assert.equal(queries.length, 0)
	const response = await request('42')
	assert.equal(response.status, 200)
	assert.deepEqual(await response.json(), details)
	assert.deepEqual(queries[0], {
		where: { id: 42, isPublished: true },
		select: {
			id: true, description: true,
			ingredients: { select: { id: true, name: true, imageUrl: true } },
			allergens: { select: { id: true, name: true } },
		},
	})
	assert.equal((await request('2147483647')).status, 404)
	const unavailable = await request('99')
	assert.equal(unavailable.status, 404)
	assert.deepEqual(await unavailable.json(), { message: 'Блюдо недоступно' })
	const error = await request('500')
	assert.equal(error.status, 500)
	assert.deepEqual(await error.json(), { message: 'Не удалось загрузить блюдо' })
})

test('direct-link details start independently and do not block catalog rendering', async () => {
	let resolveCatalog
	const categories = [{ id: 1, name: 'Menu', dishes: [] }]
	const catalog = new Promise(resolve => { resolveCatalog = resolve })
	let resolveDetails
	const result = new Promise(resolve => { resolveDetails = resolve })
	const calls = []
	const CatalogBridge = () => null
	const CatalogLoading = () => null
	const GikaWarmup = () => null
	const Home = load('src/app/(root)/page.tsx', {
		'@/modules/catalog/components/catalogBridge': { default: CatalogBridge },
		'@/modules/catalog/components/catalogLoadError': { CatalogLoadError: () => null },
		'@/modules/catalog/components/catalogLoading': { CatalogLoading },
		'@/modules/catalog/components/gikaIllustration': { GikaWarmup },
		'@/modules/catalog/dishId': load('src/modules/catalog/dishId.ts'),
		'@/modules/catalog/server/findDishes': { findDishes: () => { calls.push('catalog'); return catalog } },
		'@/modules/catalog/server/findDishDetails': { findDishDetails: id => { calls.push(id); return result } },
	}).default
	const page = Home({ searchParams: Promise.resolve({ item: '42' }) })
	assert.deepEqual(calls, ['catalog'])
	const [warmup, boundary] = page.props.children
	assert.equal(warmup.type, GikaWarmup)
	assert.equal(boundary.type, require('react').Suspense)
	assert.equal(boundary.props.fallback.type, CatalogLoading)
	await Promise.resolve()
	assert.deepEqual(calls, ['catalog', 42])
	resolveCatalog(categories)
	const content = await boundary.props.children.type(boundary.props.children.props)
	assert.equal(content.type, CatalogBridge)
	assert.equal(content.props.categories, categories)
	assert.deepEqual(content.props.initialDetails, { id: 42, result })
	resolveDetails({ status: 'unavailable' })
})

test('dish modal projects URL selection and actions only request navigation', () => {
	let selected = null
	const navigation = {
		getDishLocationId: () => selected,
		openDishLocation: id => { selected = id },
		closeDishLocation: () => { selected = null },
	}
	const { useDishModalStore, syncDishLocation } = load('src/modules/catalog/store/dishModal.ts', {
		'../dishNavigation': navigation,
	})
	const dish = { id: 42, name: 'Test dish' }
	useDishModalStore.getState().setCatalog([{ dishes: [dish] }])
	useDishModalStore.getState().openDish(dish)
	assert.equal(selected, 42)
	assert.equal(useDishModalStore.getState().isOpen, false)
	const initialDetails = Promise.resolve({ status: 'unavailable' })
	syncDishLocation({ id: 42, result: initialDetails })
	assert.equal(useDishModalStore.getState().isOpen, true)
	assert.equal(useDishModalStore.getState().dish, dish)
	assert.equal(useDishModalStore.getState().initialDetails, initialDetails)
	const selection = useDishModalStore.getState().selection
	syncDishLocation()
	assert.equal(useDishModalStore.getState().selection, selection)
	useDishModalStore.getState().closeDish()
	assert.equal(useDishModalStore.getState().isOpen, true)
	syncDishLocation()
	assert.equal(useDishModalStore.getState().isOpen, false)
	useDishModalStore.getState().openDish(dish)
	syncDishLocation()
	assert.ok(useDishModalStore.getState().selection > selection)
	assert.equal(useDishModalStore.getState().initialDetails, null)
	selected = 999
	syncDishLocation()
	assert.equal(useDishModalStore.getState().isOpen, false)
})

test('active detail session reuses the server request, retains its key and ignores stale responses', async () => {
	const dish = { id: 42, name: 'Dish', categoryId: 1 }
	const view = { categories: [{ id: 1, dishes: [dish] }], dish, isOpen: true, selection: 1 }
	const store = selector => selector(view)
	store.getState = () => view
	const effects = []
	let session
	const requests = []
	const requestDishDetails = (id, signal) => new Promise(resolve => requests.push({ id, signal, resolve }))
	const DishDetailSheet = () => null
	const DishModal = load('src/modules/catalog/components/dishModal.tsx', {
		'@/modules/catalog/store/dishModal': { useDishModalStore: store },
		'../dishDetailsRequest': { requestDishDetails },
		'../dishNavigation': { isDishLocationActive: id => view.isOpen && view.dish?.id === id },
		'./dishDetailSheet': { DishDetailSheet },
		react: {
			useEffect: effect => effects.push(effect),
			useRef: current => ({ current }),
			useState: () => [session, update => { session = update(session) }],
		},
	}).default
	let resolveServer
	const server = new Promise(resolve => { resolveServer = resolve })
	const details = { id: 42, description: null, ingredients: [], allergens: [] }
	session = { key: 1, dish, attempt: 0, initialDetails: server, request: { status: 'loading' } }
	const originalKey = DishModal().key
	const stopServer = effects.pop()()
	assert.equal(requests.length, 0)
	resolveServer({ status: 'success', details })
	await Promise.resolve()
	const rendered = DishModal()
	assert.equal(rendered.key, originalKey)
	assert.equal(rendered.props.request.status, 'success')
	stopServer()

	session = { key: 2, dish, attempt: 0, initialDetails: null, request: { status: 'loading' } }
	view.selection = 2
	DishModal()
	const stopClient = effects.pop()()
	assert.equal(requests.length, 1)
	assert.equal(requests[0].id, dish.id)
	view.selection = 3
	requests[0].resolve({ status: 'success', details })
	await Promise.resolve()
	assert.equal(session.request.status, 'loading')
	stopClient()
	assert.equal(requests[0].signal.aborted, true)
})

test('catalog card selects its dish for the modal', () => {
	let selected = null
	let onLocation = () => {}
	const navigation = {
		getDishLocationId: () => selected,
		openDishLocation: id => { selected = id; onLocation() },
		closeDishLocation: () => { selected = null; onLocation() },
		clearDishLocation: () => { selected = null },
		prepareDishHistory: () => {},
		subscribeDishLocation: listener => { onLocation = listener; return () => {} },
	}
	const { useDishModalStore, syncDishLocation } = load('src/modules/catalog/store/dishModal.ts', {
		'../dishNavigation': navigation,
	})
	const store = selector => selector ? selector(useDishModalStore.getState()) : useDishModalStore.getState()
	const formatting = load('src/modules/catalog/dishFormatting.ts')
	const { toCatalogView } = load('src/modules/catalog/catalogAdapter.ts', { './dishFormatting': formatting })
	const { ProductCard, CatalogScreen } = load('src/modules/catalog/components/catalogScreen.tsx', {
		'../dishFormatting': formatting,
		react: { useState: value => [value, () => {}], useRef: current => ({ current }) },
		'@/components/ui/button': { Button: () => null },
		'@/components/ui/chip': { Chip: () => null },
		'@/components/ui/app-toast': { showUnavailableToast: () => {} },
		'./catalogNavigation': { CatalogNavigation: () => null },
		'./catalogImage': load('src/modules/catalog/components/catalogImage.tsx'),
		'./catalogEmpty': { CatalogEmpty: () => null },
	})
	const CatalogBridge = load('src/modules/catalog/components/catalogBridge.tsx', {
		react: { useEffect: setup => { setup() } },
		'../catalogAdapter': { toCatalogView },
		'../store/dishModal': { useDishModalStore: store, syncDishLocation },
		'../dishNavigation': navigation,
		'./catalogScreen': { CatalogScreen },
	}, { requestAnimationFrame: callback => { callback(); return 1 }, cancelAnimationFrame: () => {} }).default
	const dish = { id: 42, name: 'Test dish', price: 100, weight: 100, imageUrl: '/test', ingredients: [], allergens: [] }
	const categories = [{ id: 1, name: 'Test', dishes: [dish] }]
	const bridge = CatalogBridge({ categories })
	assert.deepEqual(bridge.props.categories[0].dishes[0], {
		id: 42, name: 'Test dish', price: 100, portion: '100 г', imageUrl: '/test',
	})
	const screen = CatalogScreen(bridge.props)
	const card = findElementByType(screen, ProductCard)
	assert.ok(card, 'catalog renders a selectable dish card')
	ProductCard(card.props).props.onClick()
	const state = useDishModalStore.getState()
	assert.equal(state.categories, categories)
	assert.equal(state.isOpen, true)
	assert.equal(state.dish, dish)
})
