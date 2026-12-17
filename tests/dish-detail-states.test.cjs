const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { compileFunction } = require('node:vm')
const ts = require('typescript')
const { act, createElement, useEffect, useRef } = require('react')
const { createRoot } = require('react-dom/client')

function load(file, mocks = {}, globals = {}) {
	const code = ts.transpileModule(readFileSync('src/modules/catalog/' + file, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
	}).outputText
	const exports = {}
	compileFunction(code, ['require', 'exports', ...Object.keys(globals)], { filename: file })(
		name => mocks[name] ?? require(name), exports, ...Object.values(globals),
	)
	return exports
}

// Real React effects, Zustand, navigation and GET; the sheet renders no DOM.
async function mount(t, initial, frames = { requestAnimationFrame: queueMicrotask, cancelAnimationFrame: () => {} }) {
	const window = new EventTarget()
	const document = Object.assign(new EventTarget(), { nodeType: 9, defaultView: window })
	const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument: document })
	const base = 'https://example.test/?check=keep#menu'
	let pendingBack = false
	window.document = document
	window.HTMLIFrameElement = class {}
	window.location = new URL(base)
	window.history = {
		length: 1,
		replaceState(state, unused, url) {
			this.state = state
			window.location = new URL(url, base)
		},
		pushState(...args) {
			this.length++
			this.replaceState(...args)
		},
		back() {
			assert.equal(pendingBack, false)
			pendingBack = true
		},
	}
	global.window = window
	global.IS_REACT_ACT_ENVIRONMENT = true
	const root = createRoot(container)
	t.after(() => {
		act(() => root.unmount())
		delete global.window
		delete global.IS_REACT_ACT_ENVIRONMENT
	})
	const nav = load('dishNavigation.ts')
	const store = load('store/dishModal.ts', { '../dishNavigation': nav })
	const dishes = [1, 2].map(id => ({ id, categoryId: 7, name: 'Dish ' + id, imageUrl: '/photo', weight: 150, price: 90 }))
	store.useDishModalStore.getState().setCatalog([{ id: 7, name: 'Menu', dishes }])
	nav.subscribeDishLocation(() => store.syncDishLocation())
	if (initial) {
		window.location.searchParams.set('item', '1')
		store.syncDishLocation({ id: 1, result: initial })
		nav.prepareDishHistory()
	} else nav.openDishLocation(1)

	const requests = []
	const request = load('dishDetailsRequest.ts', {}, {
		fetch(url, options) {
			const deferred = Promise.withResolvers()
			requests.push({ url, ...options, ...deferred })
			return deferred.promise
		},
	})
	let sheet
	const DishModal = load('components/dishModal.tsx', {
		'@/modules/catalog/store/dishModal': store,
		'../dishNavigation': nav,
		'../dishDetailsRequest': request,
		'./dishDetailSheet': { DishDetailSheet(props) {
			const instance = useRef(null)
			sheet = { ...props, instance }
			useEffect(() => () => {
				if (sheet?.instance === instance) sheet = undefined
			}, [instance])
			return null
		} },
	}, frames).default
	await act(async () => root.render(createElement(DishModal)))
	return {
		nav, requests, dishes, base, window,
		get sheet() { return sheet },
		get pendingBack() { return pendingBack },
		flushBack() {
			assert.ok(pendingBack)
			pendingBack = false
			window.history.replaceState(null, '', base)
			window.dispatchEvent(new Event('popstate'))
		},
	}
}

function manualFrames() {
	const frames = new Set()
	return {
		requestAnimationFrame(callback) { frames.add(callback); return callback },
		cancelAnimationFrame: callback => frames.delete(callback),
		tick: () => act(async () => {
			for (const callback of [...frames]) {
				frames.delete(callback)
				callback()
			}
		}),
	}
}

for (const nextId of [1, 2]) {
	test(`old session stays closed between Back and the next session for dish ${nextId}`, async t => {
		const frames = manualFrames()
		const details = { id: 1, description: null, ingredients: [], allergens: [] }
		const app = await mount(t, Promise.resolve({ status: 'success', details }), frames)
		await frames.tick()
		await frames.tick()
		const original = app.sheet
		const { history, location } = app.window
		const marker = history.state
		assert.equal(original.request.status, 'success')
		original.onDismiss()
		if (nextId === 2) app.nav.openDishLocation(2)
		await act(async () => app.flushBack())
		if (nextId === 1) {
			await act(async () => {
				history.replaceState(marker, '', location.href)
				app.window.dispatchEvent(new Event('popstate'))
			})
		}
		assert.equal(app.nav.getDishLocationId(), nextId)
		assert.equal(app.sheet.open, false)
		await frames.tick()
		assert.equal(app.sheet.instance, original.instance)
		assert.equal(app.sheet.open, false)
		assert.equal(app.requests.length, 0)
		await frames.tick()
		assert.notEqual(app.sheet.instance, original.instance)
		assert.equal(app.sheet.open, true)
		assert.equal(app.sheet.dish.id, nextId)
		assert.equal(app.sheet.request.status, 'loading')
		assert.deepEqual(app.requests.map(request => request.url), [`/api/dishes/${nextId}`])
		const replacement = app.sheet
		await act(() => original.onExited())
		assert.equal(app.sheet.instance, replacement.instance)
		assert.equal(app.sheet.open, true)
	})
}

