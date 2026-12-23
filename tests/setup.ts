/**
 * Test environment: a DOM (happy-dom) for component tests. The real network fetch is kept,
 * so reads in tests hit the real Arc Mainnet RPC. No transaction is ever signed or sent.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'

// Your retired vault address may live in .env for the running app (past vault records, and refusing sends to it). The
// tests cover the app without it, so it is cleared for the test process only.
process.env.VITE_ARVEXA_CONTRACT_ADDRESS = ''

const nativeFetch = globalThis.fetch
GlobalRegistrator.register({ url: 'http://localhost:5173/', width: 390, height: 844 })
globalThis.fetch = nativeFetch
window.fetch = nativeFetch

// happy-dom cannot cancel Web Animations cleanly; let framer-motion use its JS animator in tests.
delete (Element.prototype as { animate?: unknown }).animate
