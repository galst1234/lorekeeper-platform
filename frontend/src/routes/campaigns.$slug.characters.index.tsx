import { createFileRoute } from "@tanstack/react-router";
import { parseEntityListSearch } from "@/lib/entity-list-search";
import { CharactersPage } from "@/pages/characters-page";

export const Route = createFileRoute("/campaigns/$slug/characters/")({
  validateSearch: parseEntityListSearch,
  component: CharactersPage,
});
