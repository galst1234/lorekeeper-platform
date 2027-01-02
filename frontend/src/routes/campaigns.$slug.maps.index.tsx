import { createFileRoute } from "@tanstack/react-router";
import { parseEntityListSearch } from "@/lib/entity-list-search";
import { MapsPage } from "@/pages/maps-page";

export const Route = createFileRoute("/campaigns/$slug/maps/")({
  validateSearch: parseEntityListSearch,
  component: MapsPage,
});
