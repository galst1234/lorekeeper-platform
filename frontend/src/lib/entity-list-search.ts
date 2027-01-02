import { matchesQuery } from "./search.ts";
import { createTagMatcher } from "./tag-filter.ts";

export interface EntityListSearch {
  q?: string;
  tags?: string;
}

export function parseEntityListSearch(search: Record<string, unknown>): EntityListSearch {
  return {
    ...(typeof search.q === "string" && search.q.trim() !== "" ? { q: search.q } : {}),
    ...(typeof search.tags === "string" && search.tags.trim() !== "" ? { tags: search.tags } : {}),
  };
}

export function filterEntities<Entity extends { tags: string[] }>(
  entities: readonly Entity[],
  { q: query = "", tags: tagFilter = "" }: EntityListSearch,
  getName: (entity: Entity) => string
): Entity[] {
  const matchesTags = createTagMatcher(tagFilter);
  return entities.filter((entity) => matchesQuery(getName(entity), query) && matchesTags(entity.tags));
}

export function describeNoMatches({ q: query, tags: tagFilter }: EntityListSearch): string {
  return tagFilter ? "No matches for these filters." : `No matches for "${query ?? ""}".`;
}
