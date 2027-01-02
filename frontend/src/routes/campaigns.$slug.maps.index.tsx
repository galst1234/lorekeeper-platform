import { createFileRoute } from "@tanstack/react-router";
import { MapsPage } from "@/pages/maps-page";

export const Route = createFileRoute("/campaigns/$slug/maps/")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    ...(typeof search.q === "string" && search.q.trim() !== "" ? { q: search.q } : {}),
  }),
  component: MapsPage,
});
