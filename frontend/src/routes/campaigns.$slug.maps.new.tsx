import { createFileRoute } from "@tanstack/react-router";
import { MapNewPage } from "@/pages/map-new-page";

export const Route = createFileRoute("/campaigns/$slug/maps/new")({
  component: MapNewPage,
});
