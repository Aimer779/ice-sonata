import * as THREE from 'three'
import { createEnvironment } from './environment.ts'
import { createIce } from './ice.ts'
import { createFrost } from './frost.ts'
import { CameraRig, type Shot } from './camera.ts'
import { damp, type Viewport, type Point, type Pose } from './layout.ts'

export type Light = 'dawn' | 'night' | 'snow'
export type IcePose = Pose & { strength: number; hint: number; sliding: number }
export type Stage = Awaited<ReturnType<typeof createStage>>

export async function createStage(canvas: HTMLCanvasElement, images: Record<Light | 'granite', HTMLImageElement>) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.autoClear = false
  const camera = new THREE.PerspectiveCamera(31, 1, .25, 120)
  const behind = new THREE.Scene()
  const foreground = new THREE.Scene()
  const load = async (image: HTMLImageElement) => {
    await image.decode()
    const map = new THREE.Texture(image)
    map.colorSpace = THREE.SRGBColorSpace
    map.needsUpdate = true
    return map
  }
  const [lake, stone] = await Promise.all([load(images.dawn), load(images.granite)])
  stone.wrapS = stone.wrapT = THREE.RepeatWrapping
  stone.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  const place = createEnvironment(behind, lake, stone)
  const frost = createFrost(foreground)
  const skies = Promise.all([load(images.night), load(images.snow)])
  let seasons: [THREE.Texture, THREE.Texture] | undefined
  void skies.then(textures => {
    seasons = textures
    place.setSky(...textures)
    for (const sheet of ice) sheet.setSky(...textures)
  })

  // Keep the lake, shaded stone and moving caustics in linear light. Every slab
  // then refracts the exact same frame, including its own footprint.
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
  })
  const show = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({
    map: target.texture, depthTest: false, depthWrite: false,
  }))
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2)
  ortho.position.z = 1
  const ice: ReturnType<typeof createIce>[] = []
  const project = new THREE.Vector3()
  const ray = new THREE.Raycaster()
  const mouse = new THREE.Vector2()
  const surface = new THREE.Plane(new THREE.Vector3(0, 1, 0), -.12)
  let view: Viewport
  let time = 0, night = 0, snow = 0
  const rig = new CameraRig()

  function resize(layout: Viewport) {
    view = layout
    rig.resize(view)
    const { width, height, worldHeight, distance, pieces, edgeZ, focus } = view
    const dpr = Math.min(window.devicePixelRatio, 2, Math.sqrt(4100000 / (width * height)))
    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)
    target.setSize(canvas.width, canvas.height)
    camera.fov = 2 * Math.atan(worldHeight / (2 * distance)) * 180 / Math.PI
    camera.setViewOffset(width, height, 0, (.5 - focus) * height, width, height)
    place.setEdge(edgeZ)
    while (ice.length > pieces.length) {
      const old = ice.pop()!
      behind.remove(old.shadow)
      foreground.remove(old.object)
      old.dispose()
    }
    for (const { id, size, points } of pieces) {
      if (!ice[id]) {
        ice[id] = createIce(id, points, target.texture, lake)
        if (seasons) ice[id].setSky(...seasons)
        behind.add(ice[id].shadow)
        foreground.add(ice[id].object)
      }
      ice[id].object.scale.setScalar(size)
      ice[id].shadow.scale.setScalar(size)
    }
  }
  function aim(u: number, v: number) {
    rig.aim(u, v)
  }
  function screen(x: number, z: number, height = 0) {
    project.set(x, height, z).project(camera)
    return { x: (project.x + 1) * .5 * view.width, y: (1 - project.y) * .5 * view.height }
  }
  function pick(x: number, y: number): Point {
    mouse.set(x / view.width * 2 - 1, 1 - y / view.height * 2)
    ray.setFromCamera(mouse, camera)
    ray.ray.intersectPlane(surface, project)
    return { x: project.x, z: project.z }
  }
  function draw(dt: number, poses: IcePose[], light: Light, moving: boolean, still: boolean, shot?: Shot) {
    time += dt
    night = damp(night, Number(light === 'night'), 4, dt)
    snow = damp(snow, Number(light === 'snow'), 4, dt)
    if (Math.abs(night - Number(light === 'night')) < .0005) night = Number(light === 'night')
    if (Math.abs(snow - Number(light === 'snow')) < .0005) snow = Number(light === 'snow')
    const { panX, panY } = rig.update(camera, dt, moving, still, Boolean(shot), shot)
    place.update(time, night, snow, panX, panY)
    frost.update(dt, camera, view, poses, night, snow, still)
    for (const piece of view.pieces) {
      const { id } = piece
      const p = poses[id]
      const sheet = ice[id]
      sheet.object.position.set(p.x, 0, p.z)
      sheet.shadow.position.copy(sheet.object.position)
      sheet.object.rotation.y = sheet.shadow.rotation.y = -p.angle
      if (p.sliding > .035) place.trail(piece, p, p.sliding)
      sheet.update(time, p.strength, p.hint, night, snow)
    }
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.render(behind, camera)
    renderer.setRenderTarget(null)
    renderer.clear()
    renderer.render(show, ortho)
    renderer.render(foreground, camera)
  }
  return {
    resize, draw, screen, pick, aim, skies,
    dispose() {
      for (const piece of ice) piece.dispose()
      frost.dispose()
      place.dispose()
      lake.dispose()
      stone.dispose()
      void skies.then(textures => textures.forEach(t => t.dispose()))
      target.dispose()
      show.geometry.dispose()
      show.material.dispose()
      renderer.dispose()
    },
  }
}
