import { ConflictError, NotFoundError, PathOutsideRootError, ValidationError } from '@writr/core'

export const EXIT_CODES = {
  OK: 0,
  ERROR: 1,
  USAGE_OR_VALIDATION: 2,
  NOT_FOUND: 3,
  CONFLICT: 4,
  FORBIDDEN_PATH: 5
} as const

export function mapErrorToExitCode(error: unknown): number {
  if (error instanceof PathOutsideRootError) return EXIT_CODES.FORBIDDEN_PATH
  if (error instanceof ConflictError) return EXIT_CODES.CONFLICT
  if (error instanceof NotFoundError) return EXIT_CODES.NOT_FOUND
  if (error instanceof ValidationError) return EXIT_CODES.USAGE_OR_VALIDATION
  return EXIT_CODES.ERROR
}
