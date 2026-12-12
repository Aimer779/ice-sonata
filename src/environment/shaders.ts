const common = /* glsl */ `
  uniform float uTime, uNight, uSnow;
  uniform vec2 uPan;
  uniform sampler2D uNoise;
  vec4 field(vec2 p) { return texture2D(uNoise, p / 256.0); }
  float bell(float d) { return exp(-d*d); }
`

export const skyVertex = /* glsl */ `
  uniform vec4 uFrame;
  varying vec2 vUv;
  void main() {
    vUv = vec2(uv.x, 1. - (1.-uv.y) * min(1., uFrame.z + .09));
    gl_Position = vec4(vUv * 2. - 1., 1.0, 1.0);
  }
`

export const skyFragment = common + /* glsl */ `
  uniform sampler2D uSky, uMoon, uClouds;
  uniform float uReady;
  uniform vec4 uFrame;
  uniform float uCenter;
  varying vec2 vUv;
  void main() {
    float y = 1.0 - (1.0 - vUv.y) / uFrame.z;
    vec2 uv = vec2(uCenter + (vUv.x - .5) * uFrame.x, .991 - (1. - y) * uFrame.y);
    // Keep the disk of the sun round through the panoramic-to-portrait crop.
    float delta = uv.y - .69;
    uv.y += (uFrame.w - 1.) * delta * bell(delta * 9.);
    uv -= uPan * vec2(.007, .005);
    float lake = smoothstep(.002, .33, .393 - uv.y);
    vec2 gradX = dFdx(uv), gradY = dFdy(uv);
    float t = uTime;
    vec2 p = vec2(uv.x * 111., 120. / max(.25, .78 - uv.y));
    vec4 waves = field(p + vec2(-.73, 1.44) * t);
    vec4 ripples = field(p * vec2(2.55, 1.81) + vec2(.79, .80) * t);
    vec2 normal = waves.rg + ripples.ba * .67 - .835;
    vec2 lakeUV = uv + normal * vec2(.0042, .020) * lake + uPan * vec2(.003, -.002) * lake;
    vec3 color = textureGrad(uSky, lakeUV, gradX, gradY).rgb;
    if (uNight > 0.) {
      vec3 moon = textureGrad(uMoon, lakeUV, gradX, gradY).rgb;
      color = mix(color, mix(color * vec3(.06, .13, .26), moon, uReady), uNight);
    }
    if (uSnow > 0.) {
      vec3 clouds = textureGrad(uClouds, lakeUV, gradX, gradY).rgb;
      color = mix(color, mix(color * vec3(.72, .84, .95), clouds, uReady), uSnow);
    }

    // The glints live in the same moving wave field as the reflected sun.
    float light = bell((uv.x - .668) / (.013 + .035 * lake));
    float glitter = smoothstep(.58, .82, normal.y + normal.x * .14);
    vec3 beam = mix(vec3(1., .62, .28), vec3(.29, .53, .74), uNight);
    color += beam * glitter * light * (1. - uSnow) * lake * .58;
    color *= 1. + normal.x * .11 * lake;

    // Two heights of fog drift at different rates around the actual waterline.
    vec2 drift = vec2(uv.x * 16., uv.y * 52.) - vec2(.116, .004) * t;
    float haze = field(drift).b * .67 + field(drift * 2.4 - vec2(t * .063, 0.)).a * .33;
    float mist = bell((uv.y - .408 - haze * .013) * 18.) * haze * haze;
    vec3 tint = mix(vec3(.59, .72, .86), vec3(1., .73, .55), bell((uv.x-.66)*5.) * (1.-uSnow));
    color = mix(color, mix(tint, vec3(.13,.21,.32), uNight), mist * (.31 + .16 * uSnow));
    gl_FragColor = vec4(color, 1.);
  }
`

export const rockVertex = /* glsl */ `
  attribute vec2 edge;
  varying vec3 vWorld;
  varying vec4 vProjected;
  varying vec2 vEdge;
  void main() {
    vWorld = (modelMatrix * vec4(position, 1.)).xyz;
    vProjected = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
    vEdge = vec2(position.z - edge.x, edge.y);
    gl_Position = vProjected;
  }
`

