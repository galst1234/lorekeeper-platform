import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { QuestResponse } from "@/api/generated";
import { listQuestsOptions } from "@/api/generated/@tanstack/react-query.gen";
import { RestrictedBadge } from "@/components/audience/restricted-badge";
import { MarkdownContent } from "@/components/markdown/markdown-content";
import { bucketQuestsByStatus, filterQuests } from "@/components/quest/quest-list";
import { QUEST_STATUS_DETAILS, QuestStatusLabel } from "@/components/quest/quest-status";
import { TagRow } from "@/components/tags/tag-row";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

function QuestRow({ quest, campaignSlug }: { quest: QuestResponse; campaignSlug: string }) {
  const StatusIcon = QUEST_STATUS_DETAILS[quest.status].icon;

  return (
    <Collapsible asChild>
      <Card className={cn(quest.status !== "active" && "text-muted-foreground")}>
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            className="group h-auto w-full justify-start whitespace-normal px-4 py-3 text-left hover:bg-transparent dark:hover:bg-transparent"
          >
            <StatusIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words group-hover:underline">{quest.title}</span>
            <ChevronRight
              className="h-4 w-4 shrink-0 transition-transform group-data-[state=open]:rotate-90"
              aria-hidden="true"
            />
          </Button>
        </CollapsibleTrigger>
        {(quest.restricted || quest.tags.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 px-4 pb-3">
            {quest.restricted && (
              <RestrictedBadge campaignSlug={campaignSlug} audienceUserIds={quest.audience_user_ids} />
            )}
            <TagRow tags={quest.tags} />
          </div>
        )}
        <CollapsibleContent className="space-y-4 border-t px-4 py-4">
          {quest.description ? (
            <MarkdownContent content={quest.description} campaignSlug={campaignSlug} />
          ) : (
            <p className="text-sm text-muted-foreground italic">No description yet.</p>
          )}
          <Button asChild variant="outline" size="sm">
            <Link to="/campaigns/$slug/quests/$questSlug" params={{ slug: campaignSlug, questSlug: quest.slug }}>
              Open<span className="sr-only"> {quest.title}</span>
            </Link>
          </Button>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}

export function QuestStatusSections({
  quests,
  campaignSlug,
}: {
  quests: readonly QuestResponse[];
  campaignSlug: string;
}) {
  return (
    <div className="space-y-6">
      {bucketQuestsByStatus(quests).map(({ status, quests: statusQuests }) => (
        <Collapsible key={status} defaultOpen={status === "active"} className="space-y-2">
          <h2>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="group w-full justify-start">
                <QuestStatusLabel status={status} />
                <Badge variant="secondary">{statusQuests.length}</Badge>
                <ChevronRight
                  className="ml-auto h-4 w-4 transition-transform group-data-[state=open]:rotate-90"
                  aria-hidden="true"
                />
              </Button>
            </CollapsibleTrigger>
          </h2>
          <CollapsibleContent className="space-y-2">
            {statusQuests.map((quest) => (
              <QuestRow key={quest.id} quest={quest} campaignSlug={campaignSlug} />
            ))}
          </CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  );
}

export function QuestsSection({ slug, query = "" }: { slug: string; query?: string }) {
  const { data: quests } = useSuspenseQuery(listQuestsOptions({ path: { slug } }));
  const filteredQuests = filterQuests(quests, query);

  return filteredQuests.length === 0 ? (
    <p className="text-sm text-muted-foreground italic">
      {quests.length === 0 ? "No quests yet." : `No matches for "${query}".`}
    </p>
  ) : (
    <QuestStatusSections quests={filteredQuests} campaignSlug={slug} />
  );
}
