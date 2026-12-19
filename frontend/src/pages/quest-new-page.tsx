import { getRouteApi } from "@tanstack/react-router";
import { QuestPageEditor } from "@/components/quest/quest-page-editor";

const Route = getRouteApi("/campaigns/$slug/quests/new");

export function QuestNewPage() {
  const { slug } = Route.useParams();
  return <QuestPageEditor mode="create" campaignSlug={slug} />;
}
