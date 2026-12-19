import React, { useMemo, useState } from 'react'
import { Box, Text, useInput } from 'ink'
import { filterFuzzy } from '../fuzzy.js'

export interface PaletteCommand {
  id: string
  label: string
  category: string
  shortcut?: string
  keywords?: string[]
  run: () => void | Promise<void>
}

interface CommandPaletteProps {
  commands: PaletteCommand[]
  maxWidth: number
  maxHeight?: number
  onClose: () => void
}

function truncateText(value: string, maxLen: number): string {
  if (maxLen <= 1) return value.slice(0, Math.max(0, maxLen))
  if (value.length <= maxLen) return value
  return `${value.slice(0, maxLen - 1)}…`
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  commands,
  maxWidth,
  maxHeight = 20,
  onClose
}) => {
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)

  const filtered = useMemo(
    () =>
      filterFuzzy(commands, query, (c) =>
        `${c.category} ${c.label} ${(c.keywords ?? []).join(' ')}`
      ),
    [commands, query]
  )

  const clampedIdx = Math.min(selectedIndex, Math.max(0, filtered.length - 1))

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input.toLowerCase() === 'p')) {
      onClose()
      return
    }
    if (key.return) {
      const target = filtered[clampedIdx]
      onClose()
      if (target) {
        void target.run()
      }
      return
    }
    if (key.downArrow || (key.ctrl && input.toLowerCase() === 'n')) {
      setSelectedIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)))
      return
    }
    if (key.upArrow || (key.ctrl && input.toLowerCase() === 'k')) {
      setSelectedIndex((i) => Math.max(i - 1, 0))
      return
    }
    if (key.backspace || key.delete) {
      setQuery((q) => q.slice(0, -1))
      setSelectedIndex(0)
      return
    }
    if (input && !key.ctrl && !key.meta) {
      setQuery((q) => q + input)
      setSelectedIndex(0)
    }
  })

  const boxWidth = Math.max(40, Math.min(72, maxWidth - 4))
  const listHeight = Math.max(4, Math.min(10, maxHeight - 7))
  const windowStart = Math.max(
    0,
    Math.min(clampedIdx - Math.floor(listHeight / 2), Math.max(0, filtered.length - listHeight))
  )
  const visible = filtered.slice(windowStart, windowStart + listHeight)
  const innerWidth = Math.max(20, boxWidth - 4)
  const visibleQuery =
    query.length > innerWidth - 4 ? query.slice(-(innerWidth - 4)) : query

  return (
    <Box
      flexDirection="column"
      width={boxWidth}
      height={listHeight + 5}
      borderStyle="round"
      borderColor="cyan"
      paddingX={1}
      paddingY={0}
    >
      <Box justifyContent="space-between">
        <Text bold color="cyan">
          ◆ Command Palette
        </Text>
        <Text dimColor>
          {filtered.length > 0 ? `${clampedIdx + 1}/${filtered.length} · ` : ''}Esc to close
        </Text>
      </Box>
      <Box>
        <Text color="yellow">› </Text>
        <Text>{visibleQuery}</Text>
        <Text color="cyan">▍</Text>
      </Box>
      <Box flexDirection="column" height={listHeight} marginTop={1}>
        {visible.length === 0 ? (
          <Text dimColor>No matching commands</Text>
        ) : (
          visible.map((cmd, idx) => {
            const active = windowStart + idx === clampedIdx
            const shortcutStr = cmd.shortcut ? ` ${cmd.shortcut}` : ''
            const maxLabelLen = Math.max(10, innerWidth - shortcutStr.length)
            const rawLabel = `${active ? '▸ ' : '  '}[${cmd.category}] ${cmd.label}`
            const displayLabel = truncateText(rawLabel, maxLabelLen)

            return (
              <Box key={cmd.id} justifyContent="space-between">
                <Text
                  wrap="truncate-end"
                  color={active ? 'black' : undefined}
                  backgroundColor={active ? 'cyan' : undefined}
                >
                  {displayLabel}
                </Text>
                {shortcutStr ? <Text dimColor>{shortcutStr}</Text> : null}
              </Box>
            )
          })
        )}
      </Box>
    </Box>
  )
}
