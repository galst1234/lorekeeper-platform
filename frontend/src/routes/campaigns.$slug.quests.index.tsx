import { createFileRoute } from "@tanstack/react-router";
import { parseEntityListSearch } from "@/lib/entity-list-search";
import { QuestsPage } from "@/pages/quests-page";

export const Route = createFileRoute("/campaigns/$slug/quests/")({
  validateSearch: parseEntityListSearch,
  component: QuestsPage,
});
