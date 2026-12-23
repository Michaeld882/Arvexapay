import { useState } from 'react'
import { ArrowLeft, Coins, Gauge, Info, Play, Settings as SettingsIcon, Trophy, Warehouse } from 'lucide-react'
import { QUALITY, type Quality } from '@/game/config'
import type { GameController } from '@/game/controller'
import { SENSITIVITY, type Sensitivity } from '@/game/save'
import { ArcMark, BuiltOnArc, GameButton, Segmented, Toggle, formatTime, panel } from '@/game/ui/kit'

export function Back({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <GameButton onClick={onClick} className="min-h-11 self-start px-4 text-sm">
      <ArrowLeft className="size-4" aria-hidden />
      {label}
    </GameButton>
  )
}

export function MainMenu({ game }: { game: GameController }) {
  const { coins, bestTime, wins, races } = game.save
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] pt-[max(1.25rem,env(safe-area-inset-top))]">
      <header className="pointer-events-auto flex items-start justify-between gap-3">
        <div>
          <p className="display text-[11px] font-semibold uppercase tracking-[0.3em] text-[#2cf5a6]">3D arcade racing</p>
          <h1 className="display text-4xl font-bold leading-none tracking-tight text-white drop-shadow-lg sm:text-5xl">
            ARC <span className="bg-gradient-to-r from-[#2cf5a6] to-[#22d3ee] bg-clip-text text-transparent">STREET RACING</span>
          </h1>
        </div>
        <span className={`${panel} flex items-center gap-2 px-3 py-2 text-sm font-bold text-amber-200`} aria-label={`${coins} coins`}>
          <Coins className="size-4" aria-hidden />
          {coins.toLocaleString()}
        </span>
      </header>

      <div className="pointer-events-auto flex flex-col gap-2.5 sm:max-w-xs">
        <GameButton variant="primary" className="min-h-14 text-lg" onClick={() => game.play()}>
          <Play className="size-5" aria-hidden />
          Play
        </GameButton>
        <GameButton onClick={() => game.go('garage')}>
          <Warehouse className="size-5" aria-hidden />
          Garage
        </GameButton>
        <GameButton onClick={() => game.go('settings')}>
          <SettingsIcon className="size-5" aria-hidden />
          Settings
        </GameButton>
        <GameButton onClick={() => game.go('howto')}>
          <Gauge className="size-5" aria-hidden />
          How to Play
        </GameButton>
        <GameButton onClick={() => game.go('about')}>
          <Info className="size-5" aria-hidden />
          About
        </GameButton>
      </div>

      <footer className="pointer-events-auto flex flex-wrap items-center justify-between gap-2">
        <BuiltOnArc />
        <span className="flex items-center gap-1.5 text-xs font-semibold text-white/80">
          <Trophy className="size-3.5 text-amber-300" aria-hidden />
          {bestTime ? `Best ${formatTime(bestTime)}` : 'No finish yet'} · {wins}/{races} wins
        </span>
      </footer>
    </div>
  )
}

function Sheet({ title, children, game }: { title: string; children: React.ReactNode; game: GameController }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-black/40 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
      <div className={`${panel} my-auto flex w-full max-w-lg flex-col gap-4 p-5`}>
        <div className="flex items-center justify-between gap-3">
          <Back onClick={() => game.go('menu')} />
          <h2 className="display text-xl font-bold text-white">{title}</h2>
        </div>
        {children}
      </div>
    </div>
  )
}

const QUALITY_OPTIONS: ReadonlyArray<{ id: Quality; label: string }> = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
]
const SENSITIVITY_OPTIONS = (Object.keys(SENSITIVITY) as Sensitivity[]).map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }))

