import { Check, Coins, Lock } from 'lucide-react'
import { CARS, COLORS, MAX_UPGRADE_LEVEL, UPGRADES, upgradeCost } from '@/game/config'
import type { GameController } from '@/game/controller'
import { upgradesOf } from '@/game/save'
import { GameButton, kmh, panel } from '@/game/ui/kit'
import { Back } from '@/game/ui/Screens'
import { cx } from '@/components/ui'

function Bar({ value, max }: { value: number; max: number }) {
  return (
    <span className="block h-1.5 overflow-hidden rounded-full bg-white/15">
      <span className="block h-full rounded-full bg-gradient-to-r from-[#2cf5a6] to-[#22d3ee]" style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
    </span>
  )
}

/** Pick a car and a colour, and spend coins on upgrades. The 3D view behind it shows the car as you change it. */
export function Garage({ game }: { game: GameController }) {
  const { save } = game
  const stats = game.stats()
  const upgrades = upgradesOf(save, save.selectedCar)
  const selected = CARS.find((car) => car.id === save.selectedCar) ?? CARS[0]

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-end p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pr-[max(0.75rem,env(safe-area-inset-right))] landscape:items-end landscape:justify-center">
      <div className={`${panel} pointer-events-auto flex max-h-[68dvh] w-full max-w-md flex-col gap-4 overflow-y-auto p-4 landscape:max-h-[94dvh]`}>
        <div className="flex items-center justify-between gap-2">
          <Back onClick={() => game.go('menu')} />
          <h2 className="display text-xl font-bold text-white">Garage</h2>
          <span className="flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1.5 text-sm font-bold text-amber-200" aria-label={`${save.coins} coins`}>
            <Coins className="size-4" aria-hidden />
            {save.coins.toLocaleString()}
          </span>
        </div>

        <section aria-label="Cars" className="grid grid-cols-3 gap-2">
          {CARS.map((car) => {
            const owned = save.ownedCars.includes(car.id)
            const active = car.id === save.selectedCar
            return (
              <div key={car.id} className={cx('flex flex-col gap-2 rounded-2xl border p-2.5 text-white', active ? 'border-[#2cf5a6] bg-[#2cf5a6]/10' : 'border-white/15 bg-black/25')}>
                <p className="display truncate text-sm font-bold">{car.name}</p>
                <Bar value={car.topSpeed} max={75} />
                <Bar value={car.accel} max={26} />
                <Bar value={car.handling} max={1.3} />
                {owned ? (
                  <GameButton variant={active ? 'primary' : 'ghost'} className="min-h-10 px-2 text-xs" disabled={active} aria-label={active ? `${car.name} selected` : `Select ${car.name}`} onClick={() => game.chooseCar(car.id)}>
                    {active ? <Check className="size-4" aria-hidden /> : null}
                    {active ? 'Selected' : 'Select'}
                  </GameButton>
                ) : (
                  <GameButton className="min-h-10 px-2 text-xs" aria-label={`Buy ${car.name} for ${car.price} coins`} disabled={save.coins < car.price} onClick={() => game.purchaseCar(car.id)}>
                    <Lock className="size-3.5" aria-hidden />
                    {car.price.toLocaleString()}
                  </GameButton>
                )}
              </div>
            )
          })}
        </section>
        <p className="-mt-2 text-xs text-white/70">{selected.blurb} Bars show speed, acceleration and handling.</p>

        <section aria-label="Paint" className="space-y-2">
          <p className="text-sm font-semibold text-white">Paint</p>
          <div className="flex flex-wrap gap-2.5">
            {COLORS.map((color) => (
              <button key={color.id} type="button" aria-label={color.name} aria-pressed={game.colorId === color.id} onClick={() => game.chooseColor(color.id)} className={cx('size-9 rounded-full border-2 transition active:scale-90', game.colorId === color.id ? 'border-white shadow-[0_0_0_3px_rgba(44,245,166,0.7)]' : 'border-white/25')} style={{ background: `#${color.hex.toString(16).padStart(6, '0')}` }} />
            ))}
          </div>
        </section>

        <section aria-label="Upgrades" className="space-y-2">
          <div className="flex items-baseline justify-between text-white">
            <p className="text-sm font-semibold">Upgrades for {selected.name}</p>
            <p className="text-xs text-white/70">
              {kmh(stats.topSpeed)} km/h top speed
            </p>
          </div>
          {UPGRADES.map((upgrade) => {
            const level = upgrades[upgrade.id]
            const maxed = level >= MAX_UPGRADE_LEVEL
            const cost = upgradeCost(level)
            return (
              <div key={upgrade.id} className="flex items-center gap-3 rounded-2xl border border-white/15 bg-black/25 p-3 text-white">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{upgrade.label}</p>
                  <p className="truncate text-[11px] text-white/60">{upgrade.detail}</p>
                  <span className="mt-1.5 flex gap-1" aria-label={`Level ${level} of ${MAX_UPGRADE_LEVEL}`}>
                    {Array.from({ length: MAX_UPGRADE_LEVEL }, (_, i) => (
                      <span key={i} className={cx('h-1.5 flex-1 rounded-full', i < level ? 'bg-[#2cf5a6]' : 'bg-white/20')} />
                    ))}
                  </span>
                </div>
                <GameButton className="min-h-11 min-w-[5.5rem] px-3 text-sm" variant={maxed ? 'ghost' : 'primary'} disabled={maxed || save.coins < cost} aria-label={maxed ? `${upgrade.label} is at maximum level` : `Upgrade ${upgrade.label} for ${cost} coins`} onClick={() => game.purchaseUpgrade(upgrade.id)}>
                  {maxed ? 'MAX' : cost.toLocaleString()}
                </GameButton>
              </div>
            )
          })}
        </section>
        {game.notice && (
          <p role="alert" className="text-sm font-semibold text-amber-200">
            {game.notice}
          </p>
        )}
      </div>
    </div>
  )
}
