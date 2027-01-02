import { ENTITY_KINDS, type EntityKindMeta } from "../components/markdown/entity-registry.ts";
import { getErrorStatus } from "./api-error.ts";

const CAMPAIGN_ROUTE_ID = "/campaigns/$slug";

/** Finds the entity kind of a detail or edit route; list and creation routes have none. */
export function findEntityKindForRoute(routeId: string): EntityKindMeta | undefined {
  return ENTITY_KINDS.find((kind) => routeId.startsWith(`${kind.listRouteTo}/$`));
}

export function isInsideCampaignLayout(routeId: string): boolean {
  return routeId.startsWith(`${CAMPAIGN_ROUTE_ID}/`);
}

export function isPageNotFound(routeId: string, error: unknown): boolean {
  const status = getErrorStatus(error);
  // The API answers 403 for campaigns the user is not a member of; they must look nonexistent.
  if (routeId === CAMPAIGN_ROUTE_ID) return status === 403 || status === 404;
  return isInsideCampaignLayout(routeId) && status === 404;
}
