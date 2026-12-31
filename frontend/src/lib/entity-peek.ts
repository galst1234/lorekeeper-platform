import { ENTITY_KINDS, type EntityDirectiveType } from "../components/markdown/entity-registry.ts";

export interface EntityPeek {
  type: EntityDirectiveType;
  slug: string;
}

export interface PeekLocation {
  pathname: string;
  search: { peek?: unknown };
}

export function parseEntityPeek(value: unknown): EntityPeek | null {
  if (typeof value !== "string") return null;
  const separator = value.indexOf(":");
  if (separator === -1) return null;
  const type = value.slice(0, separator);
  const slug = value.slice(separator + 1);
  const kind = ENTITY_KINDS.find((candidate) => candidate.type === type);
  if (!kind || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  return { type: kind.type, slug };
}

export function formatEntityPeek(peek: EntityPeek): string {
  return `${peek.type}:${peek.slug}`;
}

export function isPeekOnlyChange(previous: PeekLocation | null | undefined, next: PeekLocation): boolean {
  return Boolean(previous && previous.pathname === next.pathname && previous.search.peek !== next.search.peek);
}

export function isEditorPath(pathname: string): boolean {
  return pathname.endsWith("/edit") || pathname.endsWith("/new");
}

/**
 * Counts the history entries the drawer added, so closing can go back past exactly those.
 * Stays undefined when the drawer was opened directly by URL, since no entry without it exists to go back to.
 */
export function nextPeekDepth(currentPeek: unknown, currentDepth: number | undefined): number | undefined {
  if (currentDepth === undefined) return currentPeek === undefined ? 1 : undefined;
  return currentDepth + 1;
}
