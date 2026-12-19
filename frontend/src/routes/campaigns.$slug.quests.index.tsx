import { createFileRoute } from "@tanstack/react-router";
import { QuestsPage } from "@/pages/quests-page";

export const Route = createFileRoute("/campaigns/$slug/quests/")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    ...(typeof search.q === "string" && search.q.trim() !== "" ? { q: search.q } : {}),
  }),
  component: QuestsPage,
});
