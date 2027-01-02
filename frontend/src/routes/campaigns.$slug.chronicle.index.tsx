import { createFileRoute } from "@tanstack/react-router";
import { parseEntityListSearch } from "@/lib/entity-list-search";
import { ChroniclePage } from "@/pages/chronicle-page";

export const Route = createFileRoute("/campaigns/$slug/chronicle/")({
  validateSearch: parseEntityListSearch,
  component: ChroniclePage,
});
