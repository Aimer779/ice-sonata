import * as THREE from 'three'
import { randomSource } from './environment/terrain.ts'
import { clamp, type Piece, type Viewport } from './layout.ts'
import type { IcePose } from './stage.ts'

const capacity = 112
const gravity = 98.1 // decimetres / s²

type Grain = {
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  radius: number; drop: boolean; spin: number; rotation: number
  age: number; life: number
}

// Intersect a ray from the piece's centre with its actual lower rim. A
// bounding circle would emit chips in empty space near the triangular cuts.
function rim(piece: Piece, angle: number, x: number, z: number) {
  const c = Math.cos(angle), s = Math.sin(angle)
  const u = c * x + s * z, v = c * z - s * x
  let distance = Infinity
  const points = piece.points
  for (let i = 0; i < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[(i + 1) % points.length]
    const d = u * (bz - az) - v * (bx - ax)
    if (d > 0) distance = Math.min(distance, (ax * bz - az * bx) / d)
  }
  return distance * piece.size
}

function advance(g: Grain, dt: number) {
  const floor = .004 + g.radius * (g.drop ? .68 : .38)
  g.age += dt
  while (dt > 0) {
    const step = Math.min(dt, 1 / 120)
    dt -= step
    g.x += step * g.vx
    g.z += step * g.vz
    g.rotation += step * g.spin
    if (g.vy !== 0 || g.y > floor) {
      g.y += (g.vy - .5 * gravity * step) * step
      g.vy -= gravity * step
      if (g.y > floor) continue
      g.y = floor
      g.vy = !g.drop && g.vy < -1.6 ? -.26 * g.vy : 0
      g.vx *= g.drop ? .23 : .62
      g.vz *= g.drop ? .23 : .62
      g.spin *= .37
    }
    const friction = Math.exp(-(g.drop ? 24 : 14) * step)
    g.vx *= friction
    g.vz *= friction
    g.spin *= friction
  }
}

const vertex = /* glsl */ `
  attribute vec4 centre;
  attribute vec3 state;
  uniform float uBack;
  varying vec3 vWorld, vNormal;
  varying vec2 vLocal;
  varying vec2 vData;
  void main() {
    float r = centre.w, angle = state.x, drop = state.y;
    float h = max(0., centre.y - r * .5 - .004);
    vec3 p = centre.xyz;
    float alpha = state.z;
    #ifdef SHADOW
      p.xz += position.xy * (1.81 * r + .21 * h) + h * vec2(-.90, 1.18);
      p.y = .004;
      alpha *= exp(-21. * h) * (.49 - .21 * drop);
    #else
      vec3 q = position * mix(vec3(1.18, .38, .68), vec3(.68, .77, .68), drop);
      float tilt = sin(angle * 1.53) * smoothstep(0., r * 1.6, h);
      q.xy = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * q.xy;
      q.xz = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * q.xz;
      p += q * r;
      vNormal = q;
    #endif
    vWorld = p;
    vLocal = position.xy;
    vData = vec2(drop, alpha * smoothstep(uBack, uBack + .13, p.z));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  }
`

const fragment = /* glsl */ `
  varying vec3 vWorld, vNormal;
  varying vec2 vLocal;
  varying vec2 vData;
  uniform float uNight, uSnow;
  void main() {
    #ifdef SHADOW
      float a = vData.y * (1. - smoothstep(.10, 1., length(vLocal)));
      gl_FragColor = vec4(.001, .005, .009, a);
    #else
      vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
      vec3 n = normalize(mix(face, vNormal, vData.x));
      vec3 v = normalize(cameraPosition - vWorld);
      vec3 sun = normalize(vec3(.60, .65, -.78));
      float edge = pow(1. - clamp(dot(n,v),0.,1.), 2.);
      float glint = pow(max(0., dot(n, normalize(v + sun))), 24.);
      vec3 sky = mix(vec3(.46,.76,.93), vec3(.13,.38,.67), uNight);
      vec3 key = mix(vec3(1.,.81,.52), vec3(.62,.84,1.), max(uNight,uSnow));
      vec3 rgb = sky * (.22 + .32 * max(0.,n.y) + .77 * edge);
      rgb += key * (.18 * max(0.,dot(sun,n)) + glint * (1.21 - .81*uSnow));
      float alpha = mix(.88, .46 + edge*.41, vData.x);
      gl_FragColor = vec4(rgb, vData.y * min(1.,alpha + .48*glint));
    #endif
    #include <colorspace_fragment>
  }
`

