import { afterEach, describe, expect, test } from 'bun:test'
import { CARS, CHECKPOINTS, COLORS, MAX_UPGRADE_LEVEL, START_TIME, TRACK_LENGTH, ZONES, upgradeCost } from '../src/game/config'
import { GameController } from '../src/game/controller'
import { SAVE_KEY, buyCar, buyUpgrade, freshSave, loadSave, rewardFor, sanitizeSave, writeSave } from '../src/game/save'
import { NO_INPUT, NO_UPGRADES, RaceSim, carStats } from '../src/game/sim'
import { buildTrack, halfWidthAt, lanesAt, sampleTrack, worldAt, zoneIdAt } from '../src/game/track'
import { buildPickups, buildTraffic } from '../src/game/traffic'
import { runRace } from './gameDriver'

afterEach(() => window.localStorage.clear())
const zoneAtLanes = (s: number) => ZONES.find((zone) => s < zone.to)?.lanes ?? 4
const apex = () => new RaceSim(carStats('apex', NO_UPGRADES))

describe('the route', () => {
  test('it is built the same way every time and covers every zone', () => {
    const a = buildTrack()
    const b = buildTrack()
    expect(a).toBe(b)
    expect(a.count * 2).toBeGreaterThan(TRACK_LENGTH)
    expect(ZONES.map((zone) => zoneIdAt(zone.from + 10))).toEqual(['highway', 'mountain', 'city'])
    expect(lanesAt(100)).toBe(4)
    expect(lanesAt(3500)).toBe(3)
    expect(lanesAt(2400)).toBeGreaterThan(3)
    expect(lanesAt(2400)).toBeLessThan(4)
  })

  test('the mountain pass climbs and has sharper bends than the highway', () => {
    const track = buildTrack()
    const peak = (from: number, to: number) => {
      let max = 0
      for (let s = from; s < to; s += 4) max = Math.max(max, Math.abs(sampleTrack(track, s).curvature))
      return max
    }
    expect(peak(2500, 4900)).toBeGreaterThan(peak(0, 2300) * 2)
    expect(sampleTrack(track, 3600).y).toBeGreaterThan(sampleTrack(track, 100).y + 30)
    // no bend is sharper than the road can be drawn
    expect(peak(0, TRACK_LENGTH)).toBeLessThan(1 / 100)
  })

  test('points to the right of the road are to the right in the world', () => {
    const track = buildTrack()
    const centre = worldAt(track, 50, 0)
    const right = worldAt(track, 50, 3)
    expect(right.x).toBeGreaterThan(centre.x) // heading 0 faces -z, so right is +x
  })
})

describe('traffic and pickups', () => {
  test('every row leaves a lane open, and nothing is placed where the road changes width', () => {
    const traffic = buildTraffic()
    expect(traffic.length).toBeGreaterThan(80)
    // Group cars into rows (cars less than 14 m apart belong to one row) and check that a lane is always free.
    const sorted = [...traffic].sort((x, y) => x.s - y.s)
    const rows: Array<typeof traffic> = []
    for (const car of sorted) {
      const row = rows[rows.length - 1]
      if (row && car.s - row[row.length - 1].s < 14) row.push(car)
      else rows.push([car])
    }
    for (const row of rows) expect(new Set(row.map((car) => car.lane)).size).toBeLessThan(zoneAtLanes(row[0].s))
    for (const car of traffic) {
      expect(Math.abs(car.d)).toBeLessThan(halfWidthAt(car.s))
      for (const zone of ZONES.slice(1)) expect(Math.abs(car.s - zone.from)).toBeGreaterThan(100)
    }
  })

  test('cars in one lane share a speed, so they never run into each other', () => {
    const byLane = new Map<string, number>()
    for (const car of buildTraffic()) {
      const key = `${zoneIdAt(car.s)}:${car.lane}`
      expect(byLane.get(key) ?? car.speed).toBe(car.speed)
      byLane.set(key, car.speed)
    }
  })

  test('there are nitro pickups along the whole route', () => {
    const pickups = buildPickups()
    expect(pickups.length).toBeGreaterThan(20)
    expect(pickups.every((pickup) => !pickup.taken)).toBe(true)
  })
})

