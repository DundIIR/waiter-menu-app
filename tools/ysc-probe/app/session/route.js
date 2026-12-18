import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
const probes = [
  { key: 'waiter_transport_probe', field: 'session' },
  { key: 'waiter_transport_probe_aux', field: 'sessionAux' },
]
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const headers = { 'Cache-Control': 'private, no-store', 'X-Probe-Route': 'session' }

export function GET(request) {
  // Reflect only our independently minted diagnostic identifiers; they are not credentials.
  const entries = probes.map(({ key, field }) => {
    const value = request.cookies.get(key)?.value
    return [field, uuid.test(value || '') ? value : null]
  })
  return NextResponse.json(Object.fromEntries(entries), { headers })
}

export function POST(request) {
  const operation = request.nextUrl.searchParams.get('op')
  if (operation !== 'set' && operation !== 'clear') {
    return NextResponse.json({ error: 'unsupported operation' }, { status: 400, headers })
  }
  const setting = operation === 'set'
  const response = NextResponse.json({ operation }, { headers })
  // Emit two Set-Cookie fields. Keep both host-only, disposable, and short-lived.
  for (const { key } of probes) {
    response.cookies.set(key, setting ? randomUUID() : '', {
      path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: setting ? 120 : 0,
    })
  }
  return response
}
