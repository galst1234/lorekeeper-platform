import { CircleCheck, CircleDot, CircleSlash, CircleX } from "lucide-react";
import type { QuestStatus } from "@/api/generated";
import { cn } from "@/lib/utils";

export const QUEST_STATUSES = ["active", "completed", "failed", "abandoned"] as const satisfies readonly QuestStatus[];

export const QUEST_STATUS_DETAILS = {
  active: { label: "Active", icon: CircleDot },
  completed: { label: "Completed", icon: CircleCheck },
  failed: { label: "Failed", icon: CircleX },
  abandoned: { label: "Abandoned", icon: CircleSlash },
} satisfies Record<QuestStatus, { label: string; icon: typeof CircleDot }>;

export function QuestStatusLabel({ status, className }: { status: QuestStatus; className?: string }) {
  const { label, icon: StatusIcon } = QUEST_STATUS_DETAILS[status];
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <StatusIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}
