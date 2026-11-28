const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, mocks) {
	const source = fs.readFileSync(file, 'utf8')
	const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
	const module = { exports: {} }
	vm.runInThisContext('(function(require, module, exports) {' + code + '\n})')(
		name => name in mocks ? mocks[name] : require(name), module, module.exports,
	)
	return module.exports
}

const NextResponse = { json: (body, options = {}) => ({ body, status: options.status ?? 200 }) }

test('credentials authentication preserves the verified-user requirement', async () => {
	let verified = null
	const prisma = { user: { findFirst: async () => ({
		id: 1, fullName: 'Admin', email: 'admin@example.com', password: 'hash', role: 'ADMIN', verified,
	}) } }
	const { authOptions } = load('src/server/authOptions.ts', {
		'next-auth/providers/credentials': { default: options => options },
		'@/server/prisma': { prisma },
		bcrypt: { compare: async () => true },
	})
	assert.equal(authOptions.providers.length, 1)
	const authorize = authOptions.providers[0].authorize
	assert.equal(await authorize({ email: 'admin@example.com', password: 'password' }), null)
	verified = new Date()
	assert.equal((await authorize({ email: 'admin@example.com', password: 'password' })).role, 'ADMIN')
})

test('users API rejects anonymous and non-admin requests before listing or creating users', async () => {
	let session = null
	let databaseCalls = 0
	const prisma = { user: {
		findUnique: async () => ({ role: 'USER' }),
		findMany: async () => { databaseCalls++; return [] },
		create: async () => { databaseCalls++ },
	} }
	const api = load('src/app/api/users/route.ts', {
		'next/server': { NextResponse }, '@/server/prisma': { prisma },
		'@/server/getServerSession': { GetServerSession: async () => session },
	})
	assert.equal((await api.GET()).status, 401)
	assert.equal((await api.POST({ json: async () => ({}) })).status, 401)
	session = { id: '2', role: 'ADMIN' }
	assert.equal((await api.GET()).status, 403)
	assert.equal((await api.POST({ json: async () => ({}) })).status, 403)
	assert.equal(databaseCalls, 0)
})

test('users API validates input, hashes passwords and only selects safe fields', async () => {
	let createArgs
	const prisma = { user: {
		findUnique: async () => ({ role: 'ADMIN' }),
		findMany: async args => { assert.equal(args.select.password, undefined); return [] },
		create: async args => { createArgs = args; return { id: 1, email: args.data.email } },
	} }
	const api = load('src/app/api/users/route.ts', {
		'next/server': { NextResponse }, '@/server/prisma': { prisma },
		'@/server/getServerSession': { GetServerSession: async () => ({ id: '1' }) },
		bcrypt: { hash: async value => 'hashed:' + value },
	})
	assert.equal((await api.GET()).status, 200)
	const input = { fullName: 'User', email: 'user@example.com', password: 'password123' }
	assert.equal((await api.POST({ json: async () => ({ ...input, role: 'ADMIN' }) })).status, 400)
	const result = await api.POST({ json: async () => input })
	assert.equal(result.status, 201)
	assert.equal(createArgs.data.password, 'hashed:password123')
	assert.equal(createArgs.data.role, undefined)
	assert.equal(createArgs.select.password, undefined)
	assert.equal(result.body.password, undefined)
})
