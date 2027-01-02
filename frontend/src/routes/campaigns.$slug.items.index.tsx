import { createFileRoute } from "@tanstack/react-router";
import { parseEntityListSearch } from "@/lib/entity-list-search";
import { ItemsPage } from "@/pages/items-page";

export const Route = createFileRoute("/campaigns/$slug/items/")({
  validateSearch: parseEntityListSearch,
  component: ItemsPage,
});