export function SettingsScreen({ game, onQuality }: { game: GameController; onQuality: (quality: Quality) => void }) {
  const { settings } = game.save
  const [confirmReset, setConfirmReset] = useState(false)
  return (
    <Sheet title="Settings" game={game}>
      <div className="space-y-4 text-white">
        <div className="flex items-center justify-between gap-4">
          <span className="font-semibold">Sound</span>
          <Toggle label="Sound" checked={settings.sound} onChange={(sound) => game.updateSettings({ sound })} />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="font-semibold">Vibration on crashes</span>
          <Toggle label="Vibration" checked={settings.vibration} onChange={(vibration) => game.updateSettings({ vibration })} />
        </div>
        <div className="space-y-2">
          <p className="font-semibold">Graphics</p>
          <Segmented label="Graphics quality" value={settings.quality} options={QUALITY_OPTIONS} onChange={(quality) => { game.updateSettings({ quality }); onQuality(quality) }} />
          <p className="text-xs text-white/60">Lower this if the game stutters. Currently drawing up to {QUALITY[settings.quality].drawDistance} m ahead.</p>
        </div>
        <div className="space-y-2">
          <p className="font-semibold">Steering</p>
          <Segmented label="Steering sensitivity" value={settings.sensitivity} options={SENSITIVITY_OPTIONS} onChange={(sensitivity) => game.updateSettings({ sensitivity })} />
        </div>
        <div className="border-t border-white/10 pt-4">
          {confirmReset ? (
            <div className="flex gap-2">
              <GameButton className="flex-1" onClick={() => setConfirmReset(false)}>
                Keep my progress
              </GameButton>
              <GameButton variant="danger" className="flex-1" onClick={() => { game.resetProgress(); setConfirmReset(false) }}>
                Erase it
              </GameButton>
            </div>
          ) : (
            <GameButton variant="danger" className="w-full" onClick={() => setConfirmReset(true)}>
              Reset coins, cars and upgrades
            </GameButton>
          )}
        </div>
      </div>
    </Sheet>
  )
}

export function HowToPlay({ game }: { game: GameController }) {
  return (
    <Sheet title="How to Play" game={game}>
      <div className="space-y-3 text-sm text-white/90">
        <p>Reach the finish line before the clock runs out. The car accelerates by itself, so you only steer, brake and use nitro.</p>
        <ul className="space-y-2">
          <li><b className="text-[#2cf5a6]">Steer</b>: hold the left or right button (or the arrow keys / A and D).</li>
          <li><b className="text-[#2cf5a6]">Brake</b>: slow down for traffic and sharp bends (S, Down arrow or Space).</li>
          <li><b className="text-[#2cf5a6]">Drift</b>: brake while steering at speed to slide through a bend. Drifting fills your nitro.</li>
          <li><b className="text-[#2cf5a6]">Nitro</b>: hold the nitro button (W, Up arrow or Shift) for a burst of speed. Grab the green canisters on the road to refill it.</li>
          <li><b className="text-[#2cf5a6]">Checkpoints</b>: every checkpoint adds time to the clock.</li>
          <li><b className="text-[#2cf5a6]">Crashes</b>: hitting cars or the barriers costs you speed, so weave through the traffic.</li>
        </ul>
        <p className="text-white/70">Coins you earn buy upgrades and new cars in the Garage. The route runs from the highway, up a mountain pass, to a city highway finish.</p>
      </div>
    </Sheet>
  )
}

export function About({ game }: { game: GameController }) {
  return (
    <Sheet title="About" game={game}>
      <div className="space-y-4 text-sm text-white/90">
        <div className="flex items-center gap-3">
          <ArcMark size={44} />
          <div>
            <p className="display text-lg font-bold">Arc Street Racing</p>
            <p className="text-white/60">An arcade racer for your phone.</p>
          </div>
        </div>
        <p>Race down a highway, a mountain pass and a city highway against the clock, dodging traffic and chasing nitro.</p>
        <p>The game is built on Arc, Circle's blockchain where USDC is the native gas token. It does not connect to a wallet and never makes a transaction: your progress is saved only on this device.</p>
        <BuiltOnArc />
      </div>
    </Sheet>
  )
}
