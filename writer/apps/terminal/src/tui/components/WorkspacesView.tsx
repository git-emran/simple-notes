import React, { useState } from 'react'
import { Box, Text, useInput } from 'ink'
import type { WorkspaceSummary } from '@writr/core'
import { matchesAction, type KeybindingMap } from '../keybindings.js'

interface WorkspacesViewProps {
  workspaces: WorkspaceSummary[]
  width: number
  height: number
  isFocused: boolean
  bindings: KeybindingMap
  onSwitchWorkspace: (idOrName: string) => Promise<void>
  onAddWorkspace: (name: string, dirPath: string) => Promise<void>
  onRemoveWorkspace: (idOrName: string) => Promise<void>
}

type PromptMode =
  | null
  | { kind: 'add-name'; value: string }
  | { kind: 'add-path'; name: string; value: string }
  | { kind: 'confirm-remove'; target: WorkspaceSummary }

export const WorkspacesView: React.FC<WorkspacesViewProps> = ({
  workspaces,
  width,
  height,
  isFocused,
  bindings,
  onSwitchWorkspace,
  onAddWorkspace,
  onRemoveWorkspace
}) => {
  const [cursorIndex, setCursorIndex] = useState(0)
  const [prompt, setPrompt] = useState<PromptMode>(null)
  const clamped = Math.min(cursorIndex, Math.max(0, workspaces.length - 1))
  const current = workspaces[clamped]

  useInput(
    (input, key) => {
      if (!isFocused) return

      if (prompt) {
        if (key.escape) {
          setPrompt(null)
          return
        }
        if (prompt.kind === 'confirm-remove') {
          if (input.toLowerCase() === 'y' || key.return) {
            const target = prompt.target
            setPrompt(null)
            void onRemoveWorkspace(target.id)
          } else if (input.toLowerCase() === 'n') {
            setPrompt(null)
          }
          return
        }
        if (key.return) {
          const val = prompt.value.trim()
          if (prompt.kind === 'add-name') {
            if (!val) {
              setPrompt(null)
              return
            }
            setPrompt({ kind: 'add-path', name: val, value: '' })
            return
          }
          if (prompt.kind === 'add-path') {
            const wsName = prompt.name
            setPrompt(null)
            if (val) void onAddWorkspace(wsName, val)
            return
          }
        }
        if (key.backspace || key.delete) {
          setPrompt({ ...prompt, value: prompt.value.slice(0, -1) })
          return
        }
        if (input && !key.ctrl && !key.meta) {
          setPrompt({ ...prompt, value: prompt.value + input })
        }
        return
      }

      if (matchesAction(bindings, 'navDown', input, key)) {
        setCursorIndex(Math.min(clamped + 1, Math.max(0, workspaces.length - 1)))
        return
      }
      if (matchesAction(bindings, 'navUp', input, key)) {
        setCursorIndex(Math.max(0, clamped - 1))
        return
      }
      if (matchesAction(bindings, 'open', input, key) && current) {
        void onSwitchWorkspace(current.id)
        return
      }
      if (matchesAction(bindings, 'create', input, key)) {
        setPrompt({ kind: 'add-name', value: '' })
        return
      }
      if (matchesAction(bindings, 'delete', input, key) && current && !current.isDefault) {
        setPrompt({ kind: 'confirm-remove', target: current })
      }
    },
    { isActive: isFocused }
  )

  const maxPathLen = Math.max(16, Math.floor(width * 0.52))

  return (
    <Box flexDirection="column" height={height} width={width} borderStyle="round" borderColor="gray" paddingX={1}>
      <Box justifyContent="space-between">
        <Text bold color="cyan">
          ◆ Workspaces ({workspaces.length})
        </Text>
        <Text dimColor>Enter: switch • n: register new • d: remove</Text>
      </Box>

      {prompt && (
        <Box borderStyle="round" borderColor="yellow" paddingX={1} marginTop={1}>
          {prompt.kind === 'add-name' && (
            <Text color="yellow">Workspace name: {prompt.value}▍ (Enter next)</Text>
          )}
          {prompt.kind === 'add-path' && (
            <Text color="yellow">Directory path for "{prompt.name}": {prompt.value}▍</Text>
          )}
          {prompt.kind === 'confirm-remove' && (
            <Text color="red">Remove workspace "{prompt.target.name}" from list? [y/N]</Text>
          )}
        </Box>
      )}

      <Box flexDirection="column" marginTop={1}>
        {workspaces.map((ws, idx) => {
          const isSelected = idx === clamped
          const displayPath =
            ws.path.length > maxPathLen ? `…${ws.path.slice(-(maxPathLen - 1))}` : ws.path
          return (
            <Box key={ws.id} justifyContent="space-between">
              <Box>
                <Text
                  color={isSelected ? 'black' : ws.active ? 'green' : undefined}
                  backgroundColor={isSelected ? 'cyan' : undefined}
                  bold={ws.active || isSelected}
                >
                  {isSelected ? '▸ ' : '  '}
                  {ws.active ? '● ' : '○ '}
                  {ws.name}
                </Text>
                {ws.active && <Text color="green"> active</Text>}
                {ws.isDefault && <Text dimColor> default</Text>}
              </Box>
              <Text dimColor wrap="truncate-start">
                {displayPath}
              </Text>
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
