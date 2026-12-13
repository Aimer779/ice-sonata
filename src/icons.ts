import {
  Check, ChevronDown, ChevronUp, CircleHelp, CloudSnow, Download, EyeOff, Hand, Keyboard, Maximize2,
  Minimize2, MoonStar, Move, Music2, Pause, Play, RotateCcw, SlidersHorizontal, Square, Sunrise,
  Type, Video, Volume2, VolumeX, X, createElement,
} from 'lucide'

const icons = {
  check: Check, 'chevron-down': ChevronDown, 'chevron-up': ChevronUp, 'circle-help': CircleHelp,
  'cloud-snow': CloudSnow, download: Download, 'eye-off': EyeOff, hand: Hand, keyboard: Keyboard,
  'maximize-2': Maximize2, 'minimize-2': Minimize2, 'moon-star': MoonStar, move: Move, 'music-2': Music2,
  pause: Pause, play: Play, 'rotate-ccw': RotateCcw, 'sliders-horizontal': SlidersHorizontal, square: Square,
  sunrise: Sunrise, type: Type, video: Video, 'volume-2': Volume2, 'volume-x': VolumeX, x: X,
}
export type Icon = keyof typeof icons
export function icon(id: Icon) {
  return createElement(icons[id], { 'aria-hidden': 'true', 'data-i': id })
}
export function changeIcon(target: HTMLElement, id: Icon) {
  const current = target.querySelector('svg')
  if (current?.getAttribute('data-i') !== id) current?.replaceWith(icon(id))
}

export function renderIcons() {
  for (const el of document.querySelectorAll<HTMLElement>('i[data-i]')) el.replaceWith(icon(el.dataset.i as Icon))
}
