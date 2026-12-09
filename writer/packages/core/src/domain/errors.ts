export class WritrError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'WritrError'
    this.code = code
  }
}

export class PathOutsideRootError extends WritrError {
  constructor(candidatePath: string) {
    super('PATH_OUTSIDE_ROOT', `Path is outside notes root: ${candidatePath}`)
    this.name = 'PathOutsideRootError'
  }
}

export class NotFoundError extends WritrError {
  constructor(target: string) {
    super('NOT_FOUND', `Not found: ${target}`)
    this.name = 'NotFoundError'
  }
}

export class ConflictError extends WritrError {
  readonly expectedMtimeMs: number
  readonly actualMtimeMs: number

  constructor(target: string, expectedMtimeMs: number, actualMtimeMs: number) {
    super(
      'CONFLICT',
      `File modified externally before save: ${target} (expected mtime ${expectedMtimeMs}, actual ${actualMtimeMs})`
    )
    this.name = 'ConflictError'
    this.expectedMtimeMs = expectedMtimeMs
    this.actualMtimeMs = actualMtimeMs
  }
}

export class ValidationError extends WritrError {
  constructor(message: string) {
    super('VALIDATION_ERROR', message)
    this.name = 'ValidationError'
  }
}
