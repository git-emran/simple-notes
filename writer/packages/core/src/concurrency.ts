// Runtime-neutral helpers for optimistic-concurrency (no I/O).

const locks = new Map<string, Promise<unknown>>()

/** Serializes async work per key inside this process (check-then-rename / read-modify-write must not interleave). */
export const runExclusive = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
  const previous = locks.get(key) ?? Promise.resolve()
  const run = previous.then(fn, fn)
  const tail = run.catch(() => undefined)
  locks.set(key, tail)
  try {
    return await run
  } finally {
    if (locks.get(key) === tail) locks.delete(key)
  }
}

/** Short randomized pause between optimistic-concurrency retries (cross-process contention). */
export const retryBackoff = (attempt: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.floor(Math.random() * 15 * attempt)))

