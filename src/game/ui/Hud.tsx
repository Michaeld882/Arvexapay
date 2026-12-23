import { useEffect, useRef, useState } from 'react'
import { Flame, Pause } from 'lucide-react'
import { motion } from 'framer-motion'
import { CHECKPOINTS, TRACK_LENGTH } from '@/game/config'
import type { GameController } from '@/game/controller'
import { zoneAt } from '@/game/track'
import { formatTime, km, kmh } from '@/game/ui/kit'
import { cx } from '@/components/ui'

export interface HudData {
  speed: number
  timeLeft: number
  elapsed: number
  distance: number
  progress: number
  nitro: number
  boosting: boolean
  drifting: boolean
  checkpoints: number
  zone: string
}

const read = (game: GameController): HudData => {
  const { sim } = game
  return { speed: kmh(sim.car.v), timeLeft: sim.timeLeft, elapsed: sim.elapsed, distance: sim.car.s, progress: sim.progress(), nitro: sim.car.nitro, boosting: sim.car.boosting, drifting: sim.car.drifting, checkpoints: sim.checkpointsPassed, zone: zoneAt(sim.car.s).label }
}

/** The numbers on screen, refreshed about ten times a second so the page is not redrawn every frame. */
export function useHud(game: GameController, active: boolean): HudData {
  const [data, setData] = useState(() => read(game))
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setData(read(game)), 90)
    return () => clearInterval(timer)
  }, [game, active])
  return data
}

export function Hud({ data, toast, onPause }: { data: HudData; toast?: string; onPause: () => void }) {
  const low = data.timeLeft < 10
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 p-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div className="flex items-start gap-3">
        <div className="rounded-2xl border border-white/15 bg-black/45 px-3 py-1.5 text-white backdrop-blur-sm" aria-label="Time left">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-white/60">Time</p>
          <p className={cx('display text-2xl font-bold tabular-nums leading-none', low && 'animate-pulse text-red-400')}>{formatTime(data.timeLeft)}</p>
        </div>
        <div className="min-w-0 flex-1 pt-1" aria-label={`Progress ${Math.round(data.progress * 100)} percent`}>
          <div className="relative h-3 overflow-hidden rounded-full border border-white/20 bg-black/45">
            <div className="h-full rounded-full bg-gradient-to-r from-[#2cf5a6] to-[#22d3ee]" style={{ width: `${data.progress * 100}%` }} />
            {CHECKPOINTS.map((cp) => (
              <span key={cp} className="absolute top-0 h-full w-0.5 bg-white/70" style={{ left: `${(cp / TRACK_LENGTH) * 100}%` }} />
            ))}
          </div>
          <p className="mt-1 flex justify-between text-[11px] font-semibold text-white/90 drop-shadow">
            <span>
              {km(data.distance)} / {km(TRACK_LENGTH)} km
            </span>
            <span>
              {data.zone} · CP {data.checkpoints}/{CHECKPOINTS.length}
            </span>
          </p>
        </div>
        <button type="button" onClick={onPause} aria-label="Pause" className="pointer-events-auto flex size-12 items-center justify-center rounded-2xl border border-white/20 bg-black/45 text-white backdrop-blur-sm active:scale-95">
          <Pause className="size-5" aria-hidden />
        </button>
      </div>

      <div className="mt-2 flex items-end justify-between gap-3">
        <div className="text-white drop-shadow-lg" aria-label="Speed">
          <p className={cx('display text-5xl font-bold italic tabular-nums leading-none', data.boosting && 'text-[#7fd8ff]')}>{data.speed}</p>
          <p className="text-xs font-semibold uppercase tracking-widest text-white/70">km/h</p>
        </div>
        <div className="w-40 max-w-[44vw]" aria-label={`Nitro ${Math.round(data.nitro)} percent`}>
          <p className="mb-1 flex items-center justify-end gap-1 text-[11px] font-bold uppercase tracking-widest text-white/80">
            <Flame className={cx('size-3.5', data.boosting ? 'text-[#7fd8ff]' : 'text-[#2cf5a6]')} aria-hidden />
            Nitro
          </p>
          <div className="h-3 overflow-hidden rounded-full border border-white/20 bg-black/45">
            <div className={cx('h-full rounded-full transition-[width] duration-100', data.boosting ? 'bg-gradient-to-r from-[#7fd8ff] to-white' : 'bg-gradient-to-r from-[#2cf5a6] to-[#22d3ee]')} style={{ width: `${data.nitro}%` }} />
          </div>
        </div>
      </div>
      {toast && (
        <motion.p key={toast} role="status" initial={{ opacity: 0, y: 12, scale: 0.9 }} animate={{ opacity: [0, 1, 1, 0], y: [12, 0, 0, -10], scale: 1 }} transition={{ duration: 1.3, times: [0, 0.12, 0.75, 1] }} className="display mt-6 text-center text-2xl font-bold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
          {toast}
        </motion.p>
      )}
    </div>
  )
}

/** A button that stays "on" while a finger (or the mouse) is held on it, with several fingers allowed at once. */
function HoldButton({ label, onChange, className, children }: { label: string; onChange: (down: boolean) => void; className?: string; children: React.ReactNode }) {
  const [down, setDown] = useState(false)
  const active = useRef(new Set<number>())
  const update = () => {
    const on = active.current.size > 0
    setDown(on)
    onChange(on)
  }
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={down}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        event.preventDefault()
        event.currentTarget.setPointerCapture?.(event.pointerId)
        active.current.add(event.pointerId)
        update()
      }}
      onPointerUp={(event) => {
        active.current.delete(event.pointerId)
        update()
      }}
      onPointerCancel={(event) => {
        active.current.delete(event.pointerId)
        update()
      }}
      onLostPointerCapture={(event) => {
        active.current.delete(event.pointerId)
        update()
      }}
      className={cx('pointer-events-auto flex touch-none select-none items-center justify-center rounded-3xl border-2 font-bold text-white backdrop-blur-sm transition-transform', down ? 'scale-95 border-white bg-white/35' : 'border-white/35 bg-black/40', className)}
    >
      {children}
    </button>
  )
}

/** Steering on the left, brake and nitro on the right, large enough for thumbs in both orientations. */
export function Controls({ game }: { game: GameController }) {
  const pressed = useRef({ left: false, right: false })
  const steer = () => {
    game.setInput({ steer: (pressed.current.right ? 1 : 0) - (pressed.current.left ? 1 : 0) })
  }
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-3 pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
      <div className="flex gap-3">
        <HoldButton label="Steer left" className="h-24 w-24 text-4xl landscape:h-20 landscape:w-24" onChange={(down) => { pressed.current.left = down; steer() }}>
          <span aria-hidden>◀</span>
        </HoldButton>
        <HoldButton label="Steer right" className="h-24 w-24 text-4xl landscape:h-20 landscape:w-24" onChange={(down) => { pressed.current.right = down; steer() }}>
          <span aria-hidden>▶</span>
        </HoldButton>
      </div>
      <div className="flex gap-3">
        <HoldButton label="Brake" className="h-24 w-24 border-red-300/60 bg-red-500/25 text-base landscape:h-20" onChange={(down) => game.setInput({ brake: down })}>
          BRAKE
        </HoldButton>
        <HoldButton label="Nitro" className="h-24 w-24 border-[#7fd8ff]/70 bg-[#22d3ee]/25 text-base landscape:h-20" onChange={(down) => game.setInput({ nitro: down })}>
          NITRO
        </HoldButton>
      </div>
    </div>
  )
}
