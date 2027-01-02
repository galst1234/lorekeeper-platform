import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Map as MapIcon } from "lucide-react";
import { listMapsOptions } from "@/api/generated/@tanstack/react-query.gen";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { describeNoMatches, type EntityListSearch, filterEntities } from "@/lib/entity-list-search";

interface MapsSectionProps {
  slug: string;
  search: EntityListSearch;
}

export function MapsSection({ slug, search }: MapsSectionProps) {
  const { data: maps } = useSuspenseQuery(listMapsOptions({ path: { slug } }));

  const filtered = filterEntities(maps, search, (map) => map.name);
  const noMatchText = describeNoMatches(search);

  return (
    <div>
      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">{maps.length === 0 ? "No maps yet." : noMatchText}</p>
      ) : (
        <div className="space-y-2">
          {filtered.map((map) => (
            <Card key={map.id} className="px-4 py-3">
              <Link
                to="/campaigns/$slug/maps/$mapSlug"
                params={{ slug, mapSlug: map.slug }}
                className="flex items-center gap-3"
              >
                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-md bg-muted flex items-center justify-center">
                  {map.image_url ? (
                    <img src={map.image_url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <MapIcon className="h-10 w-10 text-muted-foreground" />
                  )}
                </div>
                <div className="flex flex-1 items-center justify-between min-w-0 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium hover:underline truncate">{map.name}</span>
                    {map.restricted && <Badge variant="outline">Restricted</Badge>}
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                </div>
              </Link>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
