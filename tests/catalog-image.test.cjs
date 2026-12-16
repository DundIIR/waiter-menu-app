const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { compileFunction } = require('node:vm')
const ts = require('typescript')
const { act, createElement, StrictMode } = require('react')
const { createRoot } = require('react-dom/client')
const { renderToStaticMarkup } = require('react-dom/server')

function load(name, mocks = {}) {
	const file = 'src/modules/catalog/components/' + name + '.tsx'
	const code = ts.transpileModule(readFileSync(file, 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
	}).outputText
	const component = {}
	compileFunction(code, ['require', 'exports'], { filename: file })(key => mocks[key] ?? require(key), component)
	return component
}

const { CatalogImage } = load('catalogImage')
const dish = '/catalog/dish-placeholder.webp'
const ingredient = '/catalog/ingredient-placeholder.webp'

// Real React commits and events; the in-memory DOM never fetches a resource.
function mount(t, completed = {}) {
	const window = new EventTarget()
	const document = Object.assign(new EventTarget(), { nodeType: 9, defaultView: window })
	const images = []
	document.createElement = tag => {
		const node = Object.assign(new EventTarget(), {
			nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: document, style: {}, attributes: {},
			setAttribute(key, value) { this.attributes[key] = String(value) },
			removeAttribute(key) { delete this.attributes[key] },
			appendChild(child) { this.child = child; child.parentNode = this },
			removeChild(child) { this.child = null; child.parentNode = null },
		})
		if (tag === 'img') {
			images.push(node)
			Object.defineProperty(node, 'src', {
				set(value) {
					this.attributes.src = value
					this.complete = Object.hasOwn(completed, value)
					this.naturalWidth = completed[value] ?? 0
				},
				get() { return this.attributes.src },
			})
		}
		return node
	}
	window.document = document
	window.HTMLIFrameElement = class {}
	global.window = window
	global.IS_REACT_ACT_ENVIRONMENT = true
	const container = document.createElement('div')
	const root = createRoot(container)
	t.after(() => {
		act(() => root.unmount())
		delete global.window
		delete global.IS_REACT_ACT_ENVIRONMENT
	})
	return {
		images, container,
		render(props) {
			act(() => root.render(createElement(StrictMode, null, createElement(CatalogImage, props))))
			return container.child
		},
		fire(type, image = container.child) {
			act(() => { image.dispatchEvent(new Event(type)) })
			return container.child
		},
	}
}

test('SSR hides unresolved photos, skips blank sources and only renders the requested resource', () => {
	const markup = props => renderToStaticMarkup(createElement(CatalogImage, { alt: '', ...props }))
	const html = markup({ src: ' /photo ', placeholder: 'dish' })
	assert.match(html, /src="\/photo"/)
	assert.match(html, /visibility:hidden/)
	assert.doesNotMatch(html, /placeholder/)
	for (const src of [null, undefined, ' ', ingredient]) {
		assert.ok(markup({ src, placeholder: 'ingredient' }).includes('src="' + ingredient + '"'))
	}
})

test('dish photo fails once, placeholder fails once, blank slot survives rerender', t => {
	const app = mount(t)
	const props = { src: '/dish', placeholder: 'dish', alt: 'Dish', className: 'h-[82px]' }
	const photo = app.render(props)
	assert.equal(photo.attributes.alt, 'Dish')
	const backup = app.fire('error')
	assert.equal(backup.src, dish)
	assert.equal(backup.attributes.alt, '')
	assert.equal(backup.style.visibility, 'hidden')
	const empty = app.fire('error')
	assert.equal(empty.tagName, 'SPAN')
	assert.equal(empty.attributes.class, props.className)
	assert.equal(empty.attributes['aria-hidden'], 'true')
	assert.equal(app.render(props), empty)
	assert.deepEqual(app.images.map(image => image.src), ['/dish', dish])
})

test('ingredient fallback loads; A to B to A starts fresh and ignores old image events', t => {
	const app = mount(t)
	const props = { src: '/a', placeholder: 'ingredient', alt: '', width: 70, height: 70 }
	const photo = app.render(props)
	const backup = app.fire('error')
	assert.equal(backup.src, ingredient)
	assert.equal(backup.attributes.width, '70')
	assert.equal(app.fire('load').style.visibility, '')
	const next = app.render({ ...props, src: '/b' })
	assert.equal(next.src, '/b')
	assert.equal(app.fire('error', backup), next)
	const fresh = app.render(props)
	assert.notEqual(fresh, photo)
	assert.equal(fresh.src, '/a')
	assert.equal(app.fire('error', photo), fresh)
	assert.equal(app.fire('load').style.visibility, '')
})

test('a placeholder used directly never retries itself; completed images are checked at mount', t => {
	const app = mount(t, { [ingredient]: 0, '/cached': 96, '/broken': 0, [dish]: 320 })
	assert.equal(app.render({ src: ingredient, placeholder: 'ingredient', alt: '' }).tagName, 'SPAN')
	assert.equal(app.render({ src: '/cached', alt: '' }).style.visibility, '')
	const loaded = app.render({ src: '/broken', placeholder: 'dish', alt: 'Dish' })
	assert.equal(loaded.src, dish)
	assert.equal(loaded.style.visibility, '')
	assert.deepEqual(app.images.map(image => image.src), [ingredient, '/cached', '/broken', dish])
})

test('Dato and Tati failures keep their square slots without another source', t => {
	const app = mount(t)
	const mocks = {
		'./catalogImage': { CatalogImage },
		'@/components/ui/state-screen': { StateScreen: () => null },
		'next/navigation': { useRouter: () => ({}) },
	}
	const { CatalogEmpty } = load('catalogEmpty', mocks)
	const { NotFoundState } = load('notFoundState', mocks)
	for (const [screen, name, size] of [[CatalogEmpty, 'dato', 280], [NotFoundState, 'tati', 260]]) {
		const { illustration } = screen().props.children.props
		assert.equal(illustration.type, CatalogImage)
		assert.equal(app.render(illustration.props).src, `/catalog/${name}.webp`)
		const empty = app.fire('error')
		assert.equal(empty.tagName, 'SPAN')
		assert.ok(empty.attributes.class.includes('aspect-square'))
		assert.ok(empty.attributes.class.includes(`w-[${size}px]`))
		assert.ok(empty.attributes.class.includes('max-w-full'))
		assert.equal(empty.style.display, 'block')
	}
	assert.equal(app.images.length, 2)
})
