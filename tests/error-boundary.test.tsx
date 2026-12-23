import { describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { ErrorBoundary } from '../src/components/ErrorBoundary'

function Boom({ explode }: { explode: boolean }) {
  if (explode) throw new Error('page exploded')
  return <p>fine</p>
}

describe('error boundary', () => {
  test('a screen that throws shows a recovery card instead of a blank app, and Try again recovers when the cause is gone', () => {
    const realError = console.error
    console.error = () => undefined
    try {
      function Harness() {
        const [explode, setExplode] = useState(true)
        return (
          <>
            <button onClick={() => setExplode(false)}>fix</button>
            <ErrorBoundary>
              <Boom explode={explode} />
            </ErrorBoundary>
          </>
        )
      }
      render(<Harness />)
      expect(screen.getByRole('alert').textContent).toContain('This screen hit a problem')
      expect(screen.getByText('page exploded')).toBeTruthy()
      fireEvent.click(screen.getByText('fix'))
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      expect(screen.getByText('fine')).toBeTruthy()
    } finally {
      console.error = realError
      cleanup()
    }
  })

  test('moving to another screen clears the error', () => {
    const realError = console.error
    console.error = () => undefined
    try {
      const view = render(
        <ErrorBoundary resetKey="/a">
          <Boom explode />
        </ErrorBoundary>,
      )
      expect(screen.getByRole('alert')).toBeTruthy()
      view.rerender(
        <ErrorBoundary resetKey="/b">
          <Boom explode={false} />
        </ErrorBoundary>,
      )
      expect(screen.getByText('fine')).toBeTruthy()
    } finally {
      console.error = realError
      cleanup()
    }
  })
})
