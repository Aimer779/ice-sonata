import { changeIcon, type Icon } from './icons.ts'
import { clamp } from './layout.ts'
import { scaleKeys, scales, type Scale } from './music.ts'
import type { Light } from './stage.ts'
import type { IceAudio } from './audio.ts'
import type { Instrument } from './instrument.ts'

export const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const input = (id: string) => get<HTMLInputElement>(id)

export type TellOptions = {
  sub?: string
  lang?: 'en' | 'zh-CN'
  cadence?: boolean
  duration?: number
}

let messageTimer = 0
let hideTimer = 0

export function hush(cadenceOnly = false) {
  const bubble = get('message')
  if (bubble.hidden || bubble.classList.contains('leaving')) return
  if (cadenceOnly && bubble.dataset.kind !== 'cadence') return
  clearTimeout(messageTimer)
  clearTimeout(hideTimer)
  bubble.classList.add('leaving')
  hideTimer = window.setTimeout(() => {
    bubble.hidden = true
    bubble.classList.remove('leaving')
  }, 520)
}

export function tell(message: string, options: TellOptions = {}) {
  const bubble = get('message')
  clearTimeout(messageTimer)
  clearTimeout(hideTimer)
  bubble.classList.remove('leaving')
  bubble.dataset.kind = options.cadence ? 'cadence' : 'whisper'
  if (options.cadence) {
    const ornament = document.createElement('span')
    ornament.className = 'ornament'
    ornament.setAttribute('aria-hidden', 'true')
    ornament.innerHTML = '<i></i><b></b><i></i>'
    const main = document.createElement('strong')
    main.textContent = message
    if (options.lang) main.lang = options.lang
    const children: HTMLElement[] = [ornament, main]
    if (options.sub) {
      const sub = document.createElement('small')
      sub.textContent = options.sub
      children.push(sub)
    }
    bubble.replaceChildren(...children)
  } else {
    const left = document.createElement('i')
    const text = document.createElement('span')
    const right = document.createElement('i')
    left.setAttribute('aria-hidden', 'true')
    right.setAttribute('aria-hidden', 'true')
    text.textContent = message
    bubble.replaceChildren(left, text, right)
  }
  bubble.hidden = false
  bubble.style.animation = 'none'
  void bubble.offsetWidth
  bubble.style.animation = ''
  messageTimer = window.setTimeout(() => hush(), options.duration ?? (options.cadence ? 3200 : 2400))
}

export function panels() {
  let active: HTMLElement | null = null
  function close(focus = false) {
    if (!active) return
    get(active.dataset.popup!).hidden = true
    active.setAttribute('aria-expanded', 'false')
    if (focus) active.focus()
    active = null
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-popup]')) {
    button.onclick = () => {
      const same = active === button
      close()
      if (same) return
      active = button
      const panel = get(button.dataset.popup!)
      panel.hidden = false
      button.setAttribute('aria-expanded', 'true')
    }
  }
  document.addEventListener('pointerdown', event => {
    if (!(event.target as Element).closest('.panel,[data-popup]')) close()
  }, true)
  document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(button => button.onclick = () => close(true))
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && active) {
      close(true)
      e.preventDefault()
    }
  })
  return close
}

function defaults() {
  return { volume: .78, ambience: .3, tone: .62, names: true, keys: false, motion: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    scale: 'pentatonic' as Scale, light: 'dawn' as Light, assisted: true, tempo: 1, harmony: true, frictionOnly: false }
}

function load() {
  const settings = defaults()
  try {
    const saved = JSON.parse(localStorage.getItem('ice-sonata') || '{}')
    for (const k of ['volume', 'ambience', 'tone'] as const) if (Number.isFinite(saved[k])) settings[k] = clamp(saved[k])
    for (const k of ['motion','keys','names','assisted','harmony','frictionOnly'] as const) if (typeof saved[k] === 'boolean') settings[k] = saved[k]
    if (scaleKeys.includes(saved.scale)) settings.scale = saved.scale
    if (['dawn', 'night', 'snow'].includes(saved.light)) settings.light = saved.light
    if ([.6, .8, 1, 1.2].includes(saved.tempo)) settings.tempo = saved.tempo
  } catch { /* Private browsing may disable storage. */ }
  return settings
}