// Choose positions in the resting camera frustum, then project with the live
// camera. Near crystals drift out of focus and move faster in screen space.
const moteVertex = /* glsl */ `
  uniform vec4 uView;
  uniform vec2 uAxis;
  uniform float uTime, uHeight, uSun, uNight, uSnow;
  varying float vAlpha, vSoft;
  void main() {
    float phase = position.x * 97. + position.z * 38.;
    float t = fract(phase + uTime * (.072 + position.z * .048));
    float d = .32 + .61 * position.z;
    float x = position.z > .60 ? uSun + (position.x - .5) * .41 : position.x;
    float y = .13 + position.y * .53;
    float lift = uView.z * (1. - d);
    float up = (uView.w - y) * uView.y * d;
    vec3 p = vec3((x-.5)*uView.x*d, lift*uAxis.x + up*uAxis.y, lift*uAxis.y - up*uAxis.x);
    p.x += .17 * sin(t * 5.1 + phase) + .58 * (t - .5);
    p.y -= (t - .5) * 1.36;
    p.z += .13 * cos(phase + t * 7.);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
    vSoft = 1. - smoothstep(.32,.67,d);
    gl_PointSize = clamp(uHeight * projectionMatrix[1][1] * (.009 + .006*vSoft) / max(1.,gl_Position.w), 1.3, 14.);
    float light = exp(-pow(abs(x-uSun)*5., 2.));
    float flash = pow(.5 + .5 * sin(phase*6.7 + uTime*2.3), 9.);
    vAlpha = (.047 + .14*light + .26*flash) * (.96-.55*vSoft) * (1.-uSnow) * (1.-.31*uNight);
    vAlpha *= smoothstep(0.,.19,t) * (1.-smoothstep(.76,1.,t));
  }
`

const moteFragment = /* glsl */ `
  uniform float uNight;
  varying float vAlpha, vSoft;
  void main() {
    float r = length(gl_PointCoord - .5);
    float a = vAlpha * (1. - smoothstep(.18-.13*vSoft, .5, r));
    gl_FragColor = vec4(mix(vec3(1.,.91,.75), vec3(.50,.80,1.), uNight), a);
    #include <colorspace_fragment>
  }
`

