export interface FuzzyMatchResult<T> {
  item: T
  score: number
}

export function fuzzyScore(query: string, text: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 1
  const target = text.toLowerCase()

  const exactIdx = target.indexOf(q)
  if (exactIdx !== -1) {
    // Substring match gets strong score, earlier match wins
    return 100 + Math.max(0, 40 - exactIdx)
  }

  let qi = 0
  let score = 0
  let streak = 0
  for (let ti = 0; ti < target.length && qi < q.length; ti++) {
    if (target[ti] === q[qi]) {
      qi += 1
      streak += 1
      score += 2 + streak
    } else {
      streak = 0
    }
  }

  return qi === q.length ? score : 0
}

export function filterFuzzy<T>(
  items: T[],
  query: string,
  toSearchText: (item: T) => string
): T[] {
  const q = query.trim()
  if (!q) return items

  const scored: FuzzyMatchResult<T>[] = []
  for (const item of items) {
    const score = fuzzyScore(q, toSearchText(item))
    if (score > 0) {
      scored.push({ item, score })
    }
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.map((entry) => entry.item)
}
