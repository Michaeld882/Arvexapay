import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button, Card } from '@/components/ui'
import { navigate } from '@/lib/router'

interface Props {
  children: ReactNode
  /** Changing this clears an earlier error, so moving to another screen gives that screen a fresh start. */
  resetKey?: string
}

interface State {
  error: Error | null
}

/**
 * Keeps one broken screen from blanking the whole app. The menu keeps working, nothing is sent or signed by this
 * component, and the technical message sits behind a disclosure for anyone who needs to report it.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('A screen crashed:', error.message, info.componentStack?.split('\n').slice(0, 3).join(' | '))
  }

  componentDidUpdate(previous: Props): void {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <Card role="alert" className="space-y-3">
        <h2 className="display text-lg font-semibold">This screen hit a problem</h2>
        <p className="text-sm text-muted">Nothing was sent or signed. Your funds are not affected. Try the screen again, or go back to the Dashboard.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => this.setState({ error: null })}>Try again</Button>
          <Button variant="secondary" onClick={() => navigate('/')}>
            Go to Dashboard
          </Button>
        </div>
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none font-semibold">Technical details</summary>
          <p className="mono mt-1.5 [overflow-wrap:anywhere]">{error.message}</p>
        </details>
      </Card>
    )
  }
}