describe('driving', () => {
  test('the car accelerates on its own, brakes and cannot go backwards', () => {
    const sim = apex()
    sim.start()
    for (let i = 0; i < 300; i += 1) sim.step(1 / 60, NO_INPUT)
    const cruising = sim.car.v
    expect(cruising).toBeGreaterThan(40)
    expect(cruising).toBeLessThanOrEqual(sim.stats.topSpeed + 0.5)
    for (let i = 0; i < 600; i += 1) sim.step(1 / 60, { ...NO_INPUT, brake: true })
    expect(sim.car.v).toBe(0)
  })

  test('steering moves the car sideways, and the walls hold it on the road', () => {
    const sim = apex()
    sim.start()
    for (let i = 0; i < 120; i += 1) sim.step(1 / 60, { ...NO_INPUT, steer: 1 })
    expect(sim.car.d).toBeGreaterThan(2)
    for (let i = 0; i < 400; i += 1) sim.step(1 / 60, { ...NO_INPUT, steer: 1 })
    expect(Math.abs(sim.car.d)).toBeLessThanOrEqual(halfWidthAt(sim.car.s))
  })

  test('nitro makes the car faster than its top speed, uses up the meter, and a pickup refills it', () => {
    const sim = apex()
    sim.start()
    sim.car.v = sim.stats.topSpeed
    sim.car.nitro = 100
    const before = sim.car.nitro
    for (let i = 0; i < 180; i += 1) sim.step(1 / 60, { ...NO_INPUT, nitro: true })
    expect(sim.car.v).toBeGreaterThan(sim.stats.topSpeed * 1.1)
    expect(sim.car.nitro).toBeLessThan(before)
    sim.car.nitro = 0
    sim.step(1 / 60, { ...NO_INPUT, nitro: true })
    expect(sim.car.boosting).toBe(false) // an empty meter gives no boost
    const pickup = sim.pickups[0]
    sim.car.s = pickup.s
    sim.car.d = pickup.d
    sim.step(1 / 60, NO_INPUT)
    expect(pickup.taken).toBe(true)
    expect(sim.car.nitro).toBeGreaterThan(25)
    expect(sim.drainEvents().some((event) => event.type === 'pickup')).toBe(true)
  })

  test('braking while steering at speed drifts, and drifting charges the nitro', () => {
    const sim = apex()
    sim.start()
    for (let i = 0; i < 240; i += 1) sim.step(1 / 60, NO_INPUT)
    sim.car.nitro = 10
    for (let i = 0; i < 40; i += 1) sim.step(1 / 60, { steer: 1, brake: true, nitro: false })
    expect(sim.car.drifting).toBe(true)
    expect(sim.car.nitro).toBeGreaterThan(10)
  })

  test('hitting a car slows you down and counts a crash; you are then briefly protected', () => {
    const sim = apex()
    sim.start()
    for (let i = 0; i < 200; i += 1) sim.step(1 / 60, NO_INPUT)
    const target = sim.traffic.find((car) => car.s > sim.car.s + 200) ?? sim.traffic[5]
    sim.car.s = target.s - 4
    sim.car.d = target.d
    const speed = sim.car.v
    sim.step(1 / 60, NO_INPUT)
    expect(sim.crashes).toBe(1)
    expect(sim.car.v).toBeLessThan(speed * 0.7)
    expect(sim.car.invulnerable).toBeGreaterThan(0)
    sim.car.d = target.d
    sim.car.s = target.s - 3
    sim.step(1 / 60, NO_INPUT)
    expect(sim.crashes).toBe(1) // protected for a moment, no second hit
    expect(sim.drainEvents().some((event) => event.type === 'crash')).toBe(true)
  })
})

