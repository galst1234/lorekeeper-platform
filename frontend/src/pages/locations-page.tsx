import { getRouteApi, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { PageContainer } from "@/components/layout/page-container";
import { LocationsSection } from "@/components/location/locations-section";
import { EntityListFilters } from "@/components/tags/entity-list-filters";
import { Button } from "@/components/ui/button";
import { parseEntityListSearch } from "@/lib/entity-list-search";

const Route = getRouteApi("/campaigns/$slug/locations/");

export function LocationsPage() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <PageContainer className="space-y-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Locations</h1>
        <Button asChild size="sm">
          <Link to="/campaigns/$slug/locations/new" params={{ slug }}>
            <Plus className="h-4 w-4" />
            New Location
          </Link>
        </Button>
      </div>
      <EntityListFilters
        campaignSlug={slug}
        search={search}
        onSearchChange={(changes) =>
          navigate({ search: (previous) => parseEntityListSearch({ ...previous, ...changes }), replace: true })
        }
        entityLabel="locations"
      />
      <LocationsSection slug={slug} search={search} />
    </PageContainer>
  );
}
