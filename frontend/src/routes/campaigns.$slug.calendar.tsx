import { createFileRoute } from "@tanstack/react-router";
import { calendarSearchSchema } from "@/lib/calendar";
import { CampaignCalendarPage } from "@/pages/campaign-calendar-page";

export const Route = createFileRoute("/campaigns/$slug/calendar")({
  validateSearch: calendarSearchSchema,
  component: CampaignCalendarPage,
});
