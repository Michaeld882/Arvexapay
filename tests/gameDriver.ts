import { CAR_LENGTH } from '../src/game/config'
import { RaceSim, type Input } from '../src/game/sim'
import { halfWidthAt, laneCenter, lanesAt } from '../src/game/track'

/** A simple computer driver used by the tests: it picks the clearest lane ahead, steers to it and uses nitro. */
export function drive(sim: RaceSim, options: { skill?: number; useNitro?: boolean } = {}): Input {
  const { skill = 1, useNitro = true } = options
  const car = sim.car
  const lanes = Math.max(1, Math.round(lanesAt(car.s)))
  const look = (35 + car.v * 1.6) * skill
  const clearance = (d: number): number => {
    let clear = look
    for (const other of sim.traffic) {
      const ahead = other.s - car.s - (other.length + 4.5) / 2
      if (ahead < -4 || ahead > look) continue
      if (Math.abs(other.d - d) < 2.6) clear = Math.min(clear, Math.max(0, ahead))
    }
    return clear
  }
  let target = car.d
  let bestScore = -Infinity
  for (let lane = 0; lane < lanes; lane += 1) {
    const d = laneCenter(lane, lanes)
    const clear = clearance(d)
    const score = (clear >= look ? 1000 : clear * 3) - Math.abs(d - car.d) * 12
    if (score > bestScore) {
      bestScore = score
      target = d
    }
  }
  const error = target - car.d
  const steer = Math.max(-1, Math.min(1, error * 0.5 - car.slip * 0.13 - car.steer * 0.05))
  const ahead = clearance(car.d)
  const brake = ahead < 28 && Math.abs(error) < 1.2 && car.v > 28
  const nearWall = Math.abs(car.d) > halfWidthAt(car.s) - 1.6
  return { steer: nearWall ? -Math.sign(car.d) * 0.6 : steer, brake, nitro: useNitro && car.nitro > 15 && !brake && ahead >= look }
}

/** Runs the race with the driver until it ends or the step limit is hit. */
export function runRace(sim: RaceSim, options: { skill?: number; useNitro?: boolean; maxSeconds?: number } = {}): void {
  sim.start()
  const limit = (options.maxSeconds ?? 400) * 60
  for (let i = 0; i < limit && sim.status === 'running'; i += 1) sim.step(1 / 60, drive(sim, options))
}
export const LENGTH = CAR_LENGTH
