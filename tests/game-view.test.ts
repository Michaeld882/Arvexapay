import { beforeAll, describe, expect, test } from 'bun:test'
import { Mesh, type BufferGeometry, type Object3D } from 'three'
import { GameController } from '../src/game/controller'
import { createThreeView, type GameView, type RendererLike } from '../src/game/three/view'
import { QUALITY, TRACK_LENGTH } from '../src/game/config'
import { freshSave } from '../src/game/save'
import { drive } from './gameDriver'

/** A drawing surface that accepts every canvas call and draws nothing, so textures can be built without a browser. */
function stubCanvas(): void {
  const noop = new Proxy(() => undefined, { get: (_t, key) => (key === 'canvas' ? undefined : noop), apply: () => noop }) as unknown as CanvasRenderingContext2D
  const gradient = { addColorStop: () => undefined }
  const context = new Proxy({}, { get: (_t, key) => (key === 'createLinearGradient' || key === 'createRadialGradient' ? () => gradient : key === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => undefined), set: () => true })
  HTMLCanvasElement.prototype.getContext = (() => context ?? noop) as never
}

const drawn = { frames: 0, last: undefined as unknown }
const renderer: RendererLike = {
  setPixelRatio: () => undefined,
  setSize: () => undefined,
  render: (scene) => {
    drawn.frames += 1
    drawn.last = scene
  },
  dispose: () => undefined,
  toneMapping: 0,
  toneMappingExposure: 1,
}

let view: GameView
let controller: GameController
const progress: Array<[number, string]> = []

beforeAll(async () => {
  stubCanvas()
  const save = freshSave()
  save.settings.quality = 'low'
  controller = new GameController({ save, persist: false })
  view = await createThreeView(document.createElement('canvas'), controller, (fraction, label) => progress.push([fraction, label]), { createRenderer: () => renderer })
  view.resize(844, 390)
}, 60_000)

describe('the 3D scene', () => {
  test('loading reports its progress from start to ready', () => {
    expect(progress[0][0]).toBeLessThan(0.2)
    expect(progress[progress.length - 1]).toEqual([1, 'Ready'])
    expect(progress.map(([fraction]) => fraction)).toEqual([...progress.map(([fraction]) => fraction)].sort((a, b) => a - b))
  })

  test('every frame of a whole race draws without errors', () => {
    controller.ready()
    controller.play()
    const scene = { lastCamera: undefined as Object3D | undefined }
    void scene
    let frames = 0
    for (let i = 0; i < 60 * 150 && controller.screen !== 'result'; i += 1) {
      if (controller.screen === 'racing') controller.input = drive(controller.sim)
      controller.update(1 / 60)
      for (const event of controller.takeEvents()) view.handleEvent(event)
      if (i % 3 === 0) {
        view.render(1 / 20)
        frames += 1
      }
    }
    expect(frames).toBeGreaterThan(300)
    expect(drawn.frames).toBeGreaterThanOrEqual(frames)
    view.render(1 / 60) // the result screen camera
    expect(['result', 'racing']).toContain(controller.screen)
  }, 60_000)

  test('menu, garage and quality changes keep drawing', () => {
    const before = drawn.frames
    controller.toMenu()
    view.render(1 / 60)
    controller.go('garage')
    controller.chooseCar('apex')
    controller.chooseColor('red')
    view.render(1 / 60)
    view.setQuality('high')
    view.setQuality('low')
    view.render(1 / 60)
    expect(drawn.frames).toBe(before + 3)
  })

  test('the scene stays light enough for a phone', () => {
    let triangles = 0
    let meshes = 0
    const scene = drawn.last as Object3D
    scene.traverse((object) => {
      const mesh = object as Mesh
      if (!(mesh as { isMesh?: boolean }).isMesh) return
      meshes += 1
      const geometry = mesh.geometry as BufferGeometry
      const count = (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3
      triangles += count * ((mesh as unknown as { count?: number }).count ?? 1)
    })
    expect(meshes).toBeGreaterThan(100)
    // Everything that exists in the world, before the camera discards what it cannot see.
    console.log('SCENE', meshes, 'meshes', Math.round(triangles), 'triangles')
    expect(triangles).toBeLessThan(2_500_000)
    expect(QUALITY.low.density).toBeLessThan(QUALITY.high.density)
    expect(TRACK_LENGTH).toBeGreaterThan(0)
  })

  test('the view can be shut down', () => {
    expect(() => view.dispose()).not.toThrow()
  })
})

describe('the road surface', () => {
  test('every road triangle faces up, so the road is visible from the car', async () => {
    const { buildTrack } = await import('../src/game/track')
    const { buildRoad } = await import('../src/game/three/roadMesh')
    const { roadTexture } = await import('../src/game/three/textures')
    const road = buildRoad(buildTrack(), { lanes4: roadTexture(4), lanes3: roadTexture(3), plain: roadTexture(0) })
    const first = road.group.children[0] as Mesh
    const normals = first.geometry.getAttribute('normal')
    expect(normals.count).toBeGreaterThan(10)
    for (let i = 0; i < normals.count; i += 1) expect(normals.getY(i)).toBeGreaterThan(0.5)
    // and the triangles are wound counter-clockwise when seen from above
    const position = first.geometry.getAttribute('position')
    const index = first.geometry.index as { array: ArrayLike<number> }
    const [a, b, c] = [index.array[0], index.array[1], index.array[2]]
    const ux = position.getX(b) - position.getX(a)
    const uz = position.getZ(b) - position.getZ(a)
    const vx = position.getX(c) - position.getX(a)
    const vz = position.getZ(c) - position.getZ(a)
    expect(vx * uz - vz * ux).toBeGreaterThan(0) // y component of (b-a)x(c-a) is uz*vx - ux*vz
    road.dispose()
  })
})
