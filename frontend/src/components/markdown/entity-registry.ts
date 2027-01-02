export const ENTITY_KINDS = [
  {
    type: "character",
    label: "Characters",
    singularLabel: "Character",
    listRouteTo: "/campaigns/$slug/characters",
    routeTo: "/campaigns/$slug/characters/$characterSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, characterSlug: entitySlug }),
  },
  {
    type: "item",
    label: "Items",
    singularLabel: "Item",
    listRouteTo: "/campaigns/$slug/items",
    routeTo: "/campaigns/$slug/items/$itemSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, itemSlug: entitySlug }),
  },
  {
    type: "entry",
    label: "Chronicle Entries",
    singularLabel: "Chronicle entry",
    listRouteTo: "/campaigns/$slug/chronicle",
    routeTo: "/campaigns/$slug/chronicle/$entrySlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, entrySlug: entitySlug }),
  },
  {
    type: "location",
    label: "Locations",
    singularLabel: "Location",
    listRouteTo: "/campaigns/$slug/locations",
    routeTo: "/campaigns/$slug/locations/$locationSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, locationSlug: entitySlug }),
  },
  {
    type: "map",
    label: "Maps",
    singularLabel: "Map",
    listRouteTo: "/campaigns/$slug/maps",
    routeTo: "/campaigns/$slug/maps/$mapSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, mapSlug: entitySlug }),
  },
  {
    type: "quest",
    label: "Quests",
    singularLabel: "Quest",
    listRouteTo: "/campaigns/$slug/quests",
    routeTo: "/campaigns/$slug/quests/$questSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, questSlug: entitySlug }),
  },
] as const satisfies ReadonlyArray<{
  type: string;
  label: string;
  singularLabel: string;
  listRouteTo: string;
  routeTo: string;
  buildParams: (campaignSlug: string, entitySlug: string) => Record<string, string>;
}>;

export type EntityKindMeta = (typeof ENTITY_KINDS)[number];
export type EntityDirectiveType = EntityKindMeta["type"];

export const ENTITY_DIRECTIVE_NAMES: ReadonlySet<string> = new Set(ENTITY_KINDS.map((kind) => kind.type));
