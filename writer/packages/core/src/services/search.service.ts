import path from 'node:path'
import { toVaultRelativeKey } from '../domain/metadata'
import {
  flattenFileNodes,
  getTitleFromFileName,
  NoteSearchMatch,
  normalizeSlashPath
} from '../domain/note'
import { MetadataRepository, NoteRepository } from '../repositories/contracts'

export interface SearchNotesOptions {
  query: string
  status?: string
  tag?: string
  limit?: number
}

export class SearchService {
  constructor(
    private readonly noteRepo: NoteRepository,
    private readonly metadataRepo: MetadataRepository
  ) {}

  async searchNotes(options: SearchNotesOptions): Promise<NoteSearchMatch[]> {
    const q = options.query.trim().toLowerCase()
    const rootDir = this.noteRepo.getRootDir()
    const [tree, meta] = await Promise.all([
      this.noteRepo.getFileTree(),
      this.metadataRepo.load(rootDir)
    ])
    const files = flattenFileNodes(tree)
    const results: NoteSearchMatch[] = []

    for (const file of files) {
      const rel = normalizeSlashPath(path.relative(rootDir, file.path))
      const key = toVaultRelativeKey(rootDir, file.path)
      const noteStatus = meta.statuses[key]
      const noteTag = meta.tags[key]

      if (options.status && noteStatus?.toLowerCase() !== options.status.toLowerCase()) {
        continue
      }
      if (options.tag) {
        const tagList = (noteTag ?? '')
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean)
        if (!tagList.includes(options.tag.trim().toLowerCase())) {
          continue
        }
      }

      const title = getTitleFromFileName(file.name)
      let score = 0
      let snippet: string | undefined
      let lineNumber: number | undefined

      if (!q) {
        score = 1
      } else {
        if (title.toLowerCase() === q) score += 100
        else if (title.toLowerCase().includes(q)) score += 60
        if (rel.toLowerCase().includes(q)) score += 30
        if (noteStatus?.toLowerCase().includes(q)) score += 20
        if (noteTag?.toLowerCase().includes(q)) score += 20

        const content = await this.noteRepo.readFile(file.path)
        if (content) {
          const lines = content.split('\n')
          for (let i = 0; i < lines.length; i++) {
            const idx = lines[i].toLowerCase().indexOf(q)
            if (idx !== -1) {
              score += 15
              lineNumber = i + 1
              const rawLine = lines[i].trim()
              snippet = rawLine.length > 140 ? `${rawLine.slice(0, 137)}...` : rawLine
              break
            }
          }
        }
      }

      if (score > 0) {
        results.push({
          path: file.path,
          relativePath: rel,
          name: file.name,
          title,
          lastEditTime: file.lastEditTime,
          firstLine: file.firstLine,
          snippet,
          lineNumber,
          score
        })
      }
    }

    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return (b.lastEditTime ?? 0) - (a.lastEditTime ?? 0)
    })

    return options.limit ? results.slice(0, options.limit) : results
  }
}
