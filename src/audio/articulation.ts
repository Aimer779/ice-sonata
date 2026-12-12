/** Returns one accent on restarting or reversing a bow, even if acceleration
 * crosses the quiet and moving thresholds across many animation frames. */
export class StrokeGate {
  private moving = false
  private last: number

  constructor(contact = -Infinity) {
    this.last = contact
  }

  accent(now: number, speed: number, turn: boolean) {
    const restart = !this.moving && speed > 0.065
    if (speed > 0.065) this.moving = true
    if (speed < 0.016) this.moving = false

    const gap = now - this.last
    if (gap < 0.082 || (!turn && !restart)) return 0
    this.last = now
    return turn ? Math.min(1, gap / 0.3) * (0.16 + 0.15 * speed) : 0.24 + 0.18 * speed
  }
}
