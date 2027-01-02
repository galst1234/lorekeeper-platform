import { createFileRoute } from "@tanstack/react-router";
import { MapDetailPage } from "@/pages/map-detail-page";

export const Route = createFileRoute("/campaigns/$slug/maps/$mapSlug")({
  component: MapDetailPage,
});
