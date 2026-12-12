import type { IceAudio } from './audio.ts'
import { changeIcon } from './icons.ts'

function clock(seconds: number) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(n => String(n).padStart(2, '0')).join(':')
}

const mimeTypes = ['video/mp4;codecs=avc1.42E02A,mp4a.40.2', 'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']

// An H.264 recorder may accept a changed canvas size yet mux every subsequent
// frame with the original decoder configuration. Keep one encoder surface per
// take, even if the instrument itself rotates or the window changes monitors.
export function recordingSurface(source: HTMLCanvasElement, output: HTMLCanvasElement) {
  const { width, height } = source
  const scale = Math.min(1, 1920 / Math.max(width, height), 1080 / Math.min(width, height))
  output.width = Math.max(2, 2 * Math.floor(width * scale / 2))
  output.height = Math.max(2, 2 * Math.floor(height * scale / 2))
  const context = output.getContext('2d', { alpha: false })!
  context.fillStyle = '#071322'
  let deadline = 0
  const interval = 1000 / 30
  return {
    stream: output.captureStream(),
    draw(now: number) {
      if (now < deadline) return
      deadline = !deadline || now - deadline >= interval ? now + interval : deadline + interval
      const k = Math.min(output.width / source.width, output.height / source.height)
      const w = Math.round(source.width * k)
      const h = Math.round(source.height * k)
      if (w < output.width || h < output.height) context.fillRect(0, 0, output.width, output.height)
      context.drawImage(source, (output.width - w) >> 1, (output.height - h) >> 1, w, h)
    },
  }
}

/** Capture just the canvas and the post-mix bus. No page controls, desktop or microphone. */
export function setupRecorder(canvas: HTMLCanvasElement, audio: IceAudio,
  inReview: (open: boolean) => void, tell: (text: string) => void) {
  const movie = document.querySelector<HTMLVideoElement>('#movie')!
  const record = document.querySelector<HTMLButtonElement>('#record')!
  const preview = document.querySelector<HTMLButtonElement>('#preview')!
  const save = document.querySelector<HTMLButtonElement>('#save')!
  const time = document.querySelector<HTMLElement>('#duration')!
  const replay = document.querySelector<HTMLElement>('#replay')!
  const dock = document.querySelector<HTMLElement>('#dock')!
  const exit = document.querySelector<HTMLButtonElement>('#exit')!
  const recent = document.querySelector<HTMLButtonElement>('#recent')!
  let recorder: MediaRecorder | undefined
  let duration = 0
  let url = ''
  let timer = 0
  let starting = false
  let capture: ReturnType<typeof recordingSurface> | undefined
  let extension = 'webm'

  function label(text: string) {
    record.querySelector('span')!.textContent = text
  }
  function reset() {
    window.clearInterval(timer)
    record.classList.remove('active')
    label('录制')
    record.title = '录制演奏'
    record.disabled = false
    recent.disabled = false
    capture?.stream.getTracks().forEach(track => track.stop())
    capture = undefined
    recorder = undefined
    starting = false
  }

  function review(open: boolean) {
    dock.hidden = open
    replay.hidden = !open
    movie.hidden = !open
    inReview(open)
    if (open) {
      time.textContent = clock(duration)
      movie.src = url
      if (!document.hidden) void movie.play().catch(() => tell('按回放查看刚刚的演奏'))
    } else {
      movie.pause()
      movie.removeAttribute('src')
      movie.load()
      recent.hidden = false
      recent.querySelector('time')!.textContent = clock(duration)
    }
  }

  function stop() {
    starting = false
    if (!recorder || recorder.state !== 'recording') return
    record.disabled = true
    recorder.stop()
  }

  async function toggle() {
    if (recorder) return stop()
    if (starting) return
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      tell('这个浏览器暂不支持场景录制')
      return
    }
    starting = true
    try {
      await audio.unlock()
      if (!starting || document.hidden) { starting = false; return }
      capture = recordingSurface(canvas, document.createElement('canvas'))
      capture.stream.addTrack(audio.createCaptureStream().getAudioTracks()[0])
      const mimeType = mimeTypes.find(mime => MediaRecorder.isTypeSupported(mime))
      const chunks: Blob[] = []
      const rec = recorder = new MediaRecorder(capture.stream, {
        mimeType, videoBitsPerSecond: 10_000_000, audioBitsPerSecond: 192_000,
      })
      const start = performance.now()
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      rec.onerror = () => {
        rec.onstop = null
        reset()
        tell('录制中断，请重试')
      }
      rec.onstop = () => {
        const type = chunks[0]?.type || rec.mimeType
        reset()
        if (!chunks.length) return tell('录制时间过短，请再试一次')
        if (url) URL.revokeObjectURL(url)
        duration = (performance.now() - start) / 1000
        extension = type.includes('mp4') ? 'mp4' : 'webm'
        url = URL.createObjectURL(new Blob(chunks, { type }))
        review(true)
      }
      rec.start(1000)
      recent.disabled = true
      record.title = '结束录制'
      record.classList.add('active')
      label('00:00')
      timer = window.setInterval(() => label(clock((performance.now() - start) / 1000)), 200)
      starting = false
    } catch (error) {
      reset()
      console.error(error)
      tell('当前设备无法录制，请检查浏览器的视频编码支持')
    }
  }

  function updateButton() {
    changeIcon(preview, movie.paused ? 'play' : 'pause')
    preview.querySelector('span')!.textContent = movie.paused ? '回放' : '暂停'
  }
  movie.onplay = movie.onpause = movie.onended = updateButton
  movie.ontimeupdate = () => {
    if (url) time.textContent = clock(movie.ended ? duration : movie.currentTime) + ' / ' + clock(duration)
  }
  record.onclick = () => { void toggle() }
  preview.onclick = () => {
    if (movie.paused) void movie.play().catch(() => tell('无法播放，请保存后查看'))
    else movie.pause()
  }
  save.onclick = () => {
    const a = document.createElement('a')
    a.href = url
    a.download = '冰奏-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.' + extension
    a.click()
  }
  exit.onclick = () => review(false)
  recent.onclick = () => review(true)
  return {
    stop,
    draw: (now: number) => capture?.draw(now),
    close: () => { if (!replay.hidden) review(false) },
  }
}