describe('checkpoints, finishing and the clock', () => {
  test('a checkpoint adds time once, and the line is a win', () => {
    const sim = apex()
    sim.start()
    sim.car.s = CHECKPOINTS[0] - 1
    sim.car.v = 50
    const before = sim.timeLeft
    sim.step(1 / 60, NO_INPUT)
    sim.step(1 / 60, NO_INPUT)
    expect(sim.checkpointsPassed).toBe(1)
    expect(sim.timeLeft).toBeGreaterThan(before + 20)
    sim.car.s = TRACK_LENGTH - 0.5
    sim.step(1 / 60, NO_INPUT)
    expect(sim.status).toBe('won')
    expect(sim.drainEvents().map((event) => event.type)).toContain('finish')
  })

  test('running out of time loses, and a stopped clock does nothing', () => {
    const sim = apex()
    sim.step(1, NO_INPUT) // not started: nothing moves
    expect(sim.elapsed).toBe(0)
    sim.start()
    for (let i = 0; i < START_TIME * 60 + 10 && sim.status === 'running'; i += 1) sim.step(1 / 60, { ...NO_INPUT, brake: true })
    expect(sim.status).toBe('lost')
    expect(sim.timeLeft).toBe(0)
    const stopped = sim.elapsed
    sim.step(1, NO_INPUT)
    expect(sim.elapsed).toBe(stopped)
  })

  test('a computer driver can finish the whole route, and driving badly loses', () => {
    const good = apex()
    runRace(good)
    expect(good.status).toBe('won')
    expect(good.checkpointsPassed).toBe(CHECKPOINTS.length)
    const slow = apex()
    slow.start()
    for (let i = 0; i < 90 * 60 && slow.status === 'running'; i += 1) slow.step(1 / 60, { steer: 0, brake: i % 4 !== 0, nitro: false })
    expect(slow.status).toBe('lost')
  })

  test('the same inputs always give the same race', () => {
    const run = () => {
      const sim = apex()
      runRace(sim, { maxSeconds: 60 })
      return [sim.car.s.toFixed(3), sim.car.d.toFixed(3), sim.crashes]
    }
    expect(run()).toEqual(run())
  })
})

describe('cars, upgrades and the garage', () => {
  test('each upgrade level makes the car measurably better', () => {
    const base = carStats('apex', NO_UPGRADES)
    const up = carStats('apex', { speed: 3, handling: 3, acceleration: 3, nitro: 3 })
    expect(up.topSpeed).toBeGreaterThan(base.topSpeed)
    expect(up.accel).toBeGreaterThan(base.accel)
    expect(up.handling).toBeGreaterThan(base.handling)
    expect(up.nitroUse).toBeLessThan(base.nitroUse)
    expect(up.nitroSpeed).toBeGreaterThan(base.nitroSpeed)
    expect(carStats('phantom', NO_UPGRADES).topSpeed).toBeGreaterThan(carStats('apex', NO_UPGRADES).topSpeed)
  })

  test('upgrades cost more each level, need enough coins, and stop at the maximum', () => {
    expect(upgradeCost(1)).toBeGreaterThan(upgradeCost(0))
    const poor = freshSave()
    expect(buyUpgrade(poor, 'apex', 'speed')).toMatchObject({ ok: false })
    const rich = { ...freshSave(), coins: 100_000 }
    let save = rich
    for (let i = 0; i < MAX_UPGRADE_LEVEL; i += 1) {
      const bought = buyUpgrade(save, 'apex', 'speed')
      expect(bought.ok).toBe(true)
      if (bought.ok) save = bought.save
    }
    expect(save.upgrades.apex.speed).toBe(MAX_UPGRADE_LEVEL)
    expect(buyUpgrade(save, 'apex', 'speed')).toMatchObject({ ok: false, message: expect.stringContaining('maximum') })
    expect(buyUpgrade(save, 'viper', 'speed')).toMatchObject({ ok: false }) // a car you do not own
    expect(save.coins).toBeLessThan(100_000)
  })

  test('buying a car needs coins, and the car is then yours and selected', () => {
    expect(buyCar(freshSave(), 'viper')).toMatchObject({ ok: false })
    const bought = buyCar({ ...freshSave(), coins: 5000 }, 'viper')
    expect(bought.ok && bought.save.ownedCars).toContain('viper')
    expect(bought.ok && bought.save.selectedCar).toBe('viper')
    expect(bought.ok && bought.save.coins).toBe(5000 - (CARS.find((car) => car.id === 'viper')?.price ?? 0))
    expect(buyCar(bought.ok ? bought.save : freshSave(), 'viper')).toMatchObject({ ok: false })
  })

  test('winning pays much more than crashing out, and spare time adds a bonus', () => {
    const base = { time: 100, distance: TRACK_LENGTH, topSpeed: 70, crashes: 0, checkpoints: 4 }
    expect(rewardFor({ ...base, won: true }, 10)).toBeGreaterThan(rewardFor({ ...base, won: true }, 0))
    expect(rewardFor({ ...base, won: true }, 0)).toBeGreaterThan(rewardFor({ ...base, won: false, distance: 3000 }, 0) * 3)
  })

  test('saved data is validated: a broken or edited save cannot break the game', () => {
    expect(sanitizeSave(null)).toEqual(freshSave())
    const messy = sanitizeSave({ coins: -5, ownedCars: ['ghost', 'viper'], selectedCar: 'phantom', colors: { apex: 'nope', viper: COLORS[2].id }, upgrades: { apex: { speed: 99, handling: -3, acceleration: 'x', nitro: 2 } }, settings: { quality: 'ultra', sound: 'yes' } })
    expect(messy.coins).toBe(0)
    expect(messy.ownedCars).toEqual(['apex', 'viper'])
    expect(messy.selectedCar).toBe('apex') // not owned, so it falls back
    expect(messy.colors).toEqual({ viper: COLORS[2].id })
    expect(messy.upgrades.apex).toEqual({ speed: MAX_UPGRADE_LEVEL, handling: 0, acceleration: 0, nitro: 2 })
    expect(messy.settings.quality).toBe('medium')
    window.localStorage.setItem(SAVE_KEY, '{not json')
    expect(loadSave()).toEqual(freshSave())
    writeSave({ ...freshSave(), coins: 77 })
    expect(loadSave().coins).toBe(77)
  })
})

