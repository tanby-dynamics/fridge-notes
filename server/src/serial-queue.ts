// A serial queue: tasks run one at a time, in the order they were queued. A
// task that fails rejects its own promise and doesn't stop the ones after it.

export type SerialQueue = <T>(task: () => Promise<T>) => Promise<T>

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve()
  return (task) => {
    const run = tail.then(task)
    tail = run.catch(() => {})
    return run
  }
}
