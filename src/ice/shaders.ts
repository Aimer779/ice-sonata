const field = /* glsl */ `
  uniform mat4 modelMatrix;
  uniform vec3 uPlanes[8];
  uniform vec3 uField;
  uniform sampler2D uCrystal;
  uniform float uNight, uSnow, uStrength, uHint, uThickness;
  varying vec3 vLocal;

  const vec3 sun = vec3(0.509, 0.551, -0.661);
  float margin(vec2 p) {
    float d = 5.0;
    for (int i = 0; i < 8; i++) d = min(d, dot(uPlanes[i], vec3(p, 1.0)));
    return d;
  }
  vec2 uvAt(vec2 p) { return (p - uField.xy) * uField.z + 0.5; }
  vec2 grain(vec2 p) { return texture2D(uCrystal, p).ba - 0.5; }
`

export const iceVertex = /* glsl */ `
  attribute vec2 facet;
  varying vec2 vFacet;
  varying vec3 vLocal, vNormal, vWorld;
  void main() {
    vLocal = position;
    vNormal = normal;
    vFacet = facet;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

export const iceFragment = /* glsl */ `
  ${field}
  uniform mat4 modelViewMatrix, projectionMatrix;
  uniform sampler2D uBackdrop, uPanorama, uMoon, uCloud;
  uniform float uTime, uPhase;
  varying vec2 vFacet;
  varying vec3 vNormal, vWorld;

  void main() {
    vec2 p = vLocal.xz;
    float h = clamp(vLocal.y / uThickness, 0.0, 1.0);
    float side = step(0.5, vFacet.x);
    float bevel = step(1.5, vFacet.x);
    float edge = margin(p);
    vec2 w = p + vLocal.y * vec2(0.38, -0.51);
    vec2 swell = grain(w * 0.009);
    vec2 grainy = grain(w * 0.054 + swell * 0.0015);
    vec2 speckle = grain(w * 0.31);
    float chip = clamp(0.42 + 0.19 * vFacet.y + 0.75 * swell.x + 0.24 * grainy.x + 0.17 * speckle.y, 0.0, 1.0);
    float rim = exp(-max(edge - 0.006, 0.0) * 28.0);
    vec2 ripples = swell * 0.064 + grainy * 0.021 + speckle * 0.012;
    ripples += (side + rim) * (grainy * 0.14 + speckle * 0.16);
    vec3 N = normalize(vNormal + vec3(ripples.x, side * grainy.x * 0.4, ripples.y));
    vec3 V = normalize((cameraPosition - vWorld) * mat3(modelMatrix));
    float facing = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.018 + 0.982 * pow(1.0 - facing, 5.0);

    // Refract into ice, project the exit point on the granite back into
    // screen coordinates. The physical thickness controls the parallax.
    vec3 ray = refract(-V, N, 1.0 / 1.31);
    vec2 travel = ray.xz * vLocal.y / max(0.32, -ray.y);
    vec2 exitPoint = p + travel;
    float back = margin(exitPoint) + 0.021 * grainy.x + 0.012 * speckle.y;
    float internal = 1.0 - smoothstep(-0.014, 0.022, back);
    float innerEdge = exp(-abs(back) * 65.0);
    vec4 exitClip = projectionMatrix * modelViewMatrix * vec4(exitPoint.x, 0.0, exitPoint.y, 1.0);
    vec2 screenUv = exitClip.xy / exitClip.w * 0.5 + 0.5;
    vec3 granite = texture2D(uBackdrop, clamp(screenUv, 0.001, 0.999)).rgb;

    vec3 reflected = normalize(mat3(modelMatrix) * reflect(-V, N));
    vec2 skyUv = clamp(vec2(0.5 + 0.97 * reflected.x, 0.394 + 0.425 * reflected.y), 0.01, 0.99);
    float blur = 4.3 + side * 0.7;
    vec3 landscape = textureLod(uPanorama, skyUv, blur).rgb;
    if (uNight > 0.0) landscape = mix(landscape, textureLod(uMoon, skyUv, blur).rgb, uNight);
    if (uSnow > 0.0) landscape = mix(landscape, textureLod(uCloud, skyUv, blur).rgb, uSnow);
    vec3 daylight = mix(vec3(1.0), vec3(0.30, 0.52, 0.72), uNight);
    vec3 silver = vec3(0.81, 0.96, 1.0) * daylight;
    vec3 scatter = vec3(0.13, 0.40, 0.55) * daylight;
    vec3 warm = mix(vec3(1.0, 0.76, 0.48), vec3(0.55, 0.83, 1.0), max(uNight, uSnow));
    vec3 sky = mix(landscape, vec3(0.27, 0.49, 0.75) * daylight, 0.34);
    vec3 transmission = granite * vec3(0.72, 1.13, 1.28);
    float veil = 0.14 + 0.091 * swell.x + 0.037 * grainy.y + uSnow * 0.09 + 0.035 * sin(uPhase);
    vec3 color = transmission + scatter * (veil + 0.036 * uNight) + sky * (0.11 + fresnel);

    // Rays terminating on a rear fracture change abruptly from seeing rock
    // to reflecting the sky. A broken second rim stays visible inside the top.
    float air = smoothstep(-0.34, 0.44, swell.y + grainy.y * 0.7 + speckle.x * 0.52);
    vec3 rimColor = (sky * 0.41 + scatter * 0.71) * (0.4 + 0.83 * air);
    color = mix(color, rimColor, 0.84 * internal);
    color *= 1.0 - 0.26 * innerEdge;
    color += silver * innerEdge * (0.08 + 0.59 * chip * chip);
    color += rim * (0.04 + air * 0.55) * silver;

    // The rough side walls have a dark root, alternating reflective slivers,
    // and a hot upper bevel where the wet surface meets a broken edge.
    float level = smoothstep(0.02, 0.64, h);
    float band = exp(-abs(h - 0.79 - 0.15 * grainy.x - 0.2 * swell.x) * 13.0);
    vec3 wall = transmission * 0.6 + sky * (0.26 + 0.81 * fresnel);
    wall += scatter * (0.19 + 0.37 * chip + air * 0.16);
    wall *= mix(0.11, 1.0, level);
    wall += silver * (0.01 + 0.19 * chip * chip + 0.12 * band) * (0.18 + 0.82 * air);
    wall += silver * bevel * level * (0.035 + 0.66 * air * air + 0.19 * chip);
    wall += silver * band * 0.39 * chip;
    color = mix(color, wall, side);

    vec2 nearUv = uvAt(p + travel * 0.19);
    vec2 farUv = uvAt(p + travel * 0.64);
    float cracks = texture2D(uCrystal, nearUv).r;
    float bubbles = texture2D(uCrystal, farUv).g;
    float undersides = texture2D(uCrystal, farUv + vec2(0.0025, -0.002)).g;
    color *= 1.0 - 0.54 * undersides;
    color += silver * (0.92 * cracks + 1.16 * bubbles);
    // A narrow image of the sun breaks into several highlights in the warped
    // upper surface. The larger lobe illuminates the rough fracture facets.
    vec2 delta = (skyUv - vec2(0.668, 0.695)) * vec2(2.6, 1.0);
    float r2 = dot(delta, delta);
    float flash = exp(-r2 * 13600.0) * 0.95 + exp(-r2 * 49.0) * 0.052;
    float glint = max(dot(sun, reflected), 0.0);
    flash += pow(glint, 84.0) * (0.21 + side);
    color += warm * flash * (1.0 - 0.88 * uSnow - 0.62 * uNight);
    float sliver = smoothstep(0.31, 0.56, grainy.y + 0.41 * swell.x + 0.32 * speckle.y);
    color += silver * smoothstep(0.25, 0.48, speckle.x) * (0.05 + 0.76 * rim + side * 0.36);
    color += silver * sliver * (rim * 0.68 + innerEdge * 0.38 + bevel * 0.36);

    // Both cues are attached to the crystal, not the screen or a key slot.
    float wave = 0.5 + 0.5 * sin(3.6 * uTime - 6.0 * edge + uPhase);
    float lit = rim * 0.77 + 0.58 * innerEdge + 0.61 * bevel + 0.23;
    color += vec3(0.26, 0.89, 1.0) * uStrength * lit;
    color += vec3(1.0, 0.65, 0.26) * uHint * lit * (0.65 + wave * 0.44);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

export const shadowVertex = /* glsl */ `
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const shadowFragment = /* glsl */ `
  ${field}
  uniform vec3 uEdges[8];

  // Half-plane distance is exact inside, but continues past sharp corners.
  // Use finite segments for the spill of light on the stone. Its falloff
  // reaches zero before the 0.5 dm border of the supporting mesh.
  float spill(vec2 p) {
    float r2 = 1.0;
    for (int i = 0; i < 8; i++) {
      vec2 t = vec2(uPlanes[i].y, -uPlanes[i].x);
      vec2 q = p - uEdges[i].xy;
      q -= t * clamp(dot(q, t), 0.0, uEdges[i].z);
      r2 = min(r2, dot(q, q));
    }
    float r = sqrt(r2);
    return exp(-8.0 * r) * (1.0 - smoothstep(0.15, 0.47, r));
  }

  void main() {
    vec2 p = vLocal.xz;
    float d = margin(p);
    if (d < -0.51) discard;
    vec3 L = sun * mat3(modelMatrix);
    vec2 shift = L.xz * uThickness / L.y;
    float farEdge = margin(p + shift);
    float contact = 0.81 * exp(-abs(d - 0.013) * 33.0);
    float penumbra = 0.24 * smoothstep(-0.087, 0.076, farEdge);
    float shadow = contact + mix(penumbra, 0.04, smoothstep(-0.01, 0.05, d));
    vec2 grit = grain(p * 0.06);
    vec2 slope = grain(p * 0.014);
    float focus = margin(p + shift * (0.5 + slope.y * 0.8 + grit.x * 0.41));
    float caustic = exp(-abs(focus) * 43.0) * smoothstep(0.01, 0.47, slope.x + grit.y * 0.64);
    caustic *= smoothstep(0.01, 0.08, -d) * (0.17 - 0.12 * uNight - 0.11 * uSnow);
    vec3 ray = mix(vec3(0.87, 0.93, 0.98), vec3(0.22, 0.61, 1.0), uNight);
    vec3 glow = mix(vec3(0.27, 0.66, 1.0), vec3(1.0, 0.63, 0.22), uHint);
    float cue = max(uStrength, uHint);
    float halo = cue > 0.0 ? 0.20 * cue * spill(p) : 0.0;
    vec3 value = vec3(0.002, 0.005, 0.009) * shadow + ray * caustic + glow * halo;
    float alpha = min(1.0, shadow + caustic + halo);
    gl_FragColor = vec4(value / max(0.0001, alpha), alpha);
    #include <colorspace_fragment>
  }
`
