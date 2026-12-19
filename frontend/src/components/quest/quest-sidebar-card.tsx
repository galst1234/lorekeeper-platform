import type { QuestResponse } from "@/api/generated";
import { Card, CardContent } from "@/components/ui/card";

interface QuestSidebarCardProps {
  quest: QuestResponse;
}

function formatRelativeDate(dateString: string): string {
  const date = new Date(dateString);
  const differenceInDays = Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (differenceInDays === 0) return "Today";
  if (differenceInDays === 1) return "Yesterday";
  if (differenceInDays < 7) return `${differenceInDays} days ago`;
  if (differenceInDays < 30) return `${Math.floor(differenceInDays / 7)} weeks ago`;
  if (differenceInDays < 365) return `${Math.floor(differenceInDays / 30)} months ago`;
  return `${Math.floor(differenceInDays / 365)} years ago`;
}

export function QuestSidebarCard({ quest }: QuestSidebarCardProps) {
  return (
    <Card className="sticky top-6">
      <CardContent className="flex flex-col gap-4 pt-6">
        <div>
          <p className="text-xs text-muted-foreground">Last updated</p>
          <p className="text-xs text-muted-foreground">{formatRelativeDate(quest.updated_at)}</p>
        </div>
      </CardContent>
    </Card>
  );
}
