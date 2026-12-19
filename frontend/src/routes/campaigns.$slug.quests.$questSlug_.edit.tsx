import { createFileRoute } from "@tanstack/react-router";
import { QuestEditPage } from "@/pages/quest-edit-page";

export const Route = createFileRoute("/campaigns/$slug/quests/$questSlug_/edit")({
  component: QuestEditPage,
});