describe('game flow', () => {
  const finishRace = (game: GameController) => {
    for (let i = 0; i < 400 * 60 && game.screen === 'racing'; i += 1) {
      game.input = { ...game.input }
      game.update(1 / 60)
    }
  }

  test('menu to race to result and back, with the countdown, pause and restart', () => {
    const game = new GameController({ persist: false })
    expect(game.screen).toBe('loading')
    game.play()
    expect(game.screen).toBe('loading') // cannot start before loading is done
    game.ready()
    expect(game.screen).toBe('menu')
    game.go('garage')
    expect(game.screen).toBe('garage')
    game.go('menu')

    game.play()
    expect(game.screen).toBe('countdown')
    game.update(1)
    expect(game.sim.status).toBe('ready') // the car does not move during the countdown
    game.update(2.5)
    expect(game.screen).toBe('racing')
    expect(game.sim.status).toBe('running')

    game.pause()
    expect(game.screen).toBe('paused')
    const frozen = game.sim.elapsed
    game.update(5)
    expect(game.sim.elapsed).toBe(frozen)
    game.resume()
    expect(game.screen).toBe('racing')

    finishRace(game) // nobody steers or brakes: the clock runs out
    expect(game.screen).toBe('result')
    expect(game.summary?.won).toBe(false)
    expect(game.summary?.reason).toBe('time')
    expect(game.save.races).toBe(1)

    game.restart()
    expect(game.screen).toBe('countdown')
    expect(game.sim.status).toBe('ready')
    expect(game.sim.car.s).toBe(0)
    game.pause()
    game.toMenu()
    expect(game.screen).toBe('menu')
  })

  test('a finished race pays coins that can be spent in the garage', () => {
    const game = new GameController({ persist: false })
    game.ready()
    game.play()
    game.update(3.1)
    game.sim.car.s = TRACK_LENGTH - 5
    game.sim.car.v = 60
    game.update(0.5)
    expect(game.screen).toBe('result')
    expect(game.summary?.won).toBe(true)
    expect(game.summary?.newBest).toBe(true)
    expect(game.save.coins).toBe(game.summary?.coins ?? -1)
    expect(game.save.wins).toBe(1)
    expect(game.purchaseUpgrade('speed')).toBe(true)
    expect(game.save.upgrades.apex.speed).toBe(1)
    expect(game.stats().topSpeed).toBeGreaterThan(carStats('apex', NO_UPGRADES).topSpeed)
  })

  test('settings and progress are saved, and reset clears progress but keeps settings', () => {
    window.localStorage.clear()
    const game = new GameController()
    game.ready()
    game.updateSettings({ quality: 'low', sound: false })
    game.chooseColor(COLORS[3].id)
    expect(loadSave().settings.quality).toBe('low')
    expect(loadSave().colors.apex).toBe(COLORS[3].id)
    game.resetProgress()
    expect(loadSave().colors).toEqual({})
    expect(loadSave().settings.quality).toBe('low')
  })

  test('you cannot leave a race by going to another screen', () => {
    const game = new GameController({ persist: false })
    game.ready()
    game.play()
    game.go('settings')
    expect(game.screen).toBe('countdown')
  })
})
