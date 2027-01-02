import { getRouteApi } from "@tanstack/react-router";
import { MapPageEditor } from "@/components/map/map-page-editor";

const Route = getRouteApi("/campaigns/$slug/maps/new");

export function MapNewPage() {
  const { slug } = Route.useParams();
  return <MapPageEditor mode="create" campaignSlug={slug} />;
}
