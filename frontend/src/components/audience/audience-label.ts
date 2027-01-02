interface AudienceMember {
  user_id: string;
  display_name: string | null;
  role: string;
}

export function audienceMemberName(member: AudienceMember, currentUserId: string | undefined): string {
  return `${member.display_name ?? member.user_id}${member.user_id === currentUserId ? " (you)" : ""}`;
}

export function audiencePlayerNames(
  audienceUserIds: string[],
  members: AudienceMember[],
  currentUserId: string | undefined
): string[] {
  return members
    .filter((member) => member.role !== "gm" && audienceUserIds.includes(member.user_id))
    .map((member) => audienceMemberName(member, currentUserId));
}

export function secretAudienceLabel(restricted: boolean, entityRestricted: boolean, playerNames: string[]): string {
  if (!restricted) return entityRestricted ? "Everyone who can see this page" : "Everyone";
  return playerNames.length ? `GM, ${playerNames.join(", ")}` : "GM only";
}
