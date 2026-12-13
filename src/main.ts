import { init } from '@dimforge/rapier2d-compat'
import { IceAudio } from './audio.ts'
import { get, hush, panels, preferences, tell } from './controls.ts'
import { changeIcon, icon, renderIcons } from './icons.ts'
import { Instrument } from './instrument.ts'
import { noteName, scaleKeys, scales, songs, type Scale, type Song } from './music.ts'
import { Score } from './score.ts'
import { createStage } from './stage.ts'
import { setupRecorder } from './take.ts'
import { enhanceDropdowns } from './dropdown.ts'

async function main() {
  renderIcons()
  const canvas = get<HTMLCanvasElement>('lake')
  const [stage] = await Promise.all([createStage(canvas, {
    dawn: get('dawn'), night: get('night'), snow: get('snow'), granite: get('granite'),
  }), init()])
  const audio = new IceAudio()
  const ice = new Instrument(canvas, stage, audio, get('notes'))
  const close = panels()
  const coach = get('coach')
  const hint = get('hint')
  let reviewing = false
  let selected = 0
  let activeSong: Song | null = null
  const score = new Score({
    stroke: (id, duration) => ice.stroke(id, duration),
    accompany: (midi, duration, level) => audio.accompany(midi, duration, level),
    changed: refresh,
    done: mode => {
      ice.setAssisted(prefs.assisted)
      if (mode === 'guide') {
        tell(score.song.title, {
          sub: '一曲终了',
          lang: score.song.collection ? 'en' : 'zh-CN',
          cadence: true,
          duration: 3400,
        })
      } else {
        tell('试着弹弹看', { sub: '本曲定音已就位', cadence: true, duration: 3200 })
      }
    },
  })
  const { prefs, setReview } = preferences(ice, audio, close, kind => {
    if (kind === 'scale') start('free', null)
    else if (score.mode === 'free') ice.setAssisted(prefs.assisted)
  })
  const dropdowns = enhanceDropdowns()
  const list = get('list')
  const rows = songs.map((song, i) => {
    const button = document.createElement('button')
    const index = document.createElement('b')
    index.textContent = String(i + 1).padStart(2, '0')
    const credit = document.createElement('small')
    credit.textContent = song.collection ?? song.credit
    const title = document.createElement('span')
    title.textContent = song.title
    if (song.collection) title.lang = 'en'
    button.append(index, title, credit, icon('check'))
    button.onclick = () => {
      selected = i
      rows.forEach((row, j) => row.setAttribute('aria-pressed', String(i === j)))
      get('listen').title = '示范：' + song.title
    }
    button.setAttribute('aria-pressed', String(i === selected))
    list.append(button)
    return button
  })

  function start(mode: Score['mode'], song: Song | null = activeSong) {
    close()
    if (mode === 'free') {
      activeSong = song
      score.start('free', song ?? songs[selected])
    } else {
      hint.classList.add('seen')
      hush()
      void audio.unlock()
      activeSong = songs[selected]
      score.start(mode, activeSong)
    }
    arrange()
  }

  function arrange(animate = false) {
    const free = score.mode === 'free'
    const tuning = activeSong ? activeSong.tuning : scales[prefs.scale]
    ice.arrange(tuning, !free || prefs.assisted, animate && tuning.id === ice.tuning.id)
    const select = get<HTMLSelectElement>('scale')
    if (scaleKeys.includes(tuning.id as Scale)) {
      delete select.dataset.override
      delete select.dataset.overrideMeta
      select.value = tuning.id
    } else {
      select.dataset.override = '跟随曲目'
      select.dataset.overrideMeta = tuning.tones.length + ' 音'
      select.value = prefs.scale
    }
    dropdowns.refresh()
  }

  function refresh() {
    const listening = score.mode === 'demo'
    const playing = score.mode !== 'free'
    const song = score.song
    const listen = get('listen')
    listen.querySelector('span')!.textContent = listening ? '停止' : '示范'
    listen.title = listening ? '停止示范' : '示范：' + songs[selected].title
    listen.setAttribute('aria-label', listening ? '停止示范' : '示范演奏')
    listen.setAttribute('aria-pressed', String(listening))
    changeIcon(listen, listening ? 'square' : 'play')
    const songLabel = get('songs').querySelector('span')!
    songLabel.textContent = activeSong ? activeSong.title : '自由演奏'
    songLabel.lang = activeSong?.collection ? 'en' : 'zh-CN'
    coach.hidden = !playing
    ice.next = score.next
    if (!playing) {
      delete coach.dataset.mode
      return
    }
    coach.dataset.mode = score.mode
    coach.setAttribute('aria-label', (listening ? '示范：' : '跟弹：') + song.title)
    coach.style.setProperty('--p', (score.progress * 100).toFixed(2) + '%')
    const title = get('guide-title')
    title.lang = song.collection ? 'en' : 'zh-CN'
    title.textContent = song.title
    if (listening) {
      get('upcoming').replaceChildren()
      return
    }
    const next = song.steps.slice(score.index, score.index + 5)
    const notes = next.map((step, i) => {
      const span = document.createElement('span')
      const midi = song.tuning.tones[step.id]
      span.textContent = noteName(midi, song.tuning.accidentals)
      span.dataset.octave = String(Math.floor(midi / 12) - 5)
      if (!i) {
        const pip = document.createElement('i')
        pip.className = 'pip'
        pip.setAttribute('aria-hidden', 'true')
        span.append(pip)
      }
      return span
    })
    get('upcoming').replaceChildren(...notes)
  }

  ice.onInteract = () => {
    hint.classList.add('seen')
    hush(true)
    if (score.mode === 'demo') {
      ice.releaseAll()
      score.start('free', score.song)
      // Retain the current song's tuning so the player can immediately play what they just heard.
      ice.setAssisted(prefs.assisted)
    }
  }
  ice.onPlay = (id, turn) => score.play(id, turn, performance.now() / 1000)
  get('freestyle').onclick = () => start('free', null)
  get('learn').onclick = () => start('guide', songs[selected])
  get('audition').onclick = () => start('demo', songs[selected])
  get('listen').onclick = () => score.mode === 'demo' ? start('free', activeSong) : start('demo', songs[selected])
  get('reset').onclick = () => {
    const reset = get('reset')
    reset.classList.add('turning')
    reset.onanimationend = () => reset.classList.remove('turning')
    if (score.mode === 'demo') score.start('free', score.song)
    arrange(true)
  }
  const recorder = setupRecorder(canvas, audio, open => {
    close()
    reviewing = open
    if (open) {
      hint.classList.add('seen')
      if (score.mode !== 'free') score.start('free', score.song)
    }
    ice.setEnabled(!open)
    if (!open) ice.setAssisted(prefs.assisted)
    get('notes').hidden = open
    setReview(open)
    audio.setSuspended(open || document.hidden)
  }, tell)
  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.key !== 'Escape') return
    if (reviewing) recorder.close()
    else if (score.mode !== 'free') start('free', activeSong)
  })
  window.addEventListener('blur', () => ice.releaseAll())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      ice.releaseAll()
      recorder.stop()
      get<HTMLVideoElement>('movie').pause()
    }
    audio.setSuspended(document.hidden || reviewing)
    previous = performance.now()
  })
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault()
    ice.releaseAll()
    tell('显卡正在恢复，请稍候')
  })
  canvas.addEventListener('webglcontextrestored', () => arrange())
  start('free', null)
  let previous = performance.now()
  function tick(now: number) {
    const dt = Math.min(.085, Math.max(0, (now - previous) / 1000))
    previous = now
    if (!document.hidden && !reviewing) {
      score.harmony = prefs.harmony && !prefs.frictionOnly
      score.tempo = prefs.tempo
      score.step(dt)
      if (score.mode === 'demo') coach.style.setProperty('--p', (score.progress * 100).toFixed(2) + '%')
      ice.shot = prefs.motion ? score.shot : undefined
      ice.render(dt)
      // Read the WebGL back buffer before the browser composites and discards it.
      recorder.draw(now)
    }
    requestAnimationFrame(tick)
  }
  tick(previous)
  get('loader').setAttribute('aria-hidden', 'true')
  document.body.dataset.ready = 'yes'
}

main().catch(error => {
  console.error(error)
  document.body.dataset.ready = 'error'
  const loader = get('loader')
  loader.querySelector('span')!.textContent = '湖景加载失败。请检查浏览器是否已开启 WebGL 2 和硬件加速。'
  const reload = loader.querySelector('small')!
  reload.textContent = '重新加载'
  reload.onclick = () => location.reload()
})
