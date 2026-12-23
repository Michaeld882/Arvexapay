import { useEffect, useState } from 'react'
import { Flag, Home, Play, RotateCcw, Smartphone, Trophy, Warehouse } from 'lucide-react'
import { CHECKPOINTS, TRACK_LENGTH } from '@/game/config'
import type { GameController } from '@/game/controller'
import { ArcMark, BuiltOnArc, GameButton, formatTime, km, kmh, panel } from '@/game/ui/kit'

export function Loading({ progress, label, error, onRetry }: { progress: number; label: string; error?: string; onRetry: () => void }) {
  return (
    <div role="status" aria-live="polite" className="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-gradient-to-b from-[#06141c] to-[#0b2a2e] p-6 text-center text-white">
      <ArcMark size={72} />
      <div>
        <h1 className="display text-3xl font-bold tracking-tight">ARC STREET RACING</h1>
        <p className="mt-1 text-sm text-white/60">{error ? 'Something went wrong' : 'Getting the track ready'}</p>
      </div>
      {error ? (
        <div className="max-w-sm space-y-4">
          <p className="text-sm text-amber-200">{error}</p>
          <GameButton variant="primary" onClick={onRetry}>
            Try again
          </GameButton>
        </div>
      ) : (
        <div className="w-64 max-w-[80vw]">
          <div className="h-2.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label="Loading">
            <div className="h-full rounded-full bg-gradient-to-r from-[#2cf5a6] to-[#22d3ee] transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="mt-2 text-xs text-white/60">{label}</p>
        </div>
      )}
      <BuiltOnArc />
    </div>
  )
}

/** 3, 2, 1, then GO! for a moment after the race starts. */
export function Countdown({ game, elapsed }: { game: GameController; elapsed: number }) {
  const counting = game.screen === 'countdown'
  const number = Math.max(1, Math.ceil(game.countdown))
  if (!counting && elapsed > 0.8) return null
  return (
    <div aria-live="assertive" className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <p key={counting ? number : 'go'} className="display text-8xl font-bold italic text-white drop-shadow-[0_4px_24px_rgba(44,245,166,0.8)]">
        {counting ? number : 'GO!'}
      </p>
    </div>
  )
}

export function PauseMenu({ game }: { game: GameController }) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Paused" className="absolute inset-0 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className={`${panel} flex w-full max-w-xs flex-col gap-3 p-5 text-center text-white`}>
        <h2 className="display text-2xl font-bold">Paused</h2>
        <GameButton variant="primary" onClick={() => game.resume()}>
          <Play className="size-5" aria-hidden />
          Resume
        </GameButton>
        <GameButton onClick={() => game.restart()}>
          <RotateCcw className="size-5" aria-hidden />
          Restart race
        </GameButton>
        <GameButton onClick={() => game.toMenu()}>
          <Home className="size-5" aria-hidden />
          Main menu
        </GameButton>
        <BuiltOnArc className="mx-auto mt-1" />
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-black/25 p-3">
      <p className="text-[11px] uppercase tracking-widest text-white/60">{label}</p>
      <p className="display text-lg font-bold tabular-nums">{value}</p>
    </div>
  )
}

export function Result({ game }: { game: GameController }) {
  const summary = game.summary
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 450) // a short beat to see the finish
    return () => clearTimeout(timer)
  }, [])
  if (!summary || !shown) return null
  const won = summary.won
  return (
    <div role="dialog" aria-modal="true" aria-label={won ? 'You won' : 'Time is up'} className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-black/55 p-4 backdrop-blur-sm">
      <div className={`${panel} my-auto flex w-full max-w-md flex-col gap-4 p-5 text-white`}>
        <div className="text-center">
          <span className={`mx-auto mb-2 flex size-14 items-center justify-center rounded-full ${won ? 'bg-[#2cf5a6]/20 text-[#2cf5a6]' : 'bg-red-500/20 text-red-300'}`}>{won ? <Trophy className="size-8" aria-hidden /> : <Flag className="size-8" aria-hidden />}</span>
          <h2 className="display text-3xl font-bold">{won ? 'You won!' : "Time's up"}</h2>
          <p className="text-sm text-white/70">{won ? (summary.newBest ? 'A new best time!' : 'You crossed the finish line.') : `You made it ${km(summary.distance)} km of ${km(TRACK_LENGTH)} km. Checkpoints add time, so keep your speed up.`}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Race time" value={formatTime(summary.time)} />
          <Stat label="Distance" value={`${km(summary.distance)} km`} />
          <Stat label="Top speed" value={`${kmh(summary.topSpeed)} km/h`} />
          <Stat label="Checkpoints" value={`${summary.checkpoints}/${CHECKPOINTS.length}`} />
          <Stat label="Crashes" value={String(summary.crashes)} />
          <Stat label="Coins earned" value={`+${summary.coins}`} />
        </div>
        <div className="flex flex-col gap-2">
          <GameButton variant="primary" onClick={() => game.restart()}>
            <RotateCcw className="size-5" aria-hidden />
            Race again
          </GameButton>
          <div className="grid grid-cols-2 gap-2">
            <GameButton onClick={() => { game.toMenu(); game.go('garage') }}>
              <Warehouse className="size-5" aria-hidden />
              Garage
            </GameButton>
            <GameButton onClick={() => game.toMenu()}>
              <Home className="size-5" aria-hidden />
              Main menu
            </GameButton>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Portrait works, but landscape is better. This is a hint, never a blocker. */
export function RotateHint() {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem('arvexa:racing:rotate') === '1'
    } catch {
      return false
    }
  })
  const [portrait, setPortrait] = useState(() => window.innerHeight > window.innerWidth)
  useEffect(() => {
    const onResize = () => setPortrait(window.innerHeight > window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  if (!portrait || dismissed) return null
  return (
    <button
      type="button"
      onClick={() => {
        setDismissed(true)
        try {
          window.sessionStorage.setItem('arvexa:racing:rotate', '1')
        } catch {
          // fine: the hint just shows again next time
        }
      }}
      className="absolute left-1/2 top-[24%] z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/20 bg-black/60 px-4 py-2 text-xs font-semibold text-white backdrop-blur"
    >
      <Smartphone className="size-4 -rotate-90" aria-hidden />
      Rotate your phone for the best view. Tap to hide.
    </button>
  )
}
