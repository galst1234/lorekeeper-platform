export const DEFAULT_PEEK_WIDTH = 576;
export const MIN_PEEK_WIDTH = 360;

export function clampPeekWidth(width: number, viewportWidth: number): number {
  const maximum = Math.max(MIN_PEEK_WIDTH, Math.floor(viewportWidth * 0.95));
  return Math.round(Math.min(Math.max(width, MIN_PEEK_WIDTH), maximum));
}

export function parseStoredPeekWidth(value: string | null): number {
  const width = Number(value);
  return Number.isFinite(width) && width >= MIN_PEEK_WIDTH ? width : DEFAULT_PEEK_WIDTH;
}