export function createFrost(foreground: THREE.Scene) {
  const random = randomSource(873)
  // The live prefix feeds both draws. Retiring a particle puts its slot back
  // into the pool without allocating new objects in the performance loop.
  const grains: Grain[] = Array.from({ length: capacity }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    radius: 0, drop: false, spin: 0, rotation: 0, age: 0, life: 0,
  }))
  let live = 0
  const centres = new THREE.InstancedBufferAttribute(new Float32Array(4 * capacity), 4).setUsage(THREE.DynamicDrawUsage)
  const states = new THREE.InstancedBufferAttribute(new Float32Array(3 * capacity), 3).setUsage(THREE.DynamicDrawUsage)
  const uniforms = {
    uNight: { value: 0 }, uSnow: { value: 0 }, uTime: { value: 0 }, uBack: { value: 0 },
    uView: { value: new THREE.Vector4() }, uAxis: { value: new THREE.Vector2() },
    uHeight: { value: 0 }, uSun: { value: .67 },
  }
  const common = { uniforms, transparent: true, depthWrite: false, toneMapped: false }
  function batch(source: THREE.BufferGeometry, shadow: boolean) {
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(source.index)
    geometry.setAttribute('position', source.getAttribute('position'))
    geometry.setAttribute('centre', centres)
    geometry.setAttribute('state', states)
    geometry.instanceCount = 0
    const material = new THREE.ShaderMaterial({
      ...common, vertexShader: vertex, fragmentShader: fragment, defines: shadow ? { SHADOW: 1 } : {},
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = shadow ? 10 : 11
    foreground.add(mesh)
    return mesh
  }
  const shadows = batch(new THREE.PlaneGeometry(2, 2), true)
  const chips = batch(new THREE.IcosahedronGeometry(1, 0), false)
  const dustGeometry = new THREE.BufferGeometry()
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({length: 3 * 38}, random), 3))
  const dust = new THREE.Points(dustGeometry, new THREE.ShaderMaterial({
    ...common, vertexShader: moteVertex, fragmentShader: moteFragment,
  }))
  dust.renderOrder = 12
  dust.frustumCulled = false
  const size = new THREE.Vector2()
  dust.onBeforeRender = renderer => { uniforms.uHeight.value = renderer.getDrawingBufferSize(size).y }
  foreground.add(dust)

  let layout: Viewport | undefined
  let last: { x: number; z: number; count: number }[] = []
  function update(dt: number, camera: THREE.PerspectiveCamera, view: Viewport, poses: IcePose[],
      night: number, snow: number, still: boolean) {
    if (layout !== view) {
      layout = view
      live = 0
      last = poses.map(p => ({ x: p.x, z: p.z, count: 0 }))
      uniforms.uView.value.set(view.worldWidth, view.worldHeight, view.distance, view.focus)
      uniforms.uAxis.value.set(Math.sin(view.pitch), Math.cos(view.pitch))
      uniforms.uBack.value = view.edgeZ + .095
      const aspect = camera.aspect / (view.compact ? .326 : .405)
      const span = Math.min(.98, (aspect / 3) ** .91)
      uniforms.uSun.value = .5 + (.168 - .093 * (1. - span)) / span
    }
    uniforms.uNight.value = night
    uniforms.uSnow.value = snow
    uniforms.uTime.value += dt
    dust.visible = !still && snow < .995

    for (let i = live - 1; i >= 0; i--) {
      const g = grains[i]
      advance(g, dt)
      if (g.age >= g.life || g.z <= uniforms.uBack.value || g.z > view.front + .56 ||
          Math.abs(g.x) > view.spanAt(g.z) / 2) {
        grains[i] = grains[--live]
        grains[live] = g
      }
    }
    for (const piece of view.pieces) {
      const prev = last[piece.id], pose = poses[piece.id]
      const dx = pose.x - prev.x, dz = pose.z - prev.z
      prev.x = pose.x
      prev.z = pose.z
      const travel = Math.hypot(dx, dz)
      if (travel < .0005 || pose.sliding < .1) continue
      // Emit by distance, not frame rate. Sliding is zero on resets and assisted return.
      const amount = travel * (4.3 + 3.2 * pose.sliding) * (still ? .48 : 1)
      prev.count += amount
      while (prev.count >= 1) {
        prev.count--
        if (live >= capacity) continue
        const a = Math.atan2(-dz, -dx) + (random() - .5) * 3.56
        const ux = Math.cos(a), uz = Math.sin(a)
        const r = rim(piece, pose.angle, ux, uz) + .009
        const x = pose.x - dx * prev.count / amount + ux * r
        const z = pose.z - dz * prev.count / amount + uz * r
        if (z <= uniforms.uBack.value || Math.abs(x) > view.spanAt(z) / 2) continue
        const drop = random() < .34
        const outward = .69 + random() * (1.2 + 1.74 * pose.sliding)
        const inherited = Math.min(3.2, .19 * travel / Math.max(dt, 1 / 120)) / travel
        const radius = Math.max(.01 + random() ** 2 * .022, view.worldWidth / view.width * .77)
        const g = grains[live++]
        g.x = x
        g.y = radius + .011
        g.z = z
        g.radius = radius
        g.drop = drop
        g.rotation = random() * 6.28
        g.spin = (random() - .5) * 49
        g.vx = dx * inherited + ux * outward
        g.vz = dz * inherited + uz * outward
        g.vy = 1.24 + random() * (2.9 + pose.sliding)
        g.age = 0
        g.life = drop ? .19 + random() * .18 : .48 + random() * .53
      }
    }
    chips.geometry.instanceCount = shadows.geometry.instanceCount = live
    chips.visible = shadows.visible = live > 0
    if (!live) return
    for (let i = 0; i < live; i++) {
      const g = grains[i]
      const fade = clamp((1 - g.age / g.life) * 2.15)
      centres.setXYZW(i, g.x, g.y, g.z, g.radius * (.52 + .48 * fade))
      states.setXYZ(i, g.rotation, Number(g.drop), fade * fade * (3 - 2 * fade))
    }
    centres.needsUpdate = states.needsUpdate = true
  }
  return {
    update,
    dispose() {
      foreground.remove(dust, shadows, chips)
      for (const layer of [dust, shadows, chips]) {
        layer.geometry.dispose()
        layer.material.dispose()
      }
    },
  }
}
