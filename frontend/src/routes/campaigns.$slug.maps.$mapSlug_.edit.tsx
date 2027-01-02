import { createFileRoute } from "@tanstack/react-router";
import { MapEditPage } from "@/pages/map-edit-page";

export const Route = createFileRoute("/campaigns/$slug/maps/$mapSlug_/edit")({
  component: MapEditPage,
});
