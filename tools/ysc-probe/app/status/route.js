export const dynamic = 'force-dynamic'
export function GET() {
  return Response.json({ code: 'probe-conflict' }, {
    status: 409, headers: { 'X-Probe-Route': 'status', 'Cache-Control': 'no-store' },
  })
}
