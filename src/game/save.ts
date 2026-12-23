import { CARS, COLORS, MAX_UPGRADE_LEVEL, QUALITY, UPGRADES, upgradeCost, type Quality, type UpgradeId } from '@/game/config'
import { NO_UPGRADES, type RaceResult, type Upgrades } from '@/game/sim'

export type Sensitivity = 'gentle' | 'normal' | 'sharp'
export const SENSITIVITY: Record<Sensitivity, number> = { gentle: 0.75, normal: 1, sharp: 1.3 }

export interface Settings {
  sound: boolean
  vibration: boolean
  quality: Quality
  sensitivity: Sensitivity
}

/** Everything the game keeps on this device. It never touches a wallet or the network. */
export interface SaveData {
  version: 1
  coins: number
  ownedCars: string[]
  selectedCar: string
  colors: Record<string, string>
  upgrades: Record<string, Upgrades>
  bestTime?: number
  races: number
  wins: number
  settings: Settings
}

export const SAVE_KEY = 'arvexa:racing:v1'
export const DEFAULT_SETTINGS: Settings = { sound: true, vibration: true, quality: 'medium', sensitivity: 'normal' }

export function freshSave(): SaveData {
  return { version: 1, coins: 0, ownedCars: [CARS[0].id], selectedCar: CARS[0].id, colors: {}, upgrades: {}, races: 0, wins: 0, settings: { ...DEFAULT_SETTINGS } }
}

const level = (value: unknown): number => (Number.isInteger(value) && (value as number) >= 0 ? Math.min(MAX_UPGRADE_LEVEL, value as number) : 0)

/** Reads whatever was stored and keeps only valid values, so an old or damaged save can never break the game. */
export function sanitizeSave(raw: unknown): SaveData {
  const base = freshSave()
  if (!raw || typeof raw !== 'object') return base
  const data = raw as Partial<SaveData>
  const carIds = CARS.map((car) => car.id)
  const owned = Array.isArray(data.ownedCars) ? data.ownedCars.filter((id): id is string => carIds.includes(id)) : []
  base.ownedCars = [...new Set([CARS[0].id, ...owned])]
  base.selectedCar = typeof data.selectedCar === 'string' && base.ownedCars.includes(data.selectedCar) ? data.selectedCar : CARS[0].id
  base.coins = Number.isFinite(data.coins) && (data.coins as number) > 0 ? Math.floor(data.coins as number) : 0
  for (const [carId, colorId] of Object.entries(data.colors ?? {})) if (carIds.includes(carId) && COLORS.some((color) => color.id === colorId)) base.colors[carId] = colorId
  for (const carId of carIds) {
    const stored = (data.upgrades ?? {})[carId] as Partial<Upgrades> | undefined
    if (stored) base.upgrades[carId] = { speed: level(stored.speed), handling: level(stored.handling), acceleration: level(stored.acceleration), nitro: level(stored.nitro) }
  }
  if (Number.isFinite(data.bestTime) && (data.bestTime as number) > 0) base.bestTime = data.bestTime
  base.races = Number.isInteger(data.races) && (data.races as number) > 0 ? (data.races as number) : 0
  base.wins = Number.isInteger(data.wins) && (data.wins as number) > 0 ? (data.wins as number) : 0
  const s = (data.settings ?? {}) as Partial<Settings>
  base.settings = {
    sound: typeof s.sound === 'boolean' ? s.sound : DEFAULT_SETTINGS.sound,
    vibration: typeof s.vibration === 'boolean' ? s.vibration : DEFAULT_SETTINGS.vibration,
    quality: s.quality && s.quality in QUALITY ? s.quality : DEFAULT_SETTINGS.quality,
    sensitivity: s.sensitivity && s.sensitivity in SENSITIVITY ? s.sensitivity : DEFAULT_SETTINGS.sensitivity,
  }
  return base
}

export function loadSave(): SaveData {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY)
    return raw ? sanitizeSave(JSON.parse(raw)) : freshSave()
  } catch {
    return freshSave()
  }
}

export function writeSave(save: SaveData): void {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(save))
  } catch {
    // storage can be full or blocked; the game keeps working for this session
  }
}

export const upgradesOf = (save: SaveData, carId: string): Upgrades => save.upgrades[carId] ?? NO_UPGRADES
export const colorOf = (save: SaveData, carId: string): string => save.colors[carId] ?? COLORS[0].id

export type Purchase = { ok: true; save: SaveData } | { ok: false; message: string }

export function buyUpgrade(save: SaveData, carId: string, id: UpgradeId): Purchase {
  if (!save.ownedCars.includes(carId)) return { ok: false, message: 'You do not own this car yet.' }
  if (!UPGRADES.some((upgrade) => upgrade.id === id)) return { ok: false, message: 'Unknown upgrade.' }
  const current = upgradesOf(save, carId)
  if (current[id] >= MAX_UPGRADE_LEVEL) return { ok: false, message: 'Already at the maximum level.' }
  const cost = upgradeCost(current[id])
  if (save.coins < cost) return { ok: false, message: `You need ${cost} coins.` }
  return { ok: true, save: { ...save, coins: save.coins - cost, upgrades: { ...save.upgrades, [carId]: { ...current, [id]: current[id] + 1 } } } }
}

export function buyCar(save: SaveData, carId: string): Purchase {
  const car = CARS.find((candidate) => candidate.id === carId)
  if (!car) return { ok: false, message: 'Unknown car.' }
  if (save.ownedCars.includes(carId)) return { ok: false, message: 'You already own this car.' }
  if (save.coins < car.price) return { ok: false, message: `You need ${car.price} coins.` }
  return { ok: true, save: { ...save, coins: save.coins - car.price, ownedCars: [...save.ownedCars, carId], selectedCar: carId } }
}

export function selectCar(save: SaveData, carId: string): SaveData {
  return save.ownedCars.includes(carId) ? { ...save, selectedCar: carId } : save
}

export function setColor(save: SaveData, carId: string, colorId: string): SaveData {
  return COLORS.some((color) => color.id === colorId) ? { ...save, colors: { ...save.colors, [carId]: colorId } } : save
}

/** Coins earned for a race. Finishing pays much more than crashing out, and spare time adds a bonus. */
export function rewardFor(result: RaceResult, timeLeft: number): number {
  const distance = Math.floor(result.distance / 8)
  return result.won ? distance + 400 + Math.floor(Math.max(0, timeLeft) * 12) : Math.floor(distance / 2)
}

export function recordRace(save: SaveData, result: RaceResult, coins: number): SaveData {
  const best = result.won && (save.bestTime === undefined || result.time < save.bestTime) ? result.time : save.bestTime
  return { ...save, coins: save.coins + coins, races: save.races + 1, wins: save.wins + (result.won ? 1 : 0), bestTime: best }
}
