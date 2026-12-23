/** Every number that tunes the game lives here, so the feel can be changed in one place. */

export const LANE_WIDTH = 3.6
export const CAR_LENGTH = 4.5
export const CAR_WIDTH = 1.9
/** The race is one point-to-point route of this many metres. */
export const TRACK_LENGTH = 7000
/** Distance between stored points of the route. */
export const SAMPLE_STEP = 2
export const CHECKPOINTS: readonly number[] = [1400, 2800, 4200, 5600]
export const START_TIME = 38
export const CHECKPOINT_BONUS = 26
export const COUNTDOWN_SECONDS = 3

export type ZoneId = 'highway' | 'mountain' | 'city'
export interface Zone {
  id: ZoneId
  label: string
  from: number
  to: number
  lanes: number
}
/** The route: a highway, a mountain pass, then a city highway to the finish. */
export const ZONES: readonly Zone[] = [
  { id: 'highway', label: 'Highway', from: 0, to: 2400, lanes: 4 },
  { id: 'mountain', label: 'Mountain pass', from: 2400, to: 5000, lanes: 3 },
  { id: 'city', label: 'City highway', from: 5000, to: TRACK_LENGTH, lanes: 4 },
]
/** Distance over which the road widens or narrows between zones. Nothing spawns there. */
export const TRANSITION = 220

export interface CarDef {
  id: string
  name: string
  price: number
  /** Top speed in m/s without nitro. */
  topSpeed: number
  /** Acceleration in m/s^2 at low speed. */
  accel: number
  handling: number
  blurb: string
  style: 'coupe' | 'wedge' | 'hyper'
}

export const CARS: readonly CarDef[] = [
  { id: 'apex', name: 'Apex GT', price: 0, topSpeed: 60, accel: 17, handling: 1, blurb: 'Balanced and easy to drive.', style: 'coupe' },
  { id: 'viper', name: 'Viper RS', price: 1800, topSpeed: 64, accel: 19, handling: 0.94, blurb: 'Fast in a straight line.', style: 'wedge' },
  { id: 'phantom', name: 'Phantom X', price: 4200, topSpeed: 67, accel: 21, handling: 1.08, blurb: 'The quickest and sharpest.', style: 'hyper' },
]

export interface ColorDef {
  id: string
  name: string
  hex: number
}
export const COLORS: readonly ColorDef[] = [
  { id: 'arc-green', name: 'Arc Green', hex: 0x18c98f },
  { id: 'red', name: 'Racing Red', hex: 0xe03131 },
  { id: 'blue', name: 'Ocean Blue', hex: 0x2f7bff },
  { id: 'yellow', name: 'Solar Yellow', hex: 0xf5b800 },
  { id: 'purple', name: 'Violet', hex: 0x8b5cf6 },
  { id: 'orange', name: 'Sunset Orange', hex: 0xff7a1a },
  { id: 'white', name: 'Pearl White', hex: 0xf1f3f5 },
  { id: 'black', name: 'Midnight', hex: 0x1b1f26 },
]

export type UpgradeId = 'speed' | 'handling' | 'acceleration' | 'nitro'
export interface UpgradeDef {
  id: UpgradeId
  label: string
  detail: string
}
export const UPGRADES: readonly UpgradeDef[] = [
  { id: 'speed', label: 'Speed', detail: '+4% top speed per level' },
  { id: 'handling', label: 'Handling', detail: '+6% steering grip per level' },
  { id: 'acceleration', label: 'Acceleration', detail: '+7% acceleration per level' },
  { id: 'nitro', label: 'Nitro', detail: 'Longer, stronger boost per level' },
]
export const MAX_UPGRADE_LEVEL = 5
export const upgradeCost = (level: number): number => Math.round(260 * Math.pow(level + 1, 1.45) / 10) * 10

export type Quality = 'low' | 'medium' | 'high'
export interface QualityProfile {
  pixelRatio: number
  antialias: boolean
  /** How many of each roadside object are placed (1 = all). */
  density: number
  drawDistance: number
  particles: number
}
export const QUALITY: Record<Quality, QualityProfile> = {
  low: { pixelRatio: 1, antialias: false, density: 0.45, drawDistance: 320, particles: 24 },
  medium: { pixelRatio: 1.5, antialias: false, density: 0.75, drawDistance: 420, particles: 48 },
  high: { pixelRatio: 2, antialias: true, density: 1, drawDistance: 520, particles: 80 },
}

/** Tuning for how the car drives. */
export const PHYSICS = {
  brakeDecel: 46,
  coastDrag: 1.4,
  nitroSpeedBoost: 1.3,
  nitroAccelBoost: 1.9,
  nitroUsePerSecond: 24,
  nitroStart: 45,
  nitroPickup: 32,
  nitroDriftGain: 12,
  /** Sideways speed (m/s) at full steering. */
  steerSpeed: 8.2,
  steerSmoothing: 9,
  curveGripFactor: 0.8,
  slipGrip: 3.2,
  driftGrip: 1.3,
  driftMinSpeed: 26,
  crashSpeedKeep: 0.45,
  crashInvulnerable: 1.3,
  wallSpeedLoss: 16,
}