export const rockFragment = common + /* glsl */ `
  uniform sampler2D uStone, uFilm;
  uniform sampler2D uSky, uMoon, uClouds;
  uniform vec4 uFrame;
  uniform float uLightX, uCenter, uReady;
  varying vec3 vWorld;
  varying vec4 vProjected;
  varying vec2 vEdge;
  void main() {
    vec2 p = vWorld.xz;
    vec2 screen = .5 + .5 * (vProjected.xy / vProjected.w);
    float depth = max(0., vEdge.x);
    float focus = smoothstep(.0, .299, screen.y);
    float blur = .16 + 2.72 * (1.-focus) + .47 * exp(-depth*1.16);
    vec4 speckle = field(p * 65.);
    vec4 patches = field(p * 2.1) * .66 + field(p * 8.4) * .34;
    vec4 clouds = field(p * vec2(.38,.61));
    vec4 broadRock = field(p * .19 + 5.);
    vec2 uv = mat2(.990, .14, -.14, .990) * p * .124 + .07 * clouds.rg + .5;
    vec3 slab = texture2D(uStone, uv, blur).rgb;
    vec3 mineral = texture2D(uStone, mat2(.76,-.65,.65,.76)*p*.072, 1.22+blur).rgb;
    vec3 albedo = mix(slab, mineral, .22 + .32 * broadRock.b);
    albedo = mix(albedo, vec3(.064,.078,.091), .23);
    vec2 grain = slab.g - vec2(texture2D(uStone, uv + vec2(.0008, 0.), blur).g,
                               texture2D(uStone, uv + vec2(0., .0008), blur).g);
    float moisture = texture2D(uFilm, p / 26. + .5).r;
    float pores = .43 * speckle.g + .29 * patches.g + .28 * field(p * 16.).r;
    float wet = smoothstep(.08, .91, moisture * (.21 + 1.19 * pores) + .15 * (pores - .5));
    float film = wet * (.32 + .83 * smoothstep(.42, .71, pores));
    float reach = exp(-depth * .45);
    float wetField = .4*patches.r + .36*clouds.b + .16*broadRock.r + .08*speckle.b;
    float damp = smoothstep(.39, .72, wetField);
    float puddle = smoothstep(.52, .79, wetField + .09 * reach);
    vec2 slope = clamp(grain * 2.1, -.42, .42) + (speckle.rb - .5) * .16;
    slope *= (1. - .39 * wet) * (1.-.34*puddle) * (.18+.82*focus);
    vec3 n = normalize(vec3(slope.x, 1., slope.y));
    vec3 v = normalize(cameraPosition - vWorld);
    vec3 sun = normalize(vec3(.60, .65, -.78));
    float diffuse = max(dot(n, sun), 0.);
    float spec = max(dot(n, normalize(sun + v)), 0.);
    float cold = uNight + uSnow;
    float lit = 1. - min(1., cold);
    float sunLane = bell((screen.x - uLightX + slope.x * .059) / (.050 + depth * .016));
    float broad = bell((screen.x - uLightX) / .30);
    vec3 fill = mix(vec3(.38, .57, .73), vec3(.61, .77, .95), uSnow);
    fill = mix(fill, vec3(.061, .138, .32), uNight);
    vec3 key = mix(vec3(1., .57, .27), vec3(.30, .51, .97), uNight);
    float direct = (.24 + .72 * broad) * reach * (lit + .42 * uNight);
    vec3 color = albedo * (fill + key * diffuse * direct);
    color *= (.52 + .52 * broadRock.r + .39 * clouds.r) * (1. - .42 * wet - .22 * damp - .25*puddle);

    // Broad, broken bands of the sky reflected by meltwater segue into diffuse
    // granite. A fresh track gives a narrower reflection than the rough stone.
    vec2 refl = vec2(uCenter + (screen.x - .5) * uFrame.x, .39 + depth * .073);
    refl.x -= uPan.x * .007;
    refl += slope * .31 + (patches.gb - .5) * .047;
    vec3 reflection = textureLod(uSky, refl, 4.3).rgb;
    if (uNight > 0.) reflection = mix(reflection, textureLod(uMoon, refl, 4.3).rgb, uNight*uReady);
    if (uSnow > 0.) reflection = mix(reflection, textureLod(uClouds, refl, 4.3).rgb, uSnow*uReady);
    float gloss = (.042 + puddle * .164 + damp * .026) * reach + film * .047;
    color += reflection * gloss * (.88 - .51*uSnow);
    float sheen = (.012 + damp * .033 + wet * .081 + puddle*.023) * pow(spec, 19.);
    float sunPath = (.41 + pow(spec, 18.)) * sunLane * reach * (1. - uSnow);
    color += fill * sheen;
    color += key * sunPath * (.102 + film * .104 + damp * .086 + puddle*.096) * (1.-.43*uNight);
    color += key * wet * smoothstep(.74,.92,pores) * (.13 + .4 * sunLane) * (1.- .72*uNight);
    color += key * pow(spec, 91.) * smoothstep(.69,.92,speckle.b) * direct * .34;

    // Powder blows a short distance from the raised edge onto the rough stone.
    float cover = smoothstep(.078,.34,vEdge.y);
    float width = vEdge.y * (.83 + .33 * uSnow);
    float grains = field(p*18.).a*.27 + speckle.a*.16 + patches.g*.42 + clouds.a*.15;
    float trace = smoothstep(.39,.87,grains + .13*uSnow + .16*cover - .13*depth);
    float dust = (1. - smoothstep(width*.29, width+.68, depth)) * trace;
    dust *= .19 + .32*max(cover,uSnow);
    dust += uSnow * smoothstep(.63, .88, grains) * .15 * focus;
    color *= 1. - .36 * max(cover,uSnow) * (1. - smoothstep(width * .63, width + .09, depth));
    color = mix(color, fill * (.68 + .21 * diffuse), dust * (1.-wet));
    color *= (.34 + .66*smoothstep(.0, .44, screen.y)) * (1. - .26*pow(abs(2.*screen.x-1.),2.));
    float pixel = clamp(fwidth(depth), .009, .038);
    gl_FragColor = vec4(color, smoothstep(.048, .048 + 1.21*pixel, depth));
  }
`

