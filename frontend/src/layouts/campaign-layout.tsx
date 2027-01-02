import { getRouteApi, Outlet } from "@tanstack/react-router";
import { EntityPeekDrawer } from "@/components/entity-peek/entity-peek-drawer";
import { CampaignShell } from "@/layouts/campaign-shell";

const Route = getRouteApi("/campaigns/$slug");

export function CampaignLayout() {
  const { slug } = Route.useParams();
  return (
    <CampaignShell slug={slug}>
      <Outlet key={`page:${slug}`} />
      <EntityPeekDrawer key={`drawer:${slug}`} />
    </CampaignShell>
  );
}
