import { useSuspenseQuery } from "@tanstack/react-query";
import { getMeOptions, listMembersOptions } from "@/api/generated/@tanstack/react-query.gen";

export function useCampaignAudience(campaignSlug: string) {
  const { data: currentUser } = useSuspenseQuery(getMeOptions());
  const { data: members } = useSuspenseQuery(listMembersOptions({ path: { slug: campaignSlug } }));
  const currentMember = members.find((member) => member.user_id === currentUser.id);

  return {
    members,
    currentUserId: currentUser.id,
    requiredUserId: currentMember?.role === "gm" ? null : currentUser.id,
  };
}
