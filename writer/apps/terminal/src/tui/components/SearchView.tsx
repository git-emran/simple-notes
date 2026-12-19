import React, { useEffect, useState } from 'react'
import { Box, Text, useInput } from 'ink'
import type { NoteSearchMatch } from '@writr/core'
import { matchesAction, type KeybindingMap } from '../keybindings.js'

interface SearchViewProps {
  width: number
  height: number
  isFocused: boolean
  bindings: KeybindingMap
  onRunSearch: (query: string) => Promise<NoteSearchMatch[]>
  onSelectMatch: (filePath: string) => void
}

export const SearchView: React.FC<SearchViewProps> = ({
  width,
  height,
  isFocused,
  bindings,
  onRunSearch,
  onSelectMatch
}) => {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<NoteSearchMatch[]>([])
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [isTyping, setIsTyping] = useState(true)

  useEffect(() => {
    let active = true
    void onRunSearch(query).then((res) => {
      if (active) {
        setMatches(res)
        setSelectedIndex(0)
      }
    })
    return () => {
      active = false
    }
  }, [onRunSearch, query])

  const clamped = Math.min(selectedIndex, Math.max(0, matches.length - 1))

  useInput(
    (input, key) => {
      if (!isFocused) return

      if (key.tab) {
        setIsTyping((prev) => !prev)
        return
      }

      if (key.return && matches[clamped]) {
        onSelectMatch(matches[clamped].path)
        return
      }

      if (key.downArrow || (!isTyping && matchesAction(bindings, 'navDown', input, key))) {
        setSelectedIndex(Math.min(clamped + 1, Math.max(0, matches.length - 1)))
        return
      }

      if (key.upArrow || (!isTyping && matchesAction(bindings, 'navUp', input, key))) {
        setSelectedIndex(Math.max(0, clamped - 1))
        return
      }

      if (!isTyping && input === '/') {
        setIsTyping(true)
        return
      }

      if (isTyping) {
        if (key.escape) {
          setIsTyping(false)
          return
        }
        if (key.backspace || key.delete) {
          setQuery((q) => q.slice(0, -1))
          return
        }
        if (input && !key.ctrl && !key.meta) {
          setQuery((q) => q + input)
        }
      }
    },
    { isActive: isFocused }
  )

  const maxResults = Math.max(4, height - 9)
  const visible = matches.slice(0, maxResults)

  return (
    <Box flexDirection="column" height={height} width={width} borderStyle="round" borderColor="gray" paddingX={1}>
      <Box justifyContent="space-between">
        <Text bold color="cyan">
          ◆ Search Notes{' '}
          <Text dimColor>
            ({matches.length} {matches.length === 1 ? 'match' : 'matches'})
          </Text>
        </Text>
        <Text dimColor>Tab: {isTyping ? 'navigate list' : 'type query'} • Enter: open</Text>
      </Box>
      <Box borderStyle="round" borderColor={isTyping ? 'cyan' : 'gray'} paddingX={1}>
        <Text color={isTyping ? 'yellow' : 'gray'}>› </Text>
        <Text>{query}</Text>
        {isTyping && <Text color="cyan">▍</Text>}
      </Box>
      <Box flexDirection="column" marginTop={1}>
        {visible.length === 0 ? (
          <Text dimColor>No matching notes.</Text>
        ) : (
          visible.map((m, idx) => {
            const active = idx === clamped
            return (
              <Box key={m.path} flexDirection="column">
                <Text
                  color={active ? 'black' : undefined}
                  backgroundColor={active ? 'cyan' : undefined}
                  bold={active}
                >
                  {active ? '▸ ' : '  '}
                  {m.relativePath}
                  {m.lineNumber ? `:${m.lineNumber}` : ''}
                </Text>
                {(m.snippet || m.firstLine) && (
                  <Text dimColor>
                    {'    '}
                    {(m.snippet ?? m.firstLine ?? '').slice(0, Math.max(20, width - 10))}
                  </Text>
                )}
              </Box>
            )
          })
        )}
      </Box>
    </Box>
  )
}
