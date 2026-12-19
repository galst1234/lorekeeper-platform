import type { QuestGroupResponse, QuestResponse } from "@/api/generated";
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

export function questGroupOptions(groups: readonly QuestGroupResponse[]) {
  return groups.flatMap((group) => [
    { id: group.id, label: group.name },
    ...group.subgroups.map((subgroup) => ({ id: subgroup.id, label: `${group.name} › ${subgroup.name}` })),
  ]);
}

export function bucketQuestsByGroup(quests: readonly QuestResponse[], groups: readonly QuestGroupResponse[]) {
  const knownIds = new Set(questGroupOptions(groups).map((group) => group.id));
  const assignments = new Map<string, QuestResponse[]>();
  const ungrouped: QuestResponse[] = [];
  for (const quest of quests) {
    if (!quest.group_id || !knownIds.has(quest.group_id)) {
      ungrouped.push(quest);
    } else {
      const assigned = assignments.get(quest.group_id) ?? [];
      assigned.push(quest);
      assignments.set(quest.group_id, assigned);
    }
  }
  return {
    ungrouped,
    groups: groups
      .map((group) => ({
        id: group.id,
        name: group.name,
        quests: assignments.get(group.id) ?? [],
        subgroups: group.subgroups
          .map((subgroup) => ({
            ...subgroup,
            quests: assignments.get(subgroup.id) ?? [],
          }))
          .filter((subgroup) => subgroup.quests.length > 0),
      }))
      .filter((group) => group.quests.length > 0 || group.subgroups.length > 0),
  };
}
