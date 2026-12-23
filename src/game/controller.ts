import { COUNTDOWN_SECONDS } from '@/game/config'
import { SENSITIVITY, buyCar, buyUpgrade, colorOf, freshSave, loadSave, recordRace, rewardFor, selectCar, setColor, upgradesOf, writeSave, type SaveData, type Settings } from '@/game/save'
import { RaceSim, carStats, type Input, type RaceResult, type SimEvent } from '@/game/sim'
import type { UpgradeId } from '@/game/config'

export type Screen = 'loading' | 'menu' | 'garage' | 'settings' | 'howto' | 'about' | 'countdown' | 'racing' | 'paused' | 'result'

export interface RaceSummary extends RaceResult {
  coins: number
  newBest: boolean
  timeLeft: number
  reason: 'finish' | 'time'
}

/**
 * The game's rules for moving between screens, and the one race in progress. The screen you see and the 3D view both
 * read from here. Nothing in it draws anything, so the whole game flow can be tested without a graphics card.
 */
export class GameController {
  screen: Screen = 'loading'
  save: SaveData
  sim: RaceSim
  summary?: RaceSummary
  /** The countdown before the race, in seconds (3, 2, 1, then GO). */
  countdown = COUNTDOWN_SECONDS
  /** What the player is pressing right now. The touch buttons and the keyboard write here. */
  input: Input = { steer: 0, brake: false, nitro: false }
  /** A short message, such as a failed purchase. */
  notice?: string
  private version = 0
  private listeners = new Set<() => void>()
  private events: SimEvent[] = []
  private persist: boolean

  constructor(options: { save?: SaveData; persist?: boolean } = {}) {
    this.persist = options.persist ?? true
    this.save = options.save ?? (this.persist ? loadSave() : freshSave())
    this.sim = new RaceSim(this.stats())
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  getVersion = (): number => this.version

  private changed(): void {
    this.version += 1
    this.listeners.forEach((listener) => listener())
  }

  private commit(next: SaveData): void {
    this.save = next
    if (this.persist) writeSave(next)
  }

  stats() {
    return carStats(this.save.selectedCar, upgradesOf(this.save, this.save.selectedCar))
  }
  get colorId(): string {
    return colorOf(this.save, this.save.selectedCar)
  }

  /** The touch buttons and keys report what is held here. */
  setInput(patch: Partial<Input>): void {
    this.input = { ...this.input, ...patch }
  }

  // ----- screens -----
  ready(): void {
    if (this.screen === 'loading') this.go('menu')
  }
  go(screen: 'menu' | 'garage' | 'settings' | 'howto' | 'about'): void {
    if (this.screen === 'racing' || this.screen === 'countdown') return
    this.notice = undefined
    this.screen = screen
    this.changed()
  }

  /** Starts a fresh race with the selected car: the countdown, then the race. */
  play(): void {
    if (this.screen === 'loading' || this.screen === 'countdown' || this.screen === 'racing') return
    this.sim.reset(this.stats())
    this.input = { steer: 0, brake: false, nitro: false }
    this.events = []
    this.summary = undefined
    this.countdown = COUNTDOWN_SECONDS
    this.screen = 'countdown'
    this.changed()
  }
  restart(): void {
    if (this.screen === 'paused' || this.screen === 'result') this.screen = 'menu'
    this.play()
  }
  pause(): void {
    if (this.screen !== 'racing' && this.screen !== 'countdown') return
    this.resumeTo = this.screen
    this.screen = 'paused'
    this.input = { steer: 0, brake: false, nitro: false }
    this.changed()
  }
  private resumeTo: 'racing' | 'countdown' = 'racing'
  resume(): void {
    if (this.screen !== 'paused') return
    this.screen = this.resumeTo
    this.changed()
  }
  toMenu(): void {
    if (this.screen === 'loading') return
    this.screen = 'menu'
    this.input = { steer: 0, brake: false, nitro: false }
    this.changed()
  }

  /** Advances the game by `dt` seconds of real time. Called every frame. */
  update(dt: number): void {
    if (this.screen === 'countdown') {
      this.countdown -= dt
      if (this.countdown <= 0) {
        this.sim.start()
        this.screen = 'racing'
        this.changed()
      }
      return
    }
    if (this.screen !== 'racing') return
    const steer = this.input.steer * SENSITIVITY[this.save.settings.sensitivity]
    this.sim.advance(dt, { ...this.input, steer })
    this.events.push(...this.sim.drainEvents())
    if (this.sim.status === 'won' || this.sim.status === 'lost') this.finish()
  }

  /** The sound and effect events since the last call. */
  takeEvents(): SimEvent[] {
    const out = this.events
    this.events = []
    return out
  }

  private finish(): void {
    const result = this.sim.result()
    const coins = rewardFor(result, this.sim.timeLeft)
    const newBest = result.won && (this.save.bestTime === undefined || result.time < this.save.bestTime)
    this.commit(recordRace(this.save, result, coins))
    this.summary = { ...result, coins, newBest, timeLeft: this.sim.timeLeft, reason: result.won ? 'finish' : 'time' }
    this.input = { steer: 0, brake: false, nitro: false }
    this.screen = 'result'
    this.changed()
  }

  // ----- garage and settings -----
  chooseCar(carId: string): void {
    this.commit(selectCar(this.save, carId))
    this.sim.reset(this.stats())
    this.changed()
  }
  chooseColor(colorId: string): void {
    this.commit(setColor(this.save, this.save.selectedCar, colorId))
    this.changed()
  }
  purchaseCar(carId: string): boolean {
    const result = buyCar(this.save, carId)
    this.notice = result.ok ? undefined : result.message
    if (result.ok) this.commit(result.save)
    this.sim.reset(this.stats())
    this.changed()
    return result.ok
  }
  purchaseUpgrade(id: UpgradeId): boolean {
    const result = buyUpgrade(this.save, this.save.selectedCar, id)
    this.notice = result.ok ? undefined : result.message
    if (result.ok) this.commit(result.save)
    this.sim.reset(this.stats())
    this.changed()
    return result.ok
  }
  updateSettings(patch: Partial<Settings>): void {
    this.commit({ ...this.save, settings: { ...this.save.settings, ...patch } })
    this.changed()
  }
  resetProgress(): void {
    this.commit({ ...freshSave(), settings: this.save.settings })
    this.sim.reset(this.stats())
    this.notice = undefined
    this.changed()
  }
}
