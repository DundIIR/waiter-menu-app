export const dynamic = 'force-dynamic'
export function GET() {
  // Relative Location also works when the upstream invocation URL has a path prefix.
  return new Response(null, {
    status: 307, headers: { Location: './session', 'Cache-Control': 'no-store' },
  })
}
