import { afterEach, describe, expect, test } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { CARS, COLORS, TRACK_LENGTH } from '../src/game/config'
import { GameController } from '../src/game/controller'
import { SAVE_KEY, freshSave, loadSave } from '../src/game/save'
import type { GameView, ViewFactory } from '../src/game/three/view'
import ArcStreetRacing from '../src/game/ui/GameApp'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

/** A view that draws nothing: the screens and rules are what is under test here. */
function stubView() {
  const calls = { frames: 0, events: 0, quality: [] as string[], disposed: 0 }
  const factory: ViewFactory = async (_canvas, _controller, onProgress) => {
    onProgress?.(0.5, 'Halfway')
    onProgress?.(1, 'Ready')
    const view: GameView = {
      resize: () => undefined,
      render: () => {
        calls.frames += 1
      },
      handleEvent: () => {
        calls.events += 1
      },
      setQuality: (quality) => calls.quality.push(quality),
      dispose: () => {
        calls.disposed += 1
      },
    }
    return view
  }
  return { factory, calls }
}

async function start(save = freshSave()) {
  const game = new GameController({ save, persist: true })
  const view = stubView()
  render(<ArcStreetRacing controller={game} createView={view.factory} />)
  await screen.findByRole('button', { name: /^Play$/ }, { timeout: 5000 })
  return { game, view }
}

const tick = (game: GameController, seconds: number) => act(() => game.update(seconds))
const pointer = (name: string, down: boolean) => fireEvent[down ? 'pointerDown' : 'pointerUp'](screen.getByRole('button', { name }), { pointerId: 1 })

