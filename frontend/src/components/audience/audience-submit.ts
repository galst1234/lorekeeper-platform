export interface AudienceFormValues {
  restricted: boolean;
  audienceUserIds: string[];
}

export function audienceUserIdsForSubmit(values: AudienceFormValues, requiredUserId: string | null): string[] {
  if (values.restricted && requiredUserId && !values.audienceUserIds.includes(requiredUserId)) {
    return [...values.audienceUserIds, requiredUserId];
  }
  return values.audienceUserIds;
}
