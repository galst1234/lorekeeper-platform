export const PIN_ICON_BATCH_SIZE = 100;
export const PIN_ICON_COLUMNS = 4;

export async function loadPinIconBatch<Data extends { name?: string }>(
  names: readonly string[],
  offset: number,
  showAliases: boolean,
  loadIcon: (name: string) => Promise<Data | null>
) {
  const batch = names.slice(offset, offset + PIN_ICON_BATCH_SIZE);
  const loaded = await Promise.all(batch.map(async (name) => ({ name, data: await loadIcon(name).catch(() => null) })));
  return {
    items: loaded.filter(({ name, data }) => showAliases || !data || data.name === name),
    nextOffset: offset + batch.length,
  };
}

export function nextPinIconIndex(index: number, key: string, count: number): number {
  if (key === "ArrowUp") return index >= PIN_ICON_COLUMNS ? index - PIN_ICON_COLUMNS : index;
  if (key === "ArrowDown") {
    const nextRow = (Math.floor(index / PIN_ICON_COLUMNS) + 1) * PIN_ICON_COLUMNS;
    return nextRow < count ? Math.min(count - 1, index + PIN_ICON_COLUMNS) : index;
  }
  if (key === "ArrowLeft") return Math.max(0, index - 1);
  if (key === "ArrowRight") return Math.min(count - 1, index + 1);
  return index;
}
