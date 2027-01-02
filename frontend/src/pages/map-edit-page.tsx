import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { getMapOptions } from "@/api/generated/@tanstack/react-query.gen";
import { MapPageEditor } from "@/components/map/map-page-editor";

const Route = getRouteApi("/campaigns/$slug/maps/$mapSlug_/edit");

export function MapEditPage() {
  const { slug, mapSlug } = Route.useParams();
  const { data: map } = useSuspenseQuery(getMapOptions({ path: { slug, map_slug: mapSlug } }));

  return <MapPageEditor mode="edit" campaignSlug={slug} map={map} />;
}
