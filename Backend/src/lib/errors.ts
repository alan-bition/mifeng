export class BusinessError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, string[]>,
  ) {
    super(message);
  }
}
export function fail(
  status: number,
  code: string,
  message: string,
  details?: Record<string, string[]>,
): never {
  throw new BusinessError(status, code, message, details);
}
