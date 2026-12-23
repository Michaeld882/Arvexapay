import { afterEach, describe, expect, test } from 'bun:test'
import { cleanup, render } from '@testing-library/react'
import { connect, disconnect } from 'wagmi/actions'
import type { Address } from 'viem'
import App from '../src/App'
import { ARC_CHAIN_ID } from '../src/chain'
import { config } from '../src/config'
import { PAGE_LOADERS } from '../src/lib/pages'
import { Providers } from '../src/providers'
import { installMockWallet } from './mockWallet'

/**
 * Walks every registered screen with a connected wallet and checks the things that break for real people:
 * a control with no name (unusable with a screen reader or voice control), an input with no label, an internal link
 * that goes nowhere, a React error, and a vault leftover. It is a structural audit, not a visual one.
 */

const ACCOUNT = '0x2222222222222222222222222222222222222222' as Address
const PAGES = Object.keys(PAGE_LOADERS).filter((path) => path !== '/pay')
const KNOWN = new Set([...Object.keys(PAGE_LOADERS), '/racing'])

afterEach(async () => {
  cleanup()
  if (config.state.status === 'connected') await disconnect(config)
  delete (window as unknown as { ethereum?: unknown }).ethereum
  window.localStorage.clear()
})

const nameOf = (el: Element): string => {
  const label = el.getAttribute('aria-label')?.trim()
  if (label) return label
  const labelledBy = el.getAttribute('aria-labelledby')
  if (labelledBy) {
    const text = labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim()
    if (text) return text
  }
  const text = el.textContent?.trim()
  if (text) return text
  if (el.getAttribute('title')?.trim()) return el.getAttribute('title') as string
  // An icon-only control often holds an svg with a title or an img with alt.
  return el.querySelector('title, img[alt]')?.textContent?.trim() || el.querySelector('img[alt]')?.getAttribute('alt')?.trim() || ''
}

const hasLabel = (input: Element): boolean => {
  if (input.getAttribute('aria-label')?.trim() || input.getAttribute('aria-labelledby')) return true
  const id = input.getAttribute('id')
  if (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) return true
  if (input.closest('label')) return true
  return Boolean(input.getAttribute('placeholder')?.trim() || input.getAttribute('title')?.trim())
}

describe('every screen, structurally', () => {
  for (const path of PAGES) {
    test(`${path} renders with named controls, labelled inputs, working links and no React errors`, async () => {
      const errors: string[] = []
      const realError = console.error
      console.error = (...args: unknown[]) => {
        const text = args.map(String).join(' ')
        if (!/not wrapped in act|Not implemented|navigation/i.test(text)) errors.push(text.slice(0, 200))
      }
      try {
        window.history.pushState({}, '', path)
        installMockWallet(ACCOUNT, ARC_CHAIN_ID)
        await connect(config, { connector: config.connectors[0] })
        render(
          <Providers>
            <App />
          </Providers>,
        )
        // Give the screen time to load its code and show its first state. Data may still be loading, which is fine.
        await new Promise((resolve) => setTimeout(resolve, 1_800))

        // The dashboard opens on the balance card instead of a title.
        if (path === '/') expect(document.querySelector('[data-testid="hero-balance"]'), 'the balance card').toBeTruthy()
        else expect(document.querySelector('h1'), 'a page title').toBeTruthy()
        const unnamedButtons = [...document.querySelectorAll('button, [role="button"]')].filter((el) => !nameOf(el)).map((el) => el.outerHTML.slice(0, 120))
        expect(unnamedButtons, 'buttons with no accessible name').toEqual([])
        const unnamedLinks = [...document.querySelectorAll('a')].filter((el) => !nameOf(el)).map((el) => el.outerHTML.slice(0, 120))
        expect(unnamedLinks, 'links with no accessible name').toEqual([])
        const unlabelled = [...document.querySelectorAll('input:not([type="hidden"]), textarea, select')].filter((el) => !hasLabel(el)).map((el) => el.outerHTML.slice(0, 120))
        expect(unlabelled, 'inputs with no label').toEqual([])
        const badLinks = [...document.querySelectorAll('a[href^="/"]')]
          .map((el) => (el.getAttribute('href') as string).split(/[?#]/)[0].replace(/\/+$/, '') || '/')
          .filter((target) => !KNOWN.has(target))
        expect(badLinks, 'internal links to a screen that does not exist').toEqual([])
        const external = [...document.querySelectorAll('a[target="_blank"]')].filter((el) => !/noopener/.test(el.getAttribute('rel') ?? ''))
        expect(external.map((el) => el.outerHTML.slice(0, 100)), 'new-tab links without noopener').toEqual([])
        const ids = [...document.querySelectorAll('[id]')].map((el) => el.id)
        expect(ids.filter((id, index) => ids.indexOf(id) !== index), 'duplicate ids').toEqual([])
        expect(document.body.textContent ?? '').not.toMatch(/Contract not configured|Top Up vault|Cash Out from|Review top up|Review cash out/)
        expect(errors, 'React or console errors').toEqual([])
      } finally {
        console.error = realError
      }
    }, 40_000)
  }
})
