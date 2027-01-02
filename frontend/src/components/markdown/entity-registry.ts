export const ENTITY_KINDS = [
  {
    type: "character",
    label: "Characters",
    singularLabel: "Character",
    routeTo: "/campaigns/$slug/characters/$characterSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, characterSlug: entitySlug }),
  },
  {
    type: "item",
    label: "Items",
    singularLabel: "Item",
    routeTo: "/campaigns/$slug/items/$itemSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, itemSlug: entitySlug }),
  },
  {
    type: "entry",
    label: "Chronicle Entries",
    singularLabel: "Chronicle entry",
    routeTo: "/campaigns/$slug/chronicle/$entrySlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, entrySlug: entitySlug }),
  },
  {
    type: "location",
    label: "Locations",
    singularLabel: "Location",
    routeTo: "/campaigns/$slug/locations/$locationSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, locationSlug: entitySlug }),
  },
  {
    type: "map",
    label: "Maps",
    singularLabel: "Map",
    routeTo: "/campaigns/$slug/maps/$mapSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, mapSlug: entitySlug }),
  },
  {
    type: "quest",
    label: "Quests",
    singularLabel: "Quest",
    routeTo: "/campaigns/$slug/quests/$questSlug",
    buildParams: (campaignSlug: string, entitySlug: string) => ({ slug: campaignSlug, questSlug: entitySlug }),
  },
] as const satisfies ReadonlyArray<{
  type: string;
  label: string;
  singularLabel: string;
  routeTo: string;
  buildParams: (campaignSlug: string, entitySlug: string) => Record<string, string>;
}>;

export type EntityKindMeta = (typeof ENTITY_KINDS)[number];
export type EntityDirectiveType = EntityKindMeta["type"];

export const ENTITY_DIRECTIVE_NAMES: ReadonlySet<string> = new Set(ENTITY_KINDS.map((kind) => kind.type));
