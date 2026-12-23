import { Suspense, lazy, useDeferredValue, useEffect, type ComponentType, type LazyExoticComponent } from 'react'
import { Layout } from '@/components/Layout'
import { BackButton, Button, Card, PageHeader, Skeleton, cx } from '@/components/ui'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Onboarding } from '@/components/onboarding/Onboarding'
import { useAppGate } from '@/lib/onboarding'
import { LogoMark } from '@/components/Logo'
import { PAGE_LOADERS, warmAllPages } from '@/lib/pages'
import { ensureBackStack, navigate, replaceRoute, useRoute } from '@/lib/router'

const PAGES: Record<string, LazyExoticComponent<ComponentType>> = Object.fromEntries(Object.entries(PAGE_LOADERS).map(([path, load]) => [path, lazy(load)]))
const Pay = PAGES['/pay']
/** Arc Street Racing is a separate full-screen game. It is not a wallet screen, so it is kept out of the page list and never preloaded. */
const RacingGame = lazy(() => import('@/game/ui/GameApp'))

/** Shown only while a screen's code is still downloading: the Back button works at once, and the layout is already in place. */
function PageFallback({ route }: { route: string }) {
  return (
    <div aria-busy className="space-y-4">
      {route !== '/' && <BackButton />}
      <Skeleton className="h-8 w-48" />
      <Card className="space-y-3">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-24 w-full" />
      </Card>
    </div>
  )
}

function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" subtitle="That address does not match any Arvexa page." />
      <Card>
        <Button onClick={() => navigate('/')}>Go to Dashboard</Button>
      </Card>
    </>
  )
}

/** Screens that no longer exist, and where an old bookmark or link now goes. */
const MOVED_ROUTES: Record<string, string> = { '/deposit': '/receive', '/withdraw': '/send' }

function MainApp() {
  const live = useRoute()
  const movedTo = MOVED_ROUTES[live]
  // The screen you tapped is highlighted at once. The page itself switches as soon as its code is ready, and until
  // then the previous page stays on screen (dimmed, with a progress line) instead of dropping to a loading screen.
  const route = useDeferredValue(live)
  const switching = live !== route
  const Page = PAGES[route]

  useEffect(() => {
    if (movedTo) replaceRoute(movedTo)
  }, [movedTo])

  useEffect(() => {
    ensureBackStack()
    warmAllPages()
  }, [])

  if (movedTo) return null

  return (
    <Layout>
      {switching && <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden"><div className="progress-bar h-full w-2/5 rounded-full bg-accent" /></div>}
      <div key={route} className={cx('page-in', switching && 'page-switching')}>
        <ErrorBoundary resetKey={route}>
          {Page ? (
            <Suspense fallback={<PageFallback route={route} />}>
              <Page />
            </Suspense>
          ) : (
            <NotFound />
          )}
        </ErrorBoundary>
      </div>
    </Layout>
  )
}

/**
 * One intro screen before a wallet is connected, with the Connect Wallet button on it. Connecting opens the existing
 * wallet modal; once a wallet is connected the existing app shows, with no screen in between.
 */
/** A payment link opened with no wallet connected: show the payment first, with its own Connect button. */
function PublicPay() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-xl items-center gap-2.5 px-4">
          <LogoMark size={28} />
          <span className="display text-lg font-semibold tracking-[-0.02em]">Arvexa</span>
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 py-6">
        <ErrorBoundary>
          <Suspense fallback={<PageFallback route="/pay" />}>
            <Pay />
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  )
}

export default function App() {
  const gate = useAppGate()
  const route = useRoute()
  if (route === '/racing') {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div role="status" className="fixed inset-0 z-[100] flex items-center justify-center bg-[#06141c] text-sm font-semibold text-white/70">Loading Arc Street Racing…</div>}>
          <RacingGame />
        </Suspense>
      </ErrorBoundary>
    )
  }
  // No exit animation and no loading screen between the intro and the app: the shell is on screen the moment the
  // wallet is connected, and each section then fills in on its own as its data arrives.
  if (gate === 'intro' && route === '/pay') return <PublicPay key="pay" />
  if (gate === 'intro') return <Onboarding key="intro" />
  return <MainApp key="app" />
}
