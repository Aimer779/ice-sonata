export type BackingNote = [beat: number, midi: number, length: number, level: number]

export type Excerpt = {
  title: string
  credit: string
  bpm: number
  /** A pitch of 0 is a rest. All durations use the same beat as the accompaniment. */
  melody: [midi: number, length: number][]
  accompaniment: BackingNote[]
}

export function tuning(name: string, excerpt: Excerpt) {
  const tones = [...new Set(excerpt.melody.map(([midi]) => midi).filter(Boolean))].sort((x, y) => x - y)
  return { name, tones }
}
