import { getRouteApi, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { ChronicleSection } from "@/components/chronicle/chronicle-section";
import { PageContainer } from "@/components/layout/page-container";
import { EntityListFilters } from "@/components/tags/entity-list-filters";
import { Button } from "@/components/ui/button";
import { parseEntityListSearch } from "@/lib/entity-list-search";

const Route = getRouteApi("/campaigns/$slug/chronicle/");

export function ChroniclePage() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <PageContainer className="space-y-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Chronicle</h1>
        <Button asChild size="sm">
          <Link to="/campaigns/$slug/chronicle/new" params={{ slug }}>
            <Plus className="h-4 w-4" />
            New Entry
          </Link>
        </Button>
      </div>
      <EntityListFilters
        campaignSlug={slug}
        search={search}
        onSearchChange={(changes) =>
          navigate({ search: (previous) => parseEntityListSearch({ ...previous, ...changes }), replace: true })
        }
        entityLabel="chronicle"
      />
      <ChronicleSection slug={slug} search={search} />
    </PageContainer>
  );
}