export const rimVertex = /* glsl */ `
  uniform float uSnow;
  attribute vec2 edge;
  varying vec3 vWorld, vNormal;
  void main() {
    vec3 p = position;
    #ifndef CHIPS
      float t = clamp((p.z - edge.x + .019) / .58, 0., 1.);
      // Wind scours shallow gaps between mounds instead of coating the whole rim evenly.
      float wind = .5 + .24 * sin(p.x * 2.07 + .51) + .14 * cos(p.x * 4.2 - t) +
        .09 * sin(p.x * 8.61 + 1.3 * t);
      float accumulation = uSnow * smoothstep(.16, .72, wind);
      p.y += accumulation * (.098 * sin(t * 3.14159265) + max(0.,p.y)*.15);
      p.z += accumulation * t * .09;
    #endif
    vWorld = (modelMatrix * vec4(p, 1.)).xyz;
    vNormal = normal;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  }
`

export const rimFragment = common + /* glsl */ `
  varying vec3 vWorld, vNormal;
  void main() {
    vec3 sun = normalize(vec3(.60, .65, -.78));
    vec3 viewDir = normalize(cameraPosition - vWorld);
    vec3 fill = mix(vec3(.35, .51, .67), vec3(.46, .62, .78), uSnow);
    fill = mix(fill, vec3(.063, .136, .255), uNight);
    vec3 beam = mix(vec3(.64, .37, .17), vec3(.18, .29, .48), uNight) * (1. - uSnow);
    vec3 n = normalize(vNormal);
    #ifdef CHIPS
      float facet = pow(max(0., dot(normalize(viewDir + sun), n)), 23.);
      float fresnel = pow(clamp(1. - dot(viewDir, n), 0., 1.), 2.);
      vec3 color = fill * (.26 + .48 * n.y + fresnel * .75) + beam * facet * 1.73;
      color *= .25 + .75 * smoothstep(-.01, .022, vWorld.y);
    #else
      vec3 grain = field(vWorld.xz * 83. + vWorld.y * 27.).rgb;
      n = normalize(n + (grain - .5) * .52);
      float scatter = clamp((dot(sun,n)+.18)*.81, 0., 1.);
      vec3 color = fill * (.73 + .19 * n.y + .19 * grain.r) + beam * scatter;
      color *= .63 + .37 * smoothstep(-.005, .046, vWorld.y);
    #endif
    gl_FragColor = vec4(color, smoothstep(-.006, .013, vWorld.y));
  }
`

export const snowVertex = /* glsl */ `
  uniform float uSnow, uHeight, uTime;
  attribute float seed;
  varying float vAlpha, vSoft;
  void main() {
    vec3 p = position;
    p.y = mod(p.y - uTime * (.48 + seed * .99), 17.);
    float phase = seed * 94. + uTime * (.51 + .29 * seed);
    p.x += sin(phase) * .52 + cos(phase * 1.9) * .148 + .088 * (17. - p.y);
    p.z += cos(phase * .68) * .44;
    vec4 mv = viewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * mv;
    float height = uHeight * projectionMatrix[1][1] / max(1., -mv.z);
    vSoft = 1. - smoothstep(1., 8., -mv.z);
    gl_PointSize = clamp(height * (.009 + .016 * seed + .039 * vSoft), 1.55, 23.);
    vAlpha = uSnow * (.33 + .53 * seed) * (1.-.57 * vSoft) * smoothstep(0., .53, p.y);
  }
`

export const snowFragment = /* glsl */ `
  varying float vAlpha, vSoft;
  void main() {
    vec2 p = gl_PointCoord - .5;
    p.x = p.x * (1.17 - .17 * vSoft) - p.y * .10;
    float a = 1. - smoothstep(.11 - .10*vSoft, .49, length(p));
    gl_FragColor = vec4(.82, .92, 1., a * vAlpha);
  }
`