test('a completed exit unmounts the old sheet even if the next opening is canceled', async t => {
	const frames = manualFrames()
	const app = await mount(t, undefined, frames)
	await frames.tick()
	await frames.tick()
	await act(() => app.nav.openDishLocation(2))
	assert.equal(app.sheet.dish.id, 1)
	assert.equal(app.sheet.open, false)
	await frames.tick()
	// A reduced-motion exit can finish before the next sheet mounts.
	await act(() => app.sheet.onExited())
	app.nav.closeDishLocation()
	await act(() => app.flushBack())
	await frames.tick()
	assert.equal(app.nav.getDishLocationId(), null)
	assert.equal(app.sheet, undefined)
	assert.deepEqual(app.requests.map(request => request.url), ['/api/dishes/1'])
	assert.equal(app.requests[0].signal.aborted, true)
})

test('server error retries only fresh details once per attempt without remounting', async t => {
	const server = Promise.withResolvers()
	const app = await mount(t, server.promise)
	const { instance } = app.sheet
	assert.equal(app.sheet.request.status, 'loading')
	await act(async () => server.resolve({ status: 'error' }))
	assert.equal(app.requests.length, 0)
	assert.equal(app.sheet.request.status, 'error')
	assert.equal(app.sheet.dish, app.dishes[0])
	assert.equal(app.sheet.category, 'Menu')
	const retry = app.sheet.onRetry
	await act(() => { retry(); retry() })
	assert.equal(app.sheet.request.status, 'loading')
	assert.equal(app.requests.length, 1)
	assert.equal(app.requests[0].url, '/api/dishes/1')
	assert.equal(app.requests[0].cache, 'no-store')
	await act(async () => app.requests[0].reject(new Error('offline')))
	assert.equal(app.sheet.request.status, 'error')
	await act(() => { retry(); app.sheet.onRetry() })
	assert.equal(app.requests.length, 2)
	const details = { id: 1, description: null, ingredients: [], allergens: [] }
	await act(async () => app.requests[1].resolve(Response.json(details)))
	assert.deepEqual(app.sheet.request, { status: 'success', details })
	assert.equal(app.sheet.instance, instance)
	assert.equal(app.window.history.length, 2)
})

test('a late 404 cannot dismiss another dish or a reopened session of the same dish', async t => {
	const app = await mount(t)
	await act(async () => app.nav.openDishLocation(2))
	assert.ok(app.requests[0].signal.aborted)
	await act(async () => app.requests[0].resolve(new Response(null, { status: 404 })))
	assert.equal(app.nav.getDishLocationId(), 2)
	assert.equal(app.pendingBack, false)
	const oldSheet = app.sheet
	await act(async () => { oldSheet.onDismiss(); app.flushBack(); app.nav.openDishLocation(2) })
	assert.ok(app.requests[1].signal.aborted)
	assert.notEqual(app.sheet.instance, oldSheet.instance)
	await act(async () => app.requests[1].resolve(new Response(null, { status: 404 })))
	assert.equal(app.pendingBack, false)
	await act(async () => app.requests[2].resolve(new Response(null, { status: 404 })))
	assert.equal(app.sheet.request.status, 'loading')
	await act(async () => app.flushBack())
	assert.equal(app.window.location.href, app.base)
	assert.equal(app.sheet.open, false)
	assert.equal(app.requests.length, 3)
})

test('unavailable during pending Back does not cancel the next selection', async t => {
	const app = await mount(t)
	app.sheet.onDismiss()
	app.nav.openDishLocation(2)
	await act(async () => app.requests[0].resolve(new Response(null, { status: 404 })))
	await act(async () => app.flushBack())
	assert.equal(app.nav.getDishLocationId(), 2)
	assert.equal(app.sheet.dish, app.dishes[1])
	assert.equal(app.requests[1].url, '/api/dishes/2')
})

test('a direct unavailable result closes via History without a client fetch', async t => {
	const app = await mount(t, Promise.resolve({ status: 'unavailable' }))
	assert.equal(app.sheet.request.status, 'loading')
	await act(async () => app.flushBack())
	assert.equal(app.window.location.href, app.base)
	assert.equal(app.requests.length, 0)
	assert.equal(app.sheet.open, false)
	await act(() => app.sheet.onExited())
	assert.equal(app.sheet, undefined)
})

test('live URL overrides a stale store before navigation is synchronized', async t => {
	const app = await mount(t)
	app.window.location.searchParams.set('item', '2')
	await act(async () => app.requests[0].resolve(new Response(null, { status: 404 })))
	assert.equal(app.pendingBack, false)
	assert.equal(app.nav.getDishLocationId(), 2)
})

test('dismiss from an old sheet cannot close or cancel the latest selection', async t => {
	const app = await mount(t)
	const old = app.sheet
	await act(async () => {
		app.nav.openDishLocation(2)
		old.onDismiss()
	})
	assert.equal(app.nav.getDishLocationId(), 2)
	assert.equal(app.pendingBack, false)

	const current = app.sheet
	await act(async () => {
		current.onDismiss()
		app.nav.openDishLocation(1)
		current.onDismiss()
		app.flushBack()
	})
	assert.equal(app.nav.getDishLocationId(), 1)
	assert.equal(app.sheet.dish, app.dishes[0])
})
