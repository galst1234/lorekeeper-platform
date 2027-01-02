import type { MapResponse } from "@/api/generated";
import { Card, CardContent } from "@/components/ui/card";

interface MapSidebarCardProps {
  map: MapResponse;
}

function formatRelativeDate(dateString: string): string {
  const date = new Date(dateString);
  const elapsedDays = Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (elapsedDays === 0) return "Today";
  if (elapsedDays === 1) return "Yesterday";
  if (elapsedDays < 7) return `${elapsedDays} days ago`;
  if (elapsedDays < 30) return `${Math.floor(elapsedDays / 7)} weeks ago`;
  if (elapsedDays < 365) return `${Math.floor(elapsedDays / 30)} months ago`;
  return `${Math.floor(elapsedDays / 365)} years ago`;
}

export function MapSidebarCard({ map }: MapSidebarCardProps) {
  return (
    <Card className="sticky top-6">
      <CardContent className="pt-6 space-y-4">
        <div>
          <p className="text-xs text-muted-foreground">Last updated</p>
          <p className="text-xs text-muted-foreground">{formatRelativeDate(map.updated_at)}</p>
        </div>
      </CardContent>
    </Card>
  );
}
