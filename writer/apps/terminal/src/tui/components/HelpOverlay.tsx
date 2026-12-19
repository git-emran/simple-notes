import React from 'react'
import { Box, Text, useInput } from 'ink'
import { DEFAULT_KEYBINDINGS, type KeybindingMap } from '../keybindings.js'

interface HelpOverlayProps {
  bindings: KeybindingMap
  maxWidth: number
  onClose: () => void
}

export const HelpOverlay: React.FC<HelpOverlayProps> = ({ bindings, maxWidth, onClose }) => {
  useInput((input, key) => {
    if (key.escape || input === '?' || input === 'q' || key.return) {
      onClose()
    }
  })

  const twoColumn = maxWidth >= 96
  const boxWidth = twoColumn
    ? Math.max(82, Math.min(96, maxWidth - 4))
    : Math.max(42, Math.min(74, maxWidth - 4))

  const midpoint = Math.ceil(DEFAULT_KEYBINDINGS.length / 2)
  const leftItems = twoColumn ? DEFAULT_KEYBINDINGS.slice(0, midpoint) : DEFAULT_KEYBINDINGS
  const rightItems = twoColumn ? DEFAULT_KEYBINDINGS.slice(midpoint) : []

  const renderRow = (item: (typeof DEFAULT_KEYBINDINGS)[number]) => (
    <Box key={item.action}>
      <Text color="yellow" bold>
        {(bindings[item.action] ?? item.keys).join(' / ').padEnd(twoColumn ? 15 : 18)}
      </Text>
      <Text wrap="truncate-end">{item.description}</Text>
    </Box>
  )

  return (
    <Box
      flexDirection="column"
      width={boxWidth}
      borderStyle="round"
      borderColor="cyan"
      paddingX={2}
      paddingY={1}
    >
      <Box justifyContent="space-between" marginBottom={1}>
        <Text bold color="cyan">
          ◆ Keyboard Shortcuts
        </Text>
        <Text dimColor>Press ? or Esc to close</Text>
      </Box>
      <Box flexDirection="row" justifyContent="space-between">
        <Box flexDirection="column" width={twoColumn ? Math.floor((boxWidth - 8) / 2) : undefined}>
          {leftItems.map(renderRow)}
        </Box>
        {twoColumn && (
          <Box flexDirection="column" width={Math.floor((boxWidth - 8) / 2)}>
            {rightItems.map(renderRow)}
          </Box>
        )}
      </Box>
    </Box>
  )
}
