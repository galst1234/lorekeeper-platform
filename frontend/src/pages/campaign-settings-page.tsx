import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { getCampaignOptions } from "@/api/generated/@tanstack/react-query.gen";
import { CalendarSettingsCard } from "@/components/calendar/calendar-settings-card";
import { InvitePlayersCard } from "@/components/campaign/invite-players-card";
import { PageContainer } from "@/components/layout/page-container";
import { QuestGroupsSettingsCard } from "@/components/quest/quest-groups-settings-card";

const Route = getRouteApi("/campaigns/$slug/settings");

export function CampaignSettingsPage() {
  const { slug } = Route.useParams();
  const { data: campaign } = useSuspenseQuery(getCampaignOptions({ path: { slug } }));

  return (
    <PageContainer className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>
      <InvitePlayersCard campaignSlug={slug} existingInviteCode={campaign.invite_code} />
      <CalendarSettingsCard campaignSlug={slug} />
      <QuestGroupsSettingsCard campaignSlug={slug} />
    </PageContainer>
  );
}
