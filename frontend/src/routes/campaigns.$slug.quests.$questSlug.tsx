import { createFileRoute } from "@tanstack/react-router";
import { QuestDetailPage } from "@/pages/quest-detail-page";

export const Route = createFileRoute("/campaigns/$slug/quests/$questSlug")({
  component: QuestDetailPage,
});
