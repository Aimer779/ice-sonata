export type Accidental = 'sharp' | 'flat'
export type BackingNote = [beat: number, midi: number, length: number, level: number]
export type Tuning = {
  id: string
  name: string
  tones: number[]
  accidentals?: Accidental
  extended?: boolean
}

export type Excerpt = {
  title: string
  credit: string
  bpm: number
  /** A pitch of 0 is a rest. All durations use the same beat as the accompaniment. */
  melody: [midi: number, length: number][]
  accompaniment: BackingNote[]
}

export function tuning(id: string, name: string, excerpt: Excerpt, accidentals: Accidental = 'sharp'): Tuning {
  const tones = [...new Set(excerpt.melody.map(([midi]) => midi).filter(Boolean))].sort((x, y) => x - y)
  return { id, name, tones, accidentals }
}
