import { ACESFilmicToneMapping, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PMREMGenerator, PerspectiveCamera, Scene, SpotLight, TorusGeometry, Vector3, WebGLRenderer } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { CARS, COLORS, QUALITY, type Quality } from '@/game/config'
import type { GameController } from '@/game/controller'
import { clamp, lerp } from '@/game/rng'
import type { SimEvent } from '@/game/sim'
import { sampleTrack, buildTrack, type Track } from '@/game/track'
import { buildPlayerCar, buildTrafficCar, disposeTrafficCache, type PlayerCar } from '@/game/three/carModel'
import { Effects } from '@/game/three/effects'
import { buildLandmarks, type Landmarks } from '@/game/three/landmarks'
import { buildRoad, type RoadTextures } from '@/game/three/roadMesh'
import { buildScenery, type Scenery } from '@/game/three/scenery'
import { Sky } from '@/game/three/sky'
import { roadTexture, softDot, windowTexture } from '@/game/three/textures'
import type { Texture } from 'three'

/** What the game needs from a 3D view. Tests use a stand-in, so the rules never depend on a graphics card. */
export interface GameView {
  resize: (width: number, height: number) => void
  render: (dt: number) => void
  handleEvent: (event: SimEvent) => void
  setQuality: (quality: Quality) => void
  dispose: () => void
}
export type ViewFactory = (canvas: HTMLCanvasElement, controller: GameController, onProgress?: (fraction: number, label: string) => void) => Promise<GameView>

