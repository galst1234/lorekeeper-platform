import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import { Suspense, useState } from "react";
import { getMapOptions } from "@/api/generated/@tanstack/react-query.gen";
import { PageContainer } from "@/components/layout/page-container";
import { LazyMapViewer } from "@/components/map/common/lazy-map-viewer";
import { MapInfo } from "@/components/map/map-info";
import { MapSidebarCard } from "@/components/map/map-sidebar-card";
import { SecretsSection } from "@/components/secret/secrets-section";
import { Button } from "@/components/ui/button";

const Route = getRouteApi("/campaigns/$slug/maps/$mapSlug");

export function MapDetailPage() {
  const { slug, mapSlug } = Route.useParams();
  const { data: map } = useSuspenseQuery(getMapOptions({ path: { slug, map_slug: mapSlug } }));
  const router = useRouter();
  const [isEditingPins, setIsEditingPins] = useState(false);
  const imageUploadFailed = Boolean(router.state.location.state.imageUploadFailed);

  return (
    <PageContainer>
      <Link
        to="/campaigns/$slug/maps"
        params={{ slug }}
        className="text-sm text-muted-foreground hover:text-foreground inline-block mb-6"
      >
        ← Back to Maps
      </Link>

      {imageUploadFailed && (
        <p className="text-sm text-destructive mb-4">Image failed to upload — try again from the edit page.</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-8">
        <div className="md:col-span-2">
          <MapInfo map={map} campaignSlug={slug} />
        </div>
        <div>
          <MapSidebarCard map={map} />
        </div>
      </div>
      {map.image_url && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {isEditingPins
              ? "Click the map to add a pin. Drag pins to move them, or click to edit."
              : "Scroll to zoom, drag to pan, and click a pin for details."}
          </p>
          <Button variant="outline" aria-pressed={isEditingPins} onClick={() => setIsEditingPins(!isEditingPins)}>
            {isEditingPins ? "Done" : "Edit pins"}
          </Button>
        </div>
      )}
      <Suspense
        fallback={
          <p role="status" className="flex h-[70vh] items-center justify-center text-muted-foreground">
            Loading map...
          </p>
        }
      >
        <LazyMapViewer map={map} campaignSlug={slug} isEditing={isEditingPins} />
      </Suspense>
      <SecretsSection key={`${slug}:map:${map.slug}`} campaignSlug={slug} entityType="map" entity={map} />
    </PageContainer>
  );
}