export function preferences(ice: Instrument, audio: IceAudio, close: () => void, changeLayout: (kind: 'scale' | 'physics') => void) {
  const prefs = load()
  let muted = false
  let reviewing = false
  const weather = get('weather')
  const volume = get('volume')
  const scale = get<HTMLSelectElement>('scale')
  const physics = get<HTMLSelectElement>('physics')
  const lights: Record<Light, [string, Icon]> = { dawn: ['晨曦', 'sunrise'], night: ['月夜', 'moon-star'], snow: ['初雪', 'cloud-snow'] }
  const options = document.querySelectorAll<HTMLButtonElement>('[data-scene]')

  function persist() {
    try { localStorage.setItem('ice-sonata', JSON.stringify(prefs)) } catch { /* Session only. */ }
  }
  function apply() {
    for (const id of ['master', 'tone', 'ambience']) {
      const slider = input(id)
      slider.style.setProperty('--fill', slider.value + '%')
    }
    ice.light = prefs.light
    ice.still = !prefs.motion
    const quiet = muted || prefs.volume === 0
    get<HTMLVideoElement>('movie').muted = quiet
    audio.setMix(quiet ? 0 : prefs.volume, prefs.tone, prefs.ambience, Number(prefs.light === 'night'), Number(prefs.light === 'snow'), prefs.frictionOnly)
    volume.title = quiet ? '开启声音' : '静音'
    volume.setAttribute('aria-label', volume.title)
    volume.setAttribute('aria-pressed', String(quiet))
    changeIcon(volume, quiet ? 'volume-x' : 'volume-2')
    const [title, symbol] = lights[prefs.light]
    changeIcon(weather, symbol)
    weather.querySelector('span')!.textContent = title
    weather.dataset.current = prefs.light
    options.forEach(option => option.setAttribute('aria-pressed', String(option.dataset.scene === prefs.light)))
    get('notes').classList.toggle('unnamed', !prefs.names)
    get('notes').classList.toggle('unkeyed', !prefs.keys)
    get('names').setAttribute('aria-pressed', String(prefs.names))
    input('motion').checked = prefs.motion
    input('keys').checked = prefs.keys
    input('frictionOnly').checked = prefs.frictionOnly
    get('friction-tip').hidden = !prefs.frictionOnly
    for (const key of ['ambience', 'tone', 'harmony']) input(key).disabled = prefs.frictionOnly
    get('backing-label').textContent = prefs.frictionOnly ? '伴奏（纯摩擦声已开启）' : '伴奏'
    input('harmony').checked = prefs.harmony && !prefs.frictionOnly
    get<HTMLSelectElement>('speed').value = String(prefs.tempo)
    physics.value = prefs.assisted ? 'assist' : 'free'
  }

  for (const key of scaleKeys) {
    const s = scales[key]
    const option = new Option(s.name, key)
    option.dataset.meta = s.tones.length + ' 音'
    scale.add(option)
  }
  scale.value = prefs.scale
  for (const option of options) {
    option.onclick = () => {
      prefs.light = option.dataset.scene as Light
      apply()
      persist()
      close()
    }
  }
  for (const [id, key] of [['master', 'volume'], ['tone', 'tone'], ['ambience', 'ambience']] as const) {
    const range = input(id)
    range.value = String(Math.round(prefs[key] * 100))
    range.oninput = () => {
      if (key === 'volume') muted = false
      prefs[key] = Number(range.value) / 100
      apply()
    }
    range.onchange = persist
  }
  for (const key of ['motion','keys','harmony','frictionOnly'] as const) {
    input(key).onchange = () => {
      prefs[key] = input(key).checked
      apply()
      persist()
    }
  }
  get<HTMLSelectElement>('speed').onchange = e => {
    prefs.tempo = Number((e.currentTarget as HTMLSelectElement).value)
    persist()
  }
  volume.onclick = () => {
    if (!prefs.volume) { prefs.volume = .78; input('master').value = '78'; muted = false; persist() }
    else muted = !muted
    apply()
  }
  get('names').onclick = () => { prefs.names = !prefs.names; apply(); persist() }
  physics.onchange = () => {
    prefs.assisted = physics.value === 'assist'
    changeLayout('physics')
    persist()
  }
  scale.onchange = () => {
    delete scale.dataset.override
    delete scale.dataset.overrideMeta
    prefs.scale = scale.value as Scale
    changeLayout('scale')
    persist()
    close()
  }
  const full = get('expand')
  full.hidden = !document.fullscreenEnabled
  full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch { tell('浏览器没有开启全屏') }
  }
  document.addEventListener('fullscreenchange', () => {
    const on = !!document.fullscreenElement
    changeIcon(full, on ? 'minimize-2' : 'maximize-2')
    full.title = on ? '退出全屏' : '全屏'
    full.setAttribute('aria-label', full.title)
  })
  const app = get('app')
  function immerse(value: boolean) {
    close()
    app.classList.toggle('immersive', value)
    if (value) {
      get('hint').classList.add('seen')
      tell('轻点湖景或按 Esc 返回')
    } else {
      hush()
    }
  }
  get('immerse').onclick = () => immerse(true)
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey || reviewing) return
    const clean = app.classList.contains('immersive')
    if ((e.code === 'KeyI' && !(e.target instanceof HTMLSelectElement)) || (e.key === 'Escape' && clean)) {
      e.preventDefault()
      immerse(!clean)
    }
  })
  document.addEventListener('pointerdown', event => {
    if (!reviewing) void audio.unlock().catch(() => tell('请在浏览器中允许声音'))
    if (app.classList.contains('immersive') && event.clientY < innerHeight * .31) immerse(false)
  }, true)
  apply()
  return { prefs, setReview: (open: boolean) => {
    reviewing = open
    if (open) immerse(false)
    for (const id of ['weather', 'tune', 'help']) get<HTMLButtonElement>(id).disabled = open
  } }
}
