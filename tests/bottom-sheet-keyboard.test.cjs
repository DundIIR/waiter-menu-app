const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { compileFunction } = require('node:vm')
const ts = require('typescript')
const { act, createElement } = require('react')
const { createRoot } = require('react-dom/client')

// Run the actual sheet effects without a browser. Only the scrollport needs geometry.
function mount(t) {
	const window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, matchMedia: () => ({ matches: false }) })
	const document = Object.assign(new EventTarget(), { nodeType: 9, defaultView: window })
	const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument: document })
	class Element extends EventTarget {
		constructor(tag, inside = false) { super(); this.tag = tag; this.inside = inside; this.isConnected = true }
		closest(selector) {
			if (selector === '[inert]') return this.inert ? this : null
			return selector.split(/,\s*/).includes(this.tag) ? this : null
		}
		focus(options) { this.focusOptions = options; document.activeElement = this }
	}
	const port = Object.assign(new EventTarget(), { scrollHeight: 900, clientHeight: 500, scrollTop: 0, contains: target => target.inside })
	const trigger = new Element('button')
	const handle = new Element('button')
	const panel = { contains: target => target === handle || port.contains(target) }
	let content
	document.body = new Element('body')
	document.activeElement = trigger
	document.querySelector = selector => selector === '[data-bottom-sheet]' && content ? panel : null
	const jsx = (type, props) => {
		if (props.className === 'scrollport') props.ref.current = port
		if (props.className === 'handle') props.ref.current = handle
		if ('data-bottom-sheet' in props) { props.ref.current = panel; content = props }
		return null
	}
	const mocks = {
		'@radix-ui/react-dialog': {},
		'./bottom-sheet.module.css': { default: { scrollport: 'scrollport', handle: 'handle' } },
		'react/jsx-runtime': { jsx, jsxs: jsx },
	}
	const code = ts.transpileModule(readFileSync('src/components/ui/bottom-sheet.tsx', 'utf8'), {
		compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
	}).outputText
	const exports = {}
	compileFunction(code, ['require', 'exports', 'document', 'window', 'Node', 'Element', 'HTMLElement', 'requestAnimationFrame', 'cancelAnimationFrame'])(
		name => mocks[name] ?? require(name), exports, document, window, Element, Element, Element, () => 1, () => {},
	)
	global.window = window
	global.IS_REACT_ACT_ENVIRONMENT = true
	const root = createRoot(container)
	t.after(() => {
		act(() => root.unmount())
		delete global.window
		delete global.IS_REACT_ACT_ENVIRONMENT
	})
	const render = (open, scrollLocked = false) => act(() => root.render(createElement(exports.BottomSheet, { open, scrollLocked })))
	render(true)
	return {
		port, render, Element, trigger, handle, document,
		get content() { return content },
		unmount() { act(() => root.render(null)); content = null },
		blocked(key, target, modifiers = {}) {
			document.activeElement = target
			const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ...modifiers })
			Object.defineProperty(event, 'target', { value: target })
			document.dispatchEvent(event)
			return event.defaultPrevented
		},
	}
}

test('sheet guards document keys through exit, preserving controls and removing the guard on unmount', t => {
	const { blocked, render, unmount, Element, handle } = mount(t)
	const background = new Element('main')
	for (const key of ['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']) {
		assert.ok(blocked(key, handle), key)
		assert.ok(blocked(key, background), key)
	}
	for (const shiftKey of [true, false]) {
		assert.ok(blocked(' ', background, { shiftKey }))
		assert.ok(!blocked(' ', handle, { shiftKey }))
	}
	for (const key of ['Escape', 'Tab', 'Enter', 'ArrowLeft', 'ArrowRight']) assert.ok(!blocked(key, handle))
	for (const tag of ['input', 'textarea', 'select']) assert.ok(!blocked('Home', new Element(tag)))
	assert.ok(!blocked('End', Object.assign(new Element('div'), { isContentEditable: true })))
	for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'isComposing']) {
		assert.ok(!blocked('End', handle, { [modifier]: true }))
	}
	render(false)
	assert.ok(blocked('PageDown', handle))
	unmount()
	assert.ok(!blocked('PageDown', background))
})

test('Tab recovers lost focus after retry or an inert close button without moving valid focus', t => {
	const { blocked, render, Element, document, handle } = mount(t)
	const retry = new Element('button', true)
	assert.ok(!blocked('Tab', retry))
	assert.equal(document.activeElement, retry)
	render(true, true)
	assert.ok(blocked('Tab', document.body))
	assert.equal(document.activeElement, handle)
	assert.deepEqual(handle.focusOptions, { preventScroll: true })
	render(true)
	const close = Object.assign(new Element('button', true), { inert: true })
	assert.ok(blocked('Tab', close, { shiftKey: true }))
	assert.equal(document.activeElement, handle)
	assert.ok(!blocked('Tab', handle, { shiftKey: true }))
	assert.ok(!blocked('Tab', document.body, { ctrlKey: true }))
	assert.equal(document.activeElement, document.body)
})

test('close returns focus to the trigger unless a replacement panel has mounted', t => {
	const sheet = mount(t)
	const { trigger, handle, document, render, unmount } = sheet
	const close = sheet.content.onCloseAutoFocus
	sheet.content.onOpenAutoFocus(new Event('open', { cancelable: true }))
	assert.equal(document.activeElement, handle)
	unmount()
	close(new Event('close', { cancelable: true }))
	assert.equal(document.activeElement, trigger)
	assert.deepEqual(trigger.focusOptions, { preventScroll: true })

	render(true)
	const staleClose = sheet.content.onCloseAutoFocus
	unmount()
	render(true)
	sheet.content.onOpenAutoFocus(new Event('open', { cancelable: true }))
	const event = new Event('close', { cancelable: true })
	staleClose(event)
	assert.ok(event.defaultPrevented)
	assert.equal(document.activeElement, handle)
})

test('scrolling keys stay native within the sheet range except while loading', t => {
	const { port, blocked, render, Element } = mount(t)
	const target = new Element('div', true)
	assert.ok(blocked('PageUp', target))
	assert.ok(blocked(' ', target, { shiftKey: true }))
	assert.ok(!blocked(' ', target))
	port.scrollTop = 200
	assert.ok(!blocked('ArrowDown', target))
	assert.ok(!blocked('ArrowUp', target))
	render(true, true)
	assert.ok(blocked('PageDown', target))
	assert.ok(blocked('PageUp', target))
	assert.ok(!blocked(' ', new Element('button', true)))
	render(true)
	port.scrollTop = 400
	assert.ok(blocked('End', target))
	assert.ok(!blocked('Home', target))
	port.scrollHeight = port.clientHeight
	port.scrollTop = 0
	assert.ok(blocked('ArrowDown', target))
})
