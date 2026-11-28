export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export function assertNever(value: never): never {
  throw new Error('Unhandled variant: ' + String(value))
}
