import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Vector2 } from 'three'

// R and G are two inclusions at different depths. BA hold independent scalar
// noise fields, also used at lower frequencies for the meltwater on the surface.
export function crystals(outline: Vector2[], center: Vector2, span: number, random: () => number) {
  const size = 320
  const data = new Uint8Array(size * size * 4)
  for (let i = 2; i < data.length; i += 4) {
    data[i] = 256 * random()
    data[i + 1] = 256 * random()
  }

  function spot(p: Vector2, r: number, intensity: number, channel: 0 | 1) {
    const x = ((p.x - center.x) / span + 0.5) * size - 0.5
    const z = ((p.y - center.y) / span + 0.5) * size - 0.5
    const radius = Math.max(0.8, r * size / span)
    for (let j = Math.max(0, Math.ceil(z - radius)); j <= Math.min(size - 1, z + radius); j++) {
      for (let i = Math.max(0, Math.ceil(x - radius)); i <= Math.min(size - 1, x + radius); i++) {
        const strength = 1 - ((x - i) ** 2 + (z - j) ** 2) / (radius * radius)
        if (strength <= 0) continue
        const index = (j * size + i) * 4 + channel
        data[index] = Math.max(data[index], 255 * intensity * strength)
      }
    }
  }

  function edgePoint() {
    const i = Math.floor(random() * outline.length)
    return outline[i].clone().lerp(outline[(i + 1) % outline.length], random())
  }

  function fracture(p: Vector2, angle: number, length: number, weight: number, branch: boolean) {
    // Very fine tapering branches, clustered at the places where a sheet snapped.
    const count = Math.ceil(length * size / span * 1.6)
    const step = length / count
    let slope = angle
    for (let i = 0; i < count; i++) {
      if (random() < 0.09) slope = angle + (random() - 0.5) * 0.85
      if (!branch && random() < 0.017) {
        fracture(p.clone(), slope + (random() > 0.5 ? 0.8 : -0.8), length * (0.1 + 0.25 * random()), 0.45, true)
      }
      p.x += Math.cos(slope) * step
      p.y += Math.sin(slope) * step
      const taper = (1 - i / count) ** 0.55
      spot(p, 0.003 + weight * 0.006 * taper, (0.5 + random() * 0.5) * weight * taper, 0)
    }
  }

  const splits = 3 + Math.floor(6 * random())
  for (let i = 0; i < splits; i++) {
    const p = edgePoint()
    const angle = Math.atan2(center.y - p.y, center.x - p.x) + (random() - 0.5) * 1.65
    const length = (i < 2 ? 0.3 : 0.05) + random() ** 2 * 0.61
    fracture(p, angle, length, 0.64 + random() * 0.36, false)
  }

  const clusters = 3 + Math.floor(10 * random())
  for (let i = 0; i < clusters; i++) {
    const cluster = edgePoint().lerp(center, 0.05 + 0.86 * random() ** 2)
    const angle = random() * Math.PI
    const spread = 0.05 + random() * 0.24
    const count = 8 + Math.floor(25 * random())
    for (let j = 0; j < count; j++) {
      const d = (random() - 0.5) * spread
      const p = new Vector2(
        cluster.x + Math.cos(angle) * d + (random() - 0.5) * 0.09,
        cluster.y + Math.sin(angle) * d + (random() - 0.5) * 0.09,
      )
      spot(p, 0.003 + 0.017 * random() ** 6, 0.33 + 0.67 * random(), 1)
    }
  }

  const texture = new DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}
