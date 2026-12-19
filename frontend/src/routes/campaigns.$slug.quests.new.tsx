import { createFileRoute } from "@tanstack/react-router";
import { QuestNewPage } from "@/pages/quest-new-page";

export const Route = createFileRoute("/campaigns/$slug/quests/new")({
  component: QuestNewPage,
});
