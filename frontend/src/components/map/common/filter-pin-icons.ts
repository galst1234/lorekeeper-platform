export function filterPinIcons(names: readonly string[], query: string) {
  const normalize = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "-");
  const normalizedQuery = normalize(query);
  return names
    .map((name) => {
      const normalizedName = normalize(name);
      const rank = normalizedName === normalizedQuery ? 0 : normalizedName.startsWith(normalizedQuery) ? 1 : 2;
      return { name, rank, matches: normalizedName.includes(normalizedQuery) };
    })
    .filter((candidate) => candidate.matches)
    .sort((first, second) => first.rank - second.rank || first.name.localeCompare(second.name))
    .map((candidate) => candidate.name);
}
