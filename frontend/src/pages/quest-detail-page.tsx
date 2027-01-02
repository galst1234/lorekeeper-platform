import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { getQuestOptions } from "@/api/generated/@tanstack/react-query.gen";
import { PageContainer } from "@/components/layout/page-container";
import { QuestInfo } from "@/components/quest/quest-info";
import { QuestSidebarCard } from "@/components/quest/quest-sidebar-card";
import { SecretsSection } from "@/components/secret/secrets-section";

const Route = getRouteApi("/campaigns/$slug/quests/$questSlug");

export function QuestDetailPage() {
  const { slug, questSlug } = Route.useParams();
  const { data: quest } = useSuspenseQuery(getQuestOptions({ path: { slug, quest_slug: questSlug } }));

  return (
    <PageContainer>
      <Link
        to="/campaigns/$slug/quests"
        params={{ slug }}
        className="text-sm text-muted-foreground hover:text-foreground inline-block mb-6"
      >
        ← Back to Quests
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        <div className="md:col-span-2">
          <QuestInfo quest={quest} campaignSlug={slug} />
          <SecretsSection key={`${slug}:quest:${quest.slug}`} campaignSlug={slug} entityType="quest" entity={quest} />
        </div>
        <div>
          <QuestSidebarCard quest={quest} />
        </div>
      </div>
    </PageContainer>
  );
}