/** The part of the renderer the view uses. Tests pass a stand-in so the scene can be built without a graphics card. */
export type RendererLike = Pick<WebGLRenderer, 'setPixelRatio' | 'setSize' | 'render' | 'dispose' | 'toneMapping' | 'toneMappingExposure'>
export interface ViewDeps {
  createRenderer?: (canvas: HTMLCanvasElement, antialias: boolean) => RendererLike
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

interface Pose {
  x: number
  y: number
  z: number
  heading: number
  pitch: number
}
const poseScratch = { x: 0, y: 0, z: 0, heading: 0, curvature: 0 }
const poseAhead = { x: 0, y: 0, z: 0, heading: 0, curvature: 0 }

function poseAt(track: Track, s: number, d: number, out: Pose): Pose {
  const p = sampleTrack(track, s, poseScratch)
  const q = sampleTrack(track, s + 3, poseAhead)
  out.x = p.x + Math.cos(p.heading) * d
  out.z = p.z + Math.sin(p.heading) * d
  out.y = p.y
  out.heading = p.heading
  out.pitch = Math.atan2(q.y - p.y, 3)
  return out
}

export async function createThreeView(canvas: HTMLCanvasElement, controller: GameController, onProgress?: (fraction: number, label: string) => void, deps: ViewDeps = {}): Promise<GameView> {
  const track = buildTrack()
  let quality = QUALITY[controller.save.settings.quality]
  const step = async (fraction: number, label: string) => {
    onProgress?.(fraction, label)
    await nextFrame()
  }

  await step(0.05, 'Starting the engine')
  const renderer: RendererLike = deps.createRenderer?.(canvas, quality.antialias) ?? new WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance', alpha: false })
  let pixelRatio = Math.min(window.devicePixelRatio || 1, quality.pixelRatio)
  renderer.setPixelRatio(pixelRatio)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const scene = new Scene()
  const camera = new PerspectiveCamera(62, 16 / 9, 0.3, 1900)
  scene.add(camera)

  await step(0.15, 'Painting the sky')
  const sky = new Sky(scene, quality.drawDistance)
  if (controller.save.settings.quality !== 'low') {
    const pmrem = new PMREMGenerator(renderer as WebGLRenderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
  }

  await step(0.3, 'Building the road')
  const textures: RoadTextures = { lanes4: roadTexture(4), lanes3: roadTexture(3), plain: roadTexture(0) }
  const road = buildRoad(track, textures)
  scene.add(road.group)

  await step(0.5, 'Planting trees and mountains')
  const windows = windowTexture()
  const scenery: Scenery = buildScenery(track, quality, windows)
  scene.add(scenery.group)

  await step(0.7, 'Putting up the signs')
  const landmarks: Landmarks = buildLandmarks(track, quality.density)
  scene.add(landmarks.group)

  await step(0.85, 'Tuning the cars')
  const dot: Texture = softDot()
  const effects = new Effects(quality.particles, dot)
  effects.lines.attach(camera)
  scene.add(effects.group)

  let carId = ''
  let colorId = ''
  let player: PlayerCar | undefined
  const playerSlot = new Group()
  scene.add(playerSlot)
  const headlight = new SpotLight(0xfff0d0, 0, 110, 0.5, 0.7, 1.2)
  headlight.position.set(0, 1, -2)
  headlight.target.position.set(0, 0.5, -30)
  playerSlot.add(headlight, headlight.target)
  const cheap = () => controller.save.settings.quality === 'low'
  const syncCar = () => {
    const wanted = controller.save.selectedCar
    const color = controller.colorId
    if (wanted !== carId) {
      if (player) {
        playerSlot.remove(player.group)
        player.dispose()
      }
      const def = CARS.find((car) => car.id === wanted) ?? CARS[0]
      player = buildPlayerCar(def, (COLORS.find((c) => c.id === color) ?? COLORS[0]).hex, dot, cheap())
      playerSlot.add(player.group)
      carId = wanted
      colorId = color
    } else if (color !== colorId && player) {
      player.setColor((COLORS.find((c) => c.id === color) ?? COLORS[0]).hex)
      colorId = color
    }
  }
  syncCar()

  // Traffic and pickups are created when they first come near, and hidden again when they are far.
  const trafficMeshes = new Map<number, Group>()
  const pickupMeshes = new Map<number, Mesh>()
  const pickupGeometry = new CylinderGeometry(0.34, 0.34, 1.1, 10)
  const ringGeometry = new TorusGeometry(0.62, 0.05, 6, 20)
  const pickupMaterial = new MeshBasicMaterial({ color: 0x2cf5a6 })
  const ringMaterial = new MeshBasicMaterial({ color: 0x9ff8ff })

  const pose: Pose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 }
  const cameraTarget = new Vector3()
  const cameraGoal = new Vector3()
  let shake = 0
  let orbit = 0
  let fov = 62
  let lastSkyAt = -1
  let slowFrames = 0
  let lastCheckpoints = -1
  let roll = 0
  const ahead = new Vector3()

  await step(1, 'Ready')

  const view: GameView = {
    resize: (width, height) => {
      renderer.setSize(width, height, false)
      camera.aspect = width / Math.max(1, height)
      camera.updateProjectionMatrix()
    },
    handleEvent: (event) => {
      if (event.type === 'crash') {
        shake = Math.max(shake, 0.6 + event.strength * 0.7)
        for (let i = 0; i < 14; i += 1) effects.fire.emit(pose.x, pose.y + 0.8, pose.z, (Math.random() - 0.5) * 12, Math.random() * 7, (Math.random() - 0.5) * 12, 0.5, 0.6, 0, 0xffb347)
      } else if (event.type === 'scrape') {
        shake = Math.max(shake, 0.25)
        for (let i = 0; i < 8; i += 1) effects.fire.emit(pose.x, pose.y + 0.5, pose.z, (Math.random() - 0.5) * 8, Math.random() * 5, (Math.random() - 0.5) * 8, 0.35, 0.4, 0, 0xffd27a)
      } else if (event.type === 'pickup') {
        for (let i = 0; i < 18; i += 1) effects.fire.emit(pose.x, pose.y + 1, pose.z, (Math.random() - 0.5) * 9, 2 + Math.random() * 6, (Math.random() - 0.5) * 9, 0.7, 0.7, 0, 0x2cf5a6)
      } else if (event.type === 'finish') shake = 0.4
    },
    setQuality: (next) => {
      quality = QUALITY[next]
      pixelRatio = Math.min(window.devicePixelRatio || 1, quality.pixelRatio)
      renderer.setPixelRatio(pixelRatio)
      sky.fog.far = quality.drawDistance
      sky.fog.near = quality.drawDistance * 0.35
    },
    render: (dt) => {
      const { sim, screen } = controller
      const car = sim.car
      syncCar()
      const racing = screen === 'racing' || screen === 'countdown' || screen === 'paused'
      poseAt(track, car.s, car.d, pose)
      const speedFactor = clamp(car.v / 60, 0, 1.4)

      // The player car
      playerSlot.position.set(pose.x, pose.y, pose.z)
      playerSlot.rotation.order = 'YXZ'
      roll += ((-car.steer * 0.05 - (car.drifting ? car.steer * 0.05 : 0)) - roll) * Math.min(1, dt * 8)
      playerSlot.rotation.set(pose.pitch, -(pose.heading + car.yaw), roll)
      const blink = car.invulnerable > 0 && Math.floor(car.invulnerable * 14) % 2 === 0
      if (player) {
        player.group.visible = !blink
        player.update({ boosting: car.boosting, braking: controller.input.brake && racing, steer: car.steer, speed: car.v, night: sky.night }, dt)
        player.group.position.y = Math.sin(performance.now() / 55) * 0.006 * speedFactor
      }
      headlight.intensity = quality.particles > 24 ? sky.night * 500 : 0

      // Traffic
      const drawDistance = quality.drawDistance
      for (const other of sim.traffic) {
        const near = other.s > car.s - 30 && other.s < car.s + drawDistance
        let mesh = trafficMeshes.get(other.id)
        if (!near) {
          if (mesh) mesh.visible = false
          continue
        }
        if (!mesh) {
          mesh = buildTrafficCar(other.kind, other.color)
          trafficMeshes.set(other.id, mesh)
          scene.add(mesh)
        }
        const p = poseAt(track, other.s, other.d, poseTraffic)
        mesh.visible = true
        mesh.position.set(p.x, p.y, p.z)
        mesh.rotation.set(p.pitch, -p.heading, 0, 'YXZ')
      }

      // Pickups
      const spin = performance.now() / 700
      for (const pickup of sim.pickups) {
        const near = !pickup.taken && pickup.s > car.s - 20 && pickup.s < car.s + drawDistance * 0.8
        let mesh = pickupMeshes.get(pickup.id)
        if (!near) {
          if (mesh) mesh.visible = false
          continue
        }
        if (!mesh) {
          mesh = new Mesh(pickupGeometry, pickupMaterial)
          mesh.add(new Mesh(ringGeometry, ringMaterial))
          pickupMeshes.set(pickup.id, mesh)
          scene.add(mesh)
        }
        const p = poseAt(track, pickup.s, pickup.d, posePickup)
        mesh.visible = true
        mesh.position.set(p.x, p.y + 1.2 + Math.sin(spin * 2 + pickup.id) * 0.15, p.z)
        mesh.rotation.y = spin
        mesh.children[0].rotation.x = Math.PI / 2 + Math.sin(spin) * 0.3
      }

      // Sky and lighting follow the race
      const progress = sim.progress()
      if (Math.abs(progress - lastSkyAt) > 0.004 || lastSkyAt < 0) {
        sky.apply(progress)
        scenery.update(sky.night, sky.horizon)
        lastSkyAt = progress
      }
      sky.dome.position.copy(camera.position)
      if (sim.checkpointsPassed !== lastCheckpoints) {
        landmarks.setPassed(sim.checkpointsPassed)
        lastCheckpoints = sim.checkpointsPassed
      }

      // Effects
      const boost = car.boosting ? 1 : 0
      effects.lines.update(dt, racing ? clamp((car.v - 28) / 40, 0, 1) * 0.8 + boost * 0.5 : 0, car.boosting)
      if (racing && screen !== 'paused') {
        // The car faces (sin, -cos). Smoke and flames are born at its rear and keep part of its speed.
        const sin = Math.sin(pose.heading + car.yaw)
        const cos = Math.cos(pose.heading + car.yaw)
        const rx = pose.x - sin * 2.2
        const rz = pose.z + cos * 2.2
        if (car.drifting || (car.wall && car.v > 10)) {
          for (const side of [-0.9, 0.9]) effects.smoke.emit(rx + cos * side, pose.y + 0.2, rz + sin * side, sin * car.v * 0.5 + (Math.random() - 0.5) * 2, 0.8, -cos * car.v * 0.5 + (Math.random() - 0.5) * 2, 0.9, 0.9, 2.4, 0xdddddd)
        }
        if (car.boosting) {
          for (const side of [-0.36, 0.36]) effects.fire.emit(rx + cos * side, pose.y + 0.5, rz + sin * side, sin * (car.v * 0.95 - 8), 0.4, -cos * (car.v * 0.95 - 8), 0.28, 0.55, 0.4, Math.random() < 0.5 ? 0x66d4ff : 0xffffff)
        }
      }
      effects.smoke.update(dt)
      effects.fire.update(dt)

      // Camera
      const aspect = camera.aspect
      const portrait = aspect < 1
      orbit += dt * 0.35
      if (racing || screen === 'result') {
        const heading = pose.heading + car.yaw * 0.35
        const sin = Math.sin(heading)
        const cos = Math.cos(heading)
        const back = (portrait ? 9.4 : 7) + speedFactor * 2 + boost * 1.3
        const high = (portrait ? 4 : 3) + speedFactor * 0.5
        const sideShift = car.d * 0.35 // follows the car a little, so the road does not slide under it
        cameraGoal.set(pose.x - sin * back - cos * (car.d - sideShift) * 0, pose.y + high, pose.z + cos * back)
        const lookAhead = 16 + speedFactor * 10
        cameraTarget.set(pose.x + sin * lookAhead, pose.y + 1.2, pose.z - cos * lookAhead)
        if (screen === 'result') {
          cameraGoal.set(pose.x + Math.sin(orbit) * 9, pose.y + 3.2, pose.z + Math.cos(orbit) * 9)
          cameraTarget.set(pose.x, pose.y + 1, pose.z)
        }
        const follow = screen === 'result' ? 1 - Math.exp(-dt * 2.5) : 1 - Math.exp(-dt * 9)
        camera.position.lerp(cameraGoal, camera.position.lengthSq() === 0 ? 1 : follow)
        ahead.lerp(cameraTarget, 1 - Math.exp(-dt * 12))
        camera.up.set(Math.sin(roll * -1.6), 1, 0).normalize()
        camera.lookAt(ahead)
        const goalFov = (portrait ? 74 : 62) + speedFactor * 8 + boost * 12
        fov = lerp(fov, goalFov, 1 - Math.exp(-dt * 5))
      } else {
        // Menu, garage and the other screens: the car parked at the start while the camera drifts around it.
        const radius = screen === 'garage' ? (portrait ? 8.8 : 6.4) : portrait ? 12 : 9
        cameraGoal.set(pose.x + Math.sin(orbit) * radius, pose.y + (screen === 'garage' ? 1.8 : 2.4), pose.z + Math.cos(orbit) * radius)
        camera.position.lerp(cameraGoal, 1 - Math.exp(-dt * 4))
        ahead.set(pose.x, pose.y + 0.9, pose.z)
        camera.up.set(0, 1, 0)
        camera.lookAt(ahead)
        fov = lerp(fov, portrait ? 58 : 46, 1 - Math.exp(-dt * 4))
      }
      if (shake > 0.001) {
        camera.position.x += (Math.random() - 0.5) * shake * 0.5
        camera.position.y += (Math.random() - 0.5) * shake * 0.35
        shake *= Math.exp(-dt * 6)
      }
      camera.fov = fov
      camera.updateProjectionMatrix()

      // If the phone cannot keep up, quietly draw fewer pixels.
      slowFrames = dt > 0.036 ? slowFrames + 1 : Math.max(0, slowFrames - 2)
      if (slowFrames > 80 && pixelRatio > 0.8) {
        pixelRatio = Math.max(0.75, pixelRatio - 0.25)
        renderer.setPixelRatio(pixelRatio)
        slowFrames = 0
      }
      renderer.render(scene, camera)
    },
    dispose: () => {
      trafficMeshes.forEach((mesh) => scene.remove(mesh))
      road.dispose()
      scenery.dispose()
      landmarks.dispose()
      effects.dispose()
      sky.dispose()
      player?.dispose()
      pickupGeometry.dispose()
      ringGeometry.dispose()
      pickupMaterial.dispose()
      ringMaterial.dispose()
      disposeTrafficCache()
      for (const texture of [textures.lanes4, textures.lanes3, textures.plain]) texture.dispose()
      windows.dispose()
      dot.dispose()
      scene.environment?.dispose()
      renderer.dispose()
    },
  }
  return view
}

const poseTraffic: Pose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 }
const posePickup: Pose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0 }
