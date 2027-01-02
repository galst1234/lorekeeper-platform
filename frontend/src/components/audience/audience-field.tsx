import { useId } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { audienceMemberName } from "@/components/audience/audience-label";
import type { AudienceFormValues } from "@/components/audience/audience-submit";
import { useCampaignAudience } from "@/components/audience/use-campaign-audience";
import { Checkbox } from "@/components/ui/checkbox";
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface AudienceFieldProps {
  campaignSlug: string;
  everyoneLabel?: string;
  entityAudience?: { audienceUserIds: string[]; kind: string };
}

export function AudienceField({ campaignSlug, everyoneLabel = "Everyone", entityAudience }: AudienceFieldProps) {
  const { control } = useFormContext<AudienceFormValues>();
  const restricted = useWatch({ control, name: "restricted" });
  const { members, currentUserId, requiredUserId } = useCampaignAudience(campaignSlug);
  const audienceId = useId();

  return (
    <div className="space-y-4">
      <FormField
        control={control}
        name="restricted"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Access</FormLabel>
            <Select
              value={field.value ? "restricted" : "everyone"}
              onValueChange={(value) => field.onChange(value === "restricted")}
            >
              <FormControl>
                <SelectTrigger ref={field.ref} onBlur={field.onBlur}>
                  <SelectValue />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                <SelectItem value="everyone">{everyoneLabel}</SelectItem>
                <SelectItem value="restricted">Restricted</SelectItem>
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )}
      />
      {restricted && (
        <FormField
          control={control}
          name="audienceUserIds"
          render={({ field }) => (
            <FormItem>
              <fieldset className="space-y-3" aria-describedby={`${audienceId}-description`}>
                <legend className="text-sm font-medium">Audience</legend>
                <div className="max-h-48 space-y-3 overflow-y-auto rounded-md border border-border p-3">
                  {members
                    .filter((member) => member.role !== "gm")
                    .map((member) => {
                      const isRequired = member.user_id === requiredUserId;
                      const checkboxId = `${audienceId}-${member.user_id}`;
                      return (
                        <div key={member.user_id} className="flex items-center gap-2">
                          <Checkbox
                            id={checkboxId}
                            checked={isRequired || field.value.includes(member.user_id)}
                            disabled={isRequired}
                            onBlur={field.onBlur}
                            onCheckedChange={(checked) => {
                              const selectedAudience = checked
                                ? [...field.value, member.user_id]
                                : field.value.filter((userId) => userId !== member.user_id);
                              field.onChange(selectedAudience);
                            }}
                          />
                          <Label htmlFor={checkboxId}>
                            {audienceMemberName(member, currentUserId)}
                            {entityAudience && !entityAudience.audienceUserIds.includes(member.user_id) && (
                              <span className="ml-2 text-muted-foreground">can't see this {entityAudience.kind}</span>
                            )}
                          </Label>
                        </div>
                      );
                    })}
                  {!members.some((member) => member.role !== "gm") && (
                    <p className="text-sm text-muted-foreground">No players in this campaign.</p>
                  )}
                </div>
                <FormDescription id={`${audienceId}-description`}>
                  The GM can always see this.{requiredUserId && " You are always included in the audience."}
                </FormDescription>
              </fieldset>
              <FormMessage />
            </FormItem>
          )}
        />
      )}
    </div>
  );
}
