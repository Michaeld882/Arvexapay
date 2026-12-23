import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { GameAudio } from '@/game/audio'
import { CHECKPOINT_BONUS } from '@/game/config'
import { GameController } from '@/game/controller'
import type { SimEvent } from '@/game/sim'
import { Garage } from '@/game/ui/Garage'
import { Controls, Hud, useHud } from '@/game/ui/Hud'
import { Countdown, Loading, PauseMenu, Result, RotateHint } from '@/game/ui/Overlays'
import { About, HowToPlay, MainMenu, SettingsScreen } from '@/game/ui/Screens'
import type { GameView, ViewFactory } from '@/game/three/view'

interface Props {
  /** Tests pass their own controller and view; the app uses the defaults. */
  controller?: GameController
  createView?: ViewFactory
}

const loadThree: ViewFactory = async (canvas, controller, onProgress) => {
  const { createThreeView } = await import('@/game/three/view')
  return createThreeView(canvas, controller, onProgress)
}

function describe(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  return /webgl|context/i.test(text) ? 'This browser could not start 3D graphics. Try updating it, turning on hardware acceleration, or opening the game in another browser.' : `The game could not load (${text}).`
}

export default function ArcStreetRacing({ controller: provided, createView = loadThree }: Props) {
  const game = useMemo(() => provided ?? new GameController(), [provided])
  useSyncExternalStore(game.subscribe, game.getVersion)
  const canvas = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const view = useRef<GameView | null>(null)
  const [audio] = useState(() => new GameAudio())
  const [progress, setProgress] = useState(0)
  const [label, setLabel] = useState('Starting')
  const [error, setError] = useState<string | undefined>()
  const [attempt, setAttempt] = useState(0)
  const [toast, setToast] = useState<string | undefined>()
  const racing = game.screen === 'racing' || game.screen === 'countdown' || game.screen === 'paused'
  const hud = useHud(game, racing || game.screen === 'result')

  useEffect(() => {
    audio.setEnabled(game.save.settings.sound)
  }, [audio, game.save.settings.sound])

  // The page behind the game must not scroll or zoom while it is open.
  useEffect(() => {
    const previousTitle = document.title
    const previousOverflow = document.body.style.overflow
    document.title = 'Arc Street Racing'
    document.body.style.overflow = 'hidden'
    return () => {
      document.title = previousTitle
      document.body.style.overflow = previousOverflow
    }
  }, [])

  const showToast = useCallback((text: string) => {
    setToast(text)
    window.setTimeout(() => setToast((current) => (current === text ? undefined : current)), 1400)
  }, [])

  const handleEvents = useCallback(
    (events: SimEvent[]) => {
      for (const event of events) {
        audio.play(event)
        view.current?.handleEvent(event)
        if (event.type === 'checkpoint') showToast(`CHECKPOINT  +${CHECKPOINT_BONUS}s`)
        else if (event.type === 'pickup') showToast('NITRO +')
        else if (event.type === 'crash') {
          showToast('CRASH!')
          if (game.save.settings.vibration) navigator.vibrate?.(event.strength > 0.6 ? 120 : 60)
        }
      }
    },
    [audio, game, showToast],
  )

  // Load the 3D view, then run the game loop.
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const run = { cancelled: false, frame: 0, last: 0, lastBeep: 99 }
    setError(undefined)
    setProgress(0)

    const loop = (now: number) => {
      if (run.cancelled) return
      const dt = run.last === 0 ? 1 / 60 : Math.min(0.05, (now - run.last) / 1000)
      run.last = now
      game.update(dt)
      handleEvents(game.takeEvents())
      if (game.screen === 'countdown') {
        const step = Math.ceil(game.countdown)
        if (step !== run.lastBeep && step >= 1) {
          audio.beep(false)
          run.lastBeep = step
        }
      } else if (run.lastBeep !== 99) {
        if (game.screen === 'racing') audio.beep(true)
        run.lastBeep = 99
      }
      audio.update(game.sim.car.v, game.screen === 'racing', game.sim.car.boosting)
      view.current?.render(dt)
      run.frame = requestAnimationFrame(loop)
    }

    createView(element, game, (fraction, text) => {
      if (run.cancelled) return
      setProgress(fraction)
      setLabel(text)
    })
      .then((created) => {
        if (run.cancelled) {
          created.dispose()
          return
        }
        view.current = created
        const box = root.current
        if (box) created.resize(box.clientWidth, box.clientHeight)
        game.ready()
        run.frame = requestAnimationFrame(loop)
      })
      .catch((err: unknown) => {
        if (!run.cancelled) setError(describe(err))
      })

    return () => {
      run.cancelled = true
      cancelAnimationFrame(run.frame)
      view.current?.dispose()
      view.current = null
    }
  }, [attempt, audio, createView, game, handleEvents])

  useEffect(() => {
    const box = root.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => view.current?.resize(box.clientWidth, box.clientHeight))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  useEffect(() => () => audio.dispose(), [audio])

  // Pause when the player leaves the tab or the app.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') game.pause()
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => document.removeEventListener('visibilitychange', onHidden)
  }, [game])

  // Keyboard: arrows or WASD, space or S to brake, up, W or shift for nitro, Escape or P to pause.
  useEffect(() => {
    const held = new Set<string>()
    const apply = () => {
      const left = held.has('ArrowLeft') || held.has('KeyA')
      const right = held.has('ArrowRight') || held.has('KeyD')
      game.setInput({
        steer: (right ? 1 : 0) - (left ? 1 : 0),
        brake: held.has('ArrowDown') || held.has('KeyS') || held.has('Space'),
        nitro: held.has('ArrowUp') || held.has('KeyW') || held.has('ShiftLeft') || held.has('ShiftRight'),
      })
    }
    const down = (event: KeyboardEvent) => {
      audio.unlock()
      if (event.code === 'Escape' || event.code === 'KeyP') {
        if (game.screen === 'paused') game.resume()
        else game.pause()
        return
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(event.code)) event.preventDefault()
      held.add(event.code)
      if (game.screen === 'racing' || game.screen === 'countdown') apply()
    }
    const up = (event: KeyboardEvent) => {
      held.delete(event.code)
      if (game.screen === 'racing' || game.screen === 'countdown') apply()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [audio, game])

  const { screen } = game
  const inRace = screen === 'countdown' || screen === 'racing' || screen === 'paused'

  return (
    <div
      ref={root}
      onPointerDownCapture={() => audio.unlock()}
      className="fixed inset-0 z-[100] touch-none select-none overflow-hidden overscroll-none bg-[#06141c] text-white [-webkit-tap-highlight-color:transparent]"
      style={{ height: '100dvh' }}
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" aria-label="Arc Street Racing game view" />
      {screen === 'loading' && <Loading progress={progress} label={label} error={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {screen === 'menu' && (
        <>
          <MainMenu game={game} />
          <RotateHint />
        </>
      )}
      {screen === 'garage' && <Garage game={game} />}
      {screen === 'settings' && <SettingsScreen game={game} onQuality={(quality) => view.current?.setQuality(quality)} />}
      {screen === 'howto' && <HowToPlay game={game} />}
      {screen === 'about' && <About game={game} />}
      {inRace && (
        <>
          <Hud data={hud} toast={toast} onPause={() => game.pause()} />
          <Controls game={game} />
          <Countdown game={game} elapsed={hud.elapsed} />
        </>
      )}
      {screen === 'paused' && <PauseMenu game={game} />}
      {screen === 'result' && <Result game={game} />}
    </div>
  )
}
