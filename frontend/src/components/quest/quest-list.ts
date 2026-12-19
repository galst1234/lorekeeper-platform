import type { QuestResponse } from "@/api/generated";
import { QUEST_STATUSES } from "@/components/quest/quest-status";
import { matchesQuery } from "@/lib/search";

export function filterQuests(quests: readonly QuestResponse[], query: string): QuestResponse[] {
  return quests.filter((quest) => matchesQuery(quest.title, query));
}

export function bucketQuestsByStatus(quests: readonly QuestResponse[]) {
  return QUEST_STATUSES.map((status) => ({
    status,
    quests: quests
      .filter((quest) => quest.status === status)
      .sort((firstQuest, secondQuest) =>
        firstQuest.title.localeCompare(secondQuest.title, undefined, { sensitivity: "base" })
      ),
  })).filter((section) => section.quests.length > 0);
}
