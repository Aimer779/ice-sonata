import * as THREE from 'three'
import { chipsGeometry, noiseTexture, randomSource, rimGeometry, waterFilm } from './environment/terrain.ts'
import * as shader from './environment/shaders.ts'

/** The parent owns the loaded textures. World units are decimetres, +z faces the player. */
export function createEnvironment(scene: THREE.Scene, panorama: THREE.Texture, stone: THREE.Texture) {
  const surface = new THREE.Group()
  const noise = noiseTexture()
  const film = waterFilm()
  const shared = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSnow: { value: 0 },
    uNoise: { value: noise },
    uPan: { value: new THREE.Vector2() },
  }
  const skyUniforms = {
    ...shared,
    uSky: { value: panorama },
    uMoon: { value: panorama },
    uClouds: { value: panorama },
    uReady: { value: 0 },
    uFrame: { value: new THREE.Vector4() },
    uCenter: { value: .5 },
  }
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: shader.skyVertex,
    fragmentShader: shader.skyFragment,
    depthWrite: false,
  }))
  // The sky extends slightly behind the stone so the far lip can use coverage AA
  // even when the offscreen target for refraction has no multisampling.
  sky.frustumCulled = false
  sky.renderOrder = -100

  const coverage = {
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
  } as const

  const lightX = { value: .67 }
  const rock = new THREE.Mesh(rimGeometry(false), new THREE.ShaderMaterial({
    uniforms: { ...skyUniforms, uStone: { value: stone }, uFilm: { value: film.map }, uLightX: lightX },
    vertexShader: shader.rockVertex,
    fragmentShader: shader.rockFragment,
    ...coverage,
  }))
  rock.renderOrder = -30
  function rimMaterial(chips: boolean) {
    return new THREE.ShaderMaterial({
      uniforms: shared,
      defines: chips ? { CHIPS: 1 } : {},
      vertexShader: shader.rimVertex,
      fragmentShader: shader.rimFragment,
      ...coverage,
    })
  }
  const powder = new THREE.Mesh(rimGeometry(true), rimMaterial(false))
  const chips = new THREE.Mesh(chipsGeometry(), rimMaterial(true))
  surface.add(rock, powder, chips)

  const height = { value: 720 }
  const count = 1400
  const positions = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const rand = randomSource(3156)
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rand() - .5) * 32
    positions[i * 3 + 1] = rand() * 17
    positions[i * 3 + 2] = rand() * 28 - 20
    sizes[i] = rand()
  }
  const flakes = new THREE.BufferGeometry()
  flakes.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  flakes.setAttribute('seed', new THREE.BufferAttribute(sizes, 1))
  const snowflakes = new THREE.Points(flakes, new THREE.ShaderMaterial({
    uniforms: { ...shared, uHeight: height },
    vertexShader: shader.snowVertex,
    fragmentShader: shader.snowFragment,
    transparent: true, depthWrite: false,
  }))
  snowflakes.renderOrder = 100
  snowflakes.frustumCulled = false
  snowflakes.visible = false
  scene.add(sky, surface, snowflakes)

  // Frame the mountains against the projected far edge, including during lens moves.
  const edge = new THREE.Vector3()
  const buffer = new THREE.Vector2()
  sky.onBeforeRender = (renderer, _scene, camera) => {
    edge.set(0, 0, surface.position.z).project(camera)
    const visible = Math.max(.05, (1 - edge.y) * .5)
    const m = camera.projectionMatrix.elements
    const aspect = m[5] / m[0] / visible
    const spanX = Math.min(.98, (aspect / 3) ** .91)
    const spanY = THREE.MathUtils.clamp(.975 - Math.max(0, aspect - 3) * .088, .805, .975)
    const ratio = THREE.MathUtils.clamp(3 * spanX / (aspect * spanY), .64, 1.25)
    skyUniforms.uCenter.value = .5 + .093 * (1 - spanX)
    skyUniforms.uFrame.value.set(spanX, spanY, visible, ratio)
    lightX.value = .5 + (.668 - skyUniforms.uCenter.value + shared.uPan.value.x * .007) / spanX
    height.value = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(buffer).y
  }

  let skyReady = false
  return {
    setSky(night: THREE.Texture, snow: THREE.Texture) {
      skyUniforms.uMoon.value = night
      skyUniforms.uClouds.value = snow
      skyReady = true
    },
    setEdge(z: number) {
      surface.position.z = z
    },
    trail: film.trail,
    update(time: number, night: number, snow: number, panX: number, panY: number) {
      const dt = Math.max(0, time - shared.uTime.value)
      film.age(dt)
      if (skyReady) skyUniforms.uReady.value = Math.min(1, skyUniforms.uReady.value + dt * 2.5)
      shared.uTime.value = time
      shared.uNight.value = night
      shared.uSnow.value = snow
      shared.uPan.value.set(panX, panY)
      snowflakes.visible = snow > .001
    },
    dispose() {
      scene.remove(surface, sky, snowflakes)
      for (const mesh of [rock, powder, chips, sky, snowflakes]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      film.map.dispose()
      noise.dispose()
    },
  }
}
