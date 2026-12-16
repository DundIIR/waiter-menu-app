const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { compileFunction } = require('node:vm')
const ts = require('typescript')
const { act, createElement, StrictMode } = require('react')
const { createRoot } = require('react-dom/client')
const { renderToStaticMarkup } = require('react-dom/server')

function load(file, globals, mocks = {}) {
	const code = ts.transpileModule(readFileSync('src/modules/catalog/' + file, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
	}).outputText
	const exports = {}
	compileFunction(code, ['require', 'exports', ...Object.keys(globals)], { filename: file })(
		name => mocks[name] ?? require(name), exports, ...Object.values(globals),
	)
	return exports
}

function page(decode = async () => {}) {
	const window = new EventTarget()
	const frames = new Set()
	const requests = []
	const revoked = []
	let created = 0
	const resource = load('gikaResource.ts', {
		window,
		requestAnimationFrame(callback) { frames.add(callback); return callback },
		cancelAnimationFrame: callback => frames.delete(callback),
		fetch(url, options) {
			const deferred = Promise.withResolvers()
			requests.push({ url, ...options, ...deferred })
			return deferred.promise
		},
		URL: { createObjectURL: () => 'blob:gika-' + ++created, revokeObjectURL: url => revoked.push(url) },
		Image: class { decode() { return decode(this.src) } },
	})
	return {
		...resource, window, requests, revoked,
		...load('components/gikaIllustration.tsx', {}, { '../gikaResource': resource }),
		frame() {
			for (const callback of [...frames]) {
				frames.delete(callback)
				callback()
			}
		},
		hide(persisted) { window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted })) },
	}
}

const webp = () => new Response('mock webp', { headers: { 'Content-Type': 'image/webp' } })

test('no fetch on server or first frame; cancelled effects and repeated warmups do not duplicate work', async () => {
	const app = page()
	assert.equal(renderToStaticMarkup(createElement(app.GikaWarmup)), '')
	const markup = renderToStaticMarkup(createElement(app.GikaIllustration, { size: 260 }))
	assert.match(markup, /width:260px/)
	assert.doesNotMatch(markup, /<img|gika\.webp/)
	const cancel = app.scheduleGikaWarmup()
	app.frame()
	cancel()
	app.frame()
	app.scheduleGikaWarmup()
	app.scheduleGikaWarmup()
	app.frame()
	assert.equal(app.requests.length, 0)
	app.frame()
	assert.equal(app.requests.length, 1)
	assert.equal(app.requests[0].url, '/catalog/gika.webp')
	assert.equal(app.requests[0].priority, 'low')
	const first = app.loadGika()
	assert.equal(app.loadGika(), first)
	app.requests[0].resolve(webp())
	assert.equal(await first, 'blob:gika-1')
	app.hide(true)
	assert.equal(await app.loadGika(), 'blob:gika-1')
	assert.deepEqual(app.revoked, [])
	assert.equal(app.requests.length, 1)
	app.hide(false)
	assert.deepEqual(app.revoked, ['blob:gika-1'])
})

test('Strict Mode demand before warmup, unmount during fetch, reopen and rerender reuse the same resource', async t => {
	const app = page()
	const window = app.window
	const document = Object.assign(new EventTarget(), { nodeType: 9, defaultView: window })
	document.createElement = () => Object.assign(new EventTarget(), {
		nodeType: 1, tagName: 'DIV', ownerDocument: document, style: {},
		setAttribute() {}, appendChild(child) { this.child = child }, removeChild() { this.child = null },
	})
	window.document = document
	window.HTMLIFrameElement = class {}
	global.window = window
	global.IS_REACT_ACT_ENVIRONMENT = true
	const container = document.createElement()
	const root = createRoot(container)
	t.after(() => {
		act(() => root.unmount())
		app.hide(false)
		delete global.window
		delete global.IS_REACT_ACT_ENVIRONMENT
	})
	const render = size => act(async () => root.render(createElement(StrictMode, null,
		createElement(app.GikaWarmup), size ? createElement(app.GikaIllustration, { size }) : null,
	)))
	await render(180)
	assert.equal(app.requests.length, 1)
	assert.equal(container.child.style.width, '180px')
	assert.ok(!container.child.style.backgroundImage)
	await render(null)
	app.frame()
	app.frame()
	await render(260)
	await act(async () => app.requests[0].resolve(webp()))
	assert.equal(container.child.style.backgroundImage, 'url("blob:gika-1")')
	await render(260)
	await render(null)
	await render(180)
	assert.equal(container.child.style.backgroundImage, 'url("blob:gika-1")')
	assert.equal(app.requests.length, 1)
	assert.deepEqual(app.revoked, [])
})

test('failure is silent; no repeat in background, a later error can request the image again', async () => {
	for (const failure of [new Error('offline'), new Response(null, { status: 403 }), new Response('html'), webp()]) {
		let corrupt = true
		const app = page(async () => { if (corrupt) throw new Error('decode failed') })
		app.scheduleGikaWarmup()
		app.frame()
		app.frame()
		const result = app.loadGika()
		if (failure instanceof Error) app.requests[0].reject(failure)
		else app.requests[0].resolve(failure)
		assert.equal(await result, null)
		assert.equal(app.revoked.length, failure.headers?.get('content-type') === 'image/webp' ? 1 : 0)
		app.scheduleGikaWarmup()
		app.frame()
		app.frame()
		assert.equal(app.requests.length, 1)
		corrupt = false
		const retry = app.loadGika()
		app.requests[1].resolve(webp())
		assert.ok(await retry)
		app.hide(false)
	}
})

test('pagehide aborts a pending fetch and revokes an in-progress decode without publishing stale URLs', async () => {
	const decoding = Promise.withResolvers()
	const started = Promise.withResolvers()
	const app = page(url => { started.resolve(url); return decoding.promise })
	const first = app.loadGika()
	app.hide(false)
	assert.equal(app.requests[0].signal.aborted, true)
	app.requests[0].resolve(webp())
	assert.equal(await first, null)
	const second = app.loadGika()
	app.requests[1].resolve(webp())
	assert.equal(await started.promise, 'blob:gika-1')
	app.hide(false)
	assert.deepEqual(app.revoked, ['blob:gika-1'])
	decoding.resolve()
	assert.equal(await second, null)
})
