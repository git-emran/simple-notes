import { useEffect, useState } from 'react'
import { useStdout } from 'ink'

export interface TerminalSize {
  columns: number
  rows: number
  isCompact: boolean
}

export function useTerminalSize(): TerminalSize {
  const { stdout } = useStdout()
  const target = stdout ?? process.stdout

  const readSize = (): TerminalSize => {
    const columns = target.columns || 80
    const rows = target.rows || 24
    return {
      columns,
      rows,
      isCompact: columns < 88 || rows < 20
    }
  }

  const [size, setSize] = useState<TerminalSize>(readSize)

  useEffect(() => {
    setSize(readSize())
    const handleResize = () => {
      setSize(readSize())
    }
    target.on('resize', handleResize)
    return () => {
      target.off('resize', handleResize)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])

  return size
}
