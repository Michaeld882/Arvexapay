/**
 * Test environment: a DOM (happy-dom) for component tests. The real network fetch is kept,
 * so reads in tests hit the real Arc Mainnet RPC. No transaction is ever signed or sent.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'

// The tests cover the app with no vault contract configured. Your deployed address lives in .env for the running app
// and must not change what the tests expect, so it is cleared for the test process only.
process.env.VITE_ARVEXA_CONTRACT_ADDRESS = ''

const nativeFetch = globalThis.fetch
GlobalRegistrator.register({ url: 'http://localhost:5173/', width: 390, height: 844 })
globalThis.fetch = nativeFetch
window.fetch = nativeFetch

// happy-dom cannot cancel Web Animations cleanly; let framer-motion use its JS animator in tests.
delete (Element.prototype as { animate?: unknown }).animate
