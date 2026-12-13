import { type Accidental, type BackingNote, type Excerpt, type Tuning, tuning } from './excerpt.ts'
import { stars } from './stars.ts'
import { laLand } from './la-land.ts'
import { farewell } from './farewell.ts'

export type { Accidental, Tuning }

const [mia, sun] = laLand
export const scales = {
  pentatonic: { id: 'pentatonic', name: '五声音阶', tones: [57, 60, 62, 64, 67, 69, 72, 74, 76] },
  major: { id: 'major', name: 'C 大调', tones: [60, 62, 64, 65, 67, 69, 71, 72, 74] },
  minor: { id: 'minor', name: 'A 小调', tones: [57, 59, 60, 62, 64, 65, 67, 69, 71] },
  memory: { id: 'memory', name: '我怀念的', tones: [85, 83, 81, 80, 78, 76, 75, 73, 71, 69, 68, 79, 77, 72], extended: true },
} satisfies Record<string, Tuning>
export type Scale = keyof typeof scales
export const scaleKeys = Object.keys(scales) as Scale[]

const sharpNames = ['Do', '♯Do', 'Re', '♯Re', 'Mi', 'Fa', '♯Fa', 'Sol', '♯Sol', 'La', '♯La', 'Si']
const flatNames = ['Do', '♭Re', 'Re', '♭Mi', 'Mi', 'Fa', '♭Sol', 'Sol', '♭La', 'La', '♭Si', 'Si']

export function noteName(midi: number, accidentals: Accidental = 'sharp') {
  return (accidentals === 'flat' ? flatNames : sharpNames)[midi % 12]
}

export type Step = { id: number; beat: number; length: number }
export type Song = {
  title: string
  credit: string
  tuning: Tuning
  bpm: number
  beats: number
  steps: Step[]
  accompaniment: BackingNote[]
  collection?: string
}

const dawnTuning: Tuning = { id: 'song:dawn', name: '湖畔晨光', tones: [62, 64, 66, 67, 69, 71, 72, 74, 76], accidentals: 'sharp' }
const snowTuning: Tuning = { id: 'song:snow', name: '雪落松间', tones: [66, 68, 70, 71, 73, 75, 78, 80], accidentals: 'sharp' }

const chordBank: Record<string, number[]> = {
  C: [48, 55, 64], G: [43, 50, 59], Am: [45, 52, 60], Em: [40, 47, 55],
  F: [41, 48, 57], D: [50, 57, 66], Bm: [47, 54, 62], Dm: [50, 57, 65],
  A: [45, 52, 61], B: [47, 54, 63], Fs: [42, 49, 58], Gsm: [44, 51, 59],
}

// Degrees address physical pieces, so changing instruments never remaps a gesture in mid-phrase.
function score(title: string, credit: string, songTuning: Tuning, bpm: number, bars: [string, string][]): Song {
  const steps: Step[] = []
  const accompaniment: BackingNote[] = []
  let beat = 0
  for (const [chord, line] of bars) {
    const [base, fifth, high] = chordBank[chord]
    for (const [i, midi] of [base, fifth, high, fifth].entries()) {
      accompaniment.push([beat + i, midi, i ? 1.4 : 2.9, i ? .38 : .6])
    }
    for (const token of line.split(' ')) {
      const [key, length = 1] = token.split('/').map(Number)
      if (key) steps.push({ id: key - 1, beat, length })
      beat += length
    }
  }
  return { title, credit, tuning: songTuning, bpm, beats: beat, steps, accompaniment }
}

function excerpt(id: string, piece: Excerpt, options: { collection?: string; accidentals?: Accidental } = {}): Song {
  const { title, bpm, credit, accompaniment } = piece
  const songTuning = tuning('song:' + id, title, piece, options.accidentals ?? 'sharp')
  let beats = 0
  const steps: Step[] = []
  for (const [midi, length] of piece.melody) {
    if (midi) steps.push({ id: songTuning.tones.indexOf(midi), beat: beats, length })
    beats += length
  }
  return { title, credit, collection: options.collection, tuning: songTuning, bpm, beats, steps, accompaniment }
}

export const songs: Song[] = [
  excerpt('stars', stars, { collection: 'La La Land', accidentals: 'flat' }),
  excerpt('mia', mia, { collection: 'La La Land', accidentals: 'sharp' }),
  excerpt('sun', sun, { collection: 'La La Land', accidentals: 'flat' }),
  excerpt('farewell', farewell, { accidentals: 'flat' }),
  score('湖畔晨光', '冰奏原创', dawnTuning, 78, [
    ['G', '4 5 6 8'], ['D', '5/1.5 3/0.5 2 1'], ['Em', '2 4 6/1.5 5/0.5'], ['C', '4/2 2/2'],
    ['G', '4 5 6 8'], ['D', '9 8/0.5 6/0.5 5 3'], ['C', '4 2 1 2'], ['G', '4/3 0'],
  ]),
  score('小星星', '法国民谣', scales.major, 91, [
    ['C', '1 1 5 5'], ['F', '6 6 5/2'], ['Dm', '4 4 3 3'], ['C', '2 2 1/2'],
    ['G', '5 5 4 4'], ['C', '3 3 2/2'], ['G', '5 5 4 4'], ['C', '3 3 2/2'],
    ['C', '1 1 5 5'], ['F', '6 6 5/2'], ['Dm', '4 4 3 3'], ['C', '2 2 1/2'],
  ]),
  score('雪落松间', '冰奏原创', snowTuning, 72, [
    ['B', '4/1.5 5/0.5 6 7'], ['Fs', '5/2 3 1'], ['Gsm', '2 4 5 6'], ['B', '4/3 0'],
    ['B', '6 7 8 7/0.5 6/0.5'], ['Fs', '5 3 1/2'], ['Gsm', '2 6 5 2'], ['B', '4/4'],
  ]),
  score('欢乐颂', '贝多芬', scales.major, 104, [
    ['C', '3 3 4 5'], ['G', '5 4 3 2'], ['C', '1 1 2 3'], ['G', '3/1.5 2/0.5 2/2'],
    ['C', '3 3 4 5'], ['G', '5 4 3 2'], ['C', '1 1 2 3'], ['C', '2/1.5 1/0.5 1/2'],
  ]),
  score('暮色回声', '冰奏原创', scales.pentatonic, 86, [
    ['Am', '1 4 5 6'], ['C', '7 5 4/2'], ['G', '3 5 6 8'], ['Am', '6/3 0'],
    ['F', '7 9 8/0.5 7/0.5 5'], ['G', '6 5 3/2'], ['C', '2 3 4 7'], ['Am', '6/4'],
  ]),
]
export const keyboard = 'ASDFGHJKL;\'ZXCV'.split('')
