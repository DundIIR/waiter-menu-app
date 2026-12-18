import { randomBytes } from 'node:crypto'
import { Suspense } from 'react'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const nonceKey = Symbol.for('waiter.ysc.probe.syntheticNonce')
const processNonce = globalThis[nonceKey] ??= randomBytes(8).toString('hex')

async function Delayed() {
  await new Promise(resolve => setTimeout(resolve, 3000))
  return <span id="probe-data">DATA: 3 second task completed.</span>
}

export default function Page() {
  return <main>
    <h1>Waiter transport probe</h1>
    <Suspense fallback={<span id="probe-shell">SHELL: waiting for data...
      <span id="probe-instance" data-nonce={processNonce} data-uptime-ms={Math.floor(process.uptime() * 1000)} />
    </span>}>
      <Delayed />
    </Suspense>
    <h2>Browser cookie jar (return here after each step)</h2>
    <form method="post" action="./session?op=set"><button>Create synthetic cookies</button></form>
    <a href="./session">Read synthetic session</a>
    <form method="post" action="./session?op=clear"><button>Clear synthetic cookies</button></form>
  </main>
}
