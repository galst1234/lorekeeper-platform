import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { getQuestOptions } from "@/api/generated/@tanstack/react-query.gen";
import { QuestPageEditor } from "@/components/quest/quest-page-editor";

const Route = getRouteApi("/campaigns/$slug/quests/$questSlug_/edit");

export function QuestEditPage() {
  const { slug, questSlug } = Route.useParams();
  const { data: quest } = useSuspenseQuery(getQuestOptions({ path: { slug, quest_slug: questSlug } }));

  return <QuestPageEditor mode="edit" campaignSlug={slug} quest={quest} />;
}
