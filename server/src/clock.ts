// The server's clock: what saves, Versions and archiving are stamped with.
// Tests (TEST_CLOCK) move it on by hand, to try rules that wait minutes or
// days (#69) without waiting.

/** The time now. */
export type Now = () => Date

/** A clock that runs with the real one, plus however far it has been moved on. */
export interface MovableClock {
  now: Now
  /** Moves it on by `ms`. It never goes back. */
  advance(ms: number): void
}

export function createMovableClock(real: Now = () => new Date()): MovableClock {
  let offsetMs = 0
  return {
    now: () => new Date(real().getTime() + offsetMs),
    advance(ms) {
      offsetMs += Math.max(0, ms)
    },
  }
}
