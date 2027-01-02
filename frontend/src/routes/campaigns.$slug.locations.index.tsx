import { createFileRoute } from "@tanstack/react-router";
import { parseEntityListSearch } from "@/lib/entity-list-search";
import { LocationsPage } from "@/pages/locations-page";

export const Route = createFileRoute("/campaigns/$slug/locations/")({
  validateSearch: parseEntityListSearch,
  component: LocationsPage,
});
