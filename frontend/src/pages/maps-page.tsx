import { getRouteApi, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { PageContainer } from "@/components/layout/page-container";
import { MapsSection } from "@/components/map/maps-section";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";

const Route = getRouteApi("/campaigns/$slug/maps/");

export function MapsPage() {
  const { slug } = Route.useParams();
  const { q: query = "" } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <PageContainer className="space-y-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Maps</h1>
        <Button asChild size="sm">
          <Link to="/campaigns/$slug/maps/new" params={{ slug }}>
            <Plus className="h-4 w-4" />
            New Map
          </Link>
        </Button>
      </div>
      <SearchInput
        value={query}
        onChange={(value) => navigate({ search: value.trim() ? { q: value } : {}, replace: true })}
        placeholder="Search maps"
        aria-label="Search maps"
      />
      <MapsSection slug={slug} query={query} />
    </PageContainer>
  );
}
