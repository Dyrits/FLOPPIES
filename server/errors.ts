export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function positiveId(value: unknown): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new HttpError(400, 'That id is not valid.');
  return n;
}

export const shortText = (value: unknown, max = 5000): string => (typeof value === 'string' ? value.slice(0, max) : '');
