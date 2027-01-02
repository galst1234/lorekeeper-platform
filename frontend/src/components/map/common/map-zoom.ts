export function getMaximumMapZoom(fitZoom: number): number {
  return Math.max(fitZoom + 1, 1);
}
