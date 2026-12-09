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

  const boxWidth = Math.max(42, Math.min(74, maxWidth - 4))

  return (
    <Box
      flexDirection="column"
      width={boxWidth}
      borderStyle="round"
      borderColor="blue"
      paddingX={2}
      paddingY={1}
    >
      <Box justifyContent="space-between" marginBottom={1}>
        <Text bold color="blue">
          Keyboard Shortcuts
        </Text>
        <Text dimColor>Press ? or Esc to close</Text>
      </Box>
      {DEFAULT_KEYBINDINGS.map((item) => (
        <Box key={item.action} justifyContent="space-between">
          <Text color="yellow" bold>
            {(bindings[item.action] ?? item.keys).join(' / ').padEnd(18)}
          </Text>
          <Text>{item.description}</Text>
        </Box>
      ))}
    </Box>
  )
}
