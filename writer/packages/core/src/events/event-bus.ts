export type ExternalChangeKind = 'note' | 'board' | 'metadata' | 'other'

export type WritrEvents = {
  'note:saved': { path: string; lastEditTime: number }
  'note:created': { path: string }
  'note:deleted': { path: string }
  'note:moved': { src: string; dest: string }
  'board:updated': { vaultRoot: string }
  'metadata:updated': { vaultRoot: string }
  'workspace:switched': { rootDir: string }
  'external:change': {
    eventType: 'rename' | 'change'
    path: string
    kind: ExternalChangeKind
  }
}

export type WritrEventName = keyof WritrEvents
export type WritrEventListener<K extends WritrEventName> = (payload: WritrEvents[K]) => void

export class WritrEventBus {
  private listeners = new Map<WritrEventName, Set<(payload: never) => void>>()

  on<K extends WritrEventName>(event: K, listener: WritrEventListener<K>): () => void {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    const typed = listener as (payload: never) => void
    set.add(typed)
    return () => {
      set?.delete(typed)
    }
  }

  emit<K extends WritrEventName>(event: K, payload: WritrEvents[K]): void {
    const set = this.listeners.get(event)
    if (!set || set.size === 0) return
    for (const listener of Array.from(set)) {
      const fn = listener as WritrEventListener<K>
      fn(payload)
    }
  }

  clear(): void {
    this.listeners.clear()
  }
}