describe('menus', () => {
  test('loading shows progress, then the main menu with every option and the Arc label', async () => {
    const game = new GameController({ save: freshSave(), persist: false })
    render(<ArcStreetRacing controller={game} createView={stubView().factory} />)
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy()
    await screen.findByRole('button', { name: /^Play$/ })
    for (const name of ['Garage', 'Settings', 'How to Play', 'About']) expect(screen.getByRole('button', { name })).toBeTruthy()
    expect(screen.getAllByText(/Built on Arc/i).length).toBeGreaterThan(0)
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(document.body.textContent).not.toMatch(/wallet connect|connect wallet/i)
  })

  test('how to play, about and back all work', async () => {
    const { game } = await start()
    fireEvent.click(screen.getByRole('button', { name: 'How to Play' }))
    expect(screen.getByText(/Reach the finish line before the clock runs out/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(game.screen).toBe('menu')
    fireEvent.click(screen.getByRole('button', { name: 'About' }))
    expect(screen.getByText(/does not connect to a wallet/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: /^Play$/ })).toBeTruthy()
  })

  test('every setting works and is saved', async () => {
    const { game, view } = await start()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Sound' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Vibration' }))
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Graphics quality' })).getByRole('radio', { name: 'High' }))
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Steering sensitivity' })).getByRole('radio', { name: 'Sharp' }))
    expect(game.save.settings).toEqual({ sound: false, vibration: false, quality: 'high', sensitivity: 'sharp' })
    expect(loadSave().settings.quality).toBe('high')
    expect(view.calls.quality).toEqual(['high'])
    expect(screen.getByRole('switch', { name: 'Sound' }).getAttribute('aria-checked')).toBe('false')
  })

  test('resetting progress asks first, and keeps the settings', async () => {
    const save = { ...freshSave(), coins: 900 }
    const { game } = await start(save)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('button', { name: /Reset coins/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep my progress' }))
    expect(game.save.coins).toBe(900)
    fireEvent.click(screen.getByRole('button', { name: /Reset coins/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Erase it' }))
    expect(game.save.coins).toBe(0)
  })
})

describe('garage', () => {
  test('colours, upgrades and cars can be changed, and coins are only spent when you can afford it', async () => {
    const { game } = await start({ ...freshSave(), coins: 400 })
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    fireEvent.click(screen.getByRole('button', { name: COLORS[1].name }))
    expect(game.colorId).toBe(COLORS[1].id)
    expect(screen.getByRole('button', { name: COLORS[1].name }).getAttribute('aria-pressed')).toBe('true')

    const speed = screen.getByRole('button', { name: /Upgrade Speed for/ })
    const before = game.stats().topSpeed
    fireEvent.click(speed)
    expect(game.save.upgrades.apex.speed).toBe(1)
    expect(game.stats().topSpeed).toBeGreaterThan(before)
    expect(game.save.coins).toBeLessThan(400)
    // Out of coins for the next level: the button is disabled and nothing happens.
    const next = screen.getByRole('button', { name: /Upgrade Speed for/ }) as HTMLButtonElement
    expect(next.disabled).toBe(true)
    expect((screen.getByRole('button', { name: `Buy ${CARS[1].name} for ${CARS[1].price} coins` }) as HTMLButtonElement).disabled).toBe(true)
  })

  test('with enough coins a new car can be bought and is then selected', async () => {
    const { game } = await start({ ...freshSave(), coins: 5000 })
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    fireEvent.click(screen.getByRole('button', { name: `Buy ${CARS[1].name} for ${CARS[1].price} coins` }))
    expect(game.save.selectedCar).toBe(CARS[1].id)
    expect(screen.getByRole('button', { name: `${CARS[1].name} selected` })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: `Select ${CARS[0].name}` }))
    expect(game.save.selectedCar).toBe(CARS[0].id)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(game.screen).toBe('menu')
  })
})

describe('a race from the menu to the result and back', () => {
  test('countdown, controls, pause, restart and the main menu', async () => {
    const { game, view } = await start()
    fireEvent.click(screen.getByRole('button', { name: /^Play$/ }))
    expect(game.screen).toBe('countdown')
    expect(screen.getByText('3')).toBeTruthy()
    tick(game, 1.1)
    expect(await screen.findByText('2')).toBeTruthy()
    tick(game, 2.2)
    await waitFor(() => expect(game.screen).toBe('racing'))
    expect(await screen.findByText('GO!')).toBeTruthy()
    expect(screen.getByLabelText('Time left')).toBeTruthy()
    expect(view.calls.frames).toBeGreaterThan(0)

    // The touch controls report what is held, and let go when the finger lifts.
    pointer('Steer left', true)
    expect(game.input.steer).toBe(-1)
    pointer('Steer right', true)
    expect(game.input.steer).toBe(0) // both held: they cancel
    pointer('Steer left', false)
    expect(game.input.steer).toBe(1)
    pointer('Steer right', false)
    pointer('Brake', true)
    pointer('Nitro', true)
    expect(game.input).toMatchObject({ brake: true, nitro: true, steer: 0 })
    pointer('Brake', false)
    pointer('Nitro', false)
    expect(game.input).toMatchObject({ brake: false, nitro: false })

    // Keys work too.
    fireEvent.keyDown(window, { code: 'ArrowLeft' })
    expect(game.input.steer).toBe(-1)
    fireEvent.keyUp(window, { code: 'ArrowLeft' })
    expect(game.input.steer).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    expect(screen.getByRole('dialog', { name: 'Paused' })).toBeTruthy()
    const frozen = game.sim.elapsed
    tick(game, 3)
    expect(game.sim.elapsed).toBe(frozen)
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(game.screen).toBe('racing')

    fireEvent.keyDown(window, { code: 'Escape' })
    expect(game.screen).toBe('paused')
    fireEvent.click(screen.getByRole('button', { name: 'Restart race' }))
    expect(game.screen).toBe('countdown')
    expect(game.sim.car.s).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    fireEvent.click(screen.getByRole('button', { name: 'Main menu' }))
    expect(screen.getByRole('button', { name: /^Play$/ })).toBeTruthy()
  }, 15_000)

  test('winning shows the result and coins, then Race again starts a new race and Main menu goes home', async () => {
    const { game } = await start()
    fireEvent.click(screen.getByRole('button', { name: /^Play$/ }))
    tick(game, 3.2)
    await waitFor(() => expect(game.screen).toBe('racing'))
    act(() => {
      game.sim.car.s = TRACK_LENGTH - 4
      game.sim.car.v = 60
    })
    const dialog = await screen.findByRole('dialog', { name: 'You won' }, { timeout: 5000 })
    expect(within(dialog).getByText('You won!')).toBeTruthy()
    expect(within(dialog).getByText(/Coins earned/)).toBeTruthy()
    expect(within(dialog).getByText(/\+\d+/)).toBeTruthy()
    expect(game.save.coins).toBeGreaterThan(0)
    expect(JSON.parse(window.localStorage.getItem(SAVE_KEY) ?? '{}').wins).toBe(1)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Race again' }))
    expect(game.screen).toBe('countdown')
    expect(screen.queryByRole('dialog', { name: 'You won' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    fireEvent.click(screen.getByRole('button', { name: 'Main menu' }))
    expect(game.screen).toBe('menu')
  }, 15_000)

  test('running out of time shows the lose screen with a way back', async () => {
    const { game } = await start()
    fireEvent.click(screen.getByRole('button', { name: /^Play$/ }))
    tick(game, 3.2)
    await waitFor(() => expect(game.screen).toBe('racing'))
    act(() => {
      game.sim.timeLeft = 0.02
    })
    const dialog = await screen.findByRole('dialog', { name: 'Time is up' }, { timeout: 5000 })
    expect(within(dialog).getByText("Time's up")).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Main menu' }))
    expect(game.screen).toBe('menu')
  }, 15_000)
})

describe('when the game cannot start', () => {
  test('a graphics failure is explained and Try again loads the game', async () => {
    let attempts = 0
    const flaky: ViewFactory = async (canvas, controller, onProgress) => {
      attempts += 1
      if (attempts === 1) throw new Error('Error creating WebGL context.')
      return stubView().factory(canvas, controller, onProgress)
    }
    const game = new GameController({ save: freshSave(), persist: false })
    render(<ArcStreetRacing controller={game} createView={flaky} />)
    expect(await screen.findByText(/could not start 3D graphics/)).toBeTruthy()
    expect(game.screen).toBe('loading')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('button', { name: /^Play$/ })
    expect(attempts).toBe(2)
  })

  test('leaving the game turns the view off', async () => {
    const game = new GameController({ save: freshSave(), persist: false })
    const view = stubView()
    const { unmount } = render(<ArcStreetRacing controller={game} createView={view.factory} />)
    await screen.findByRole('button', { name: /^Play$/ })
    unmount()
    expect(view.calls.disposed).toBe(1)
  })
})

describe('the game inside the app', () => {
  test('/racing opens the game without any wallet screen, and says so plainly when the device has no 3D graphics', async () => {
    const { default: App } = await import('../src/App')
    const { Providers } = await import('../src/providers')
    window.history.pushState({}, '', '/racing')
    render(
      <Providers>
        <App />
      </Providers>,
    )
    // This test environment has no WebGL, which is exactly the "cannot draw 3D" case.
    expect(await screen.findByText(/could not start 3D graphics/, {}, { timeout: 15_000 })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Connect Wallet/i)
    window.history.pushState({}, '', '/')
  }, 20_000)
})
