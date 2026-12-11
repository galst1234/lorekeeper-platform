import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { calendarQueryOptions } from "@/api/calendar";
import { getCampaignOptions } from "@/api/generated/@tanstack/react-query.gen";
import { CalendarLoadError } from "@/components/calendar/calendar-load-error";
import { MonthView } from "@/components/calendar/month-view";
import { SpecialDayView } from "@/components/calendar/special-day-view";
import { PageContainer } from "@/components/layout/page-container";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { computeCanonicalSearch, currentDateSearch, isSameSearch } from "@/lib/calendar";

const Route = getRouteApi("/campaigns/$slug/calendar");

export function CampaignCalendarPage() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { data: campaign } = useSuspenseQuery(getCampaignOptions({ path: { slug } }));
  const { data: calendar, isError, isSuccess, refetch, isFetching } = useQuery(calendarQueryOptions(slug));

  const definition = calendar?.definition ?? null;
  const canonical = calendar ? computeCanonicalSearch(calendar.definition, search, calendar.current_day) : null;

  useEffect(() => {
    if (definition && canonical && !isSameSearch(search, canonical)) {
      navigate({
        to: "/campaigns/$slug/calendar",
        params: { slug },
        search: canonical,
        replace: true,
      });
    }
  }, [definition, canonical, search, navigate, slug]);

  if (isError) {
    return (
      <PageContainer className="max-w-2xl">
        <CalendarLoadError retry={refetch} isRetrying={isFetching} />
      </PageContainer>
    );
  }
  if (!isSuccess) return <PageContainer>Loading…</PageContainer>;
  if (!calendar || !definition || !canonical) {
    return <EmptyState slug={slug} isGm={campaign.role === "gm"} />;
  }
  if (!isSameSearch(search, canonical)) {
    return <PageContainer>Loading…</PageContainer>;
  }

  const currentDate = currentDateSearch(definition, calendar.current_day);
  const year = canonical.year;
  if ("special" in canonical) {
    return (
      <SpecialDayView
        definition={definition}
        year={year}
        slug={slug}
        slugValue={canonical.special}
        search={canonical}
        currentDate={currentDate}
      />
    );
  }
  return (
    <MonthView
      definition={definition}
      year={year}
      slug={slug}
      monthOrdinal={canonical.month}
      highlightDay={canonical.day}
      search={canonical}
      currentDate={currentDate}
    />
  );
}

function EmptyState({ slug, isGm }: { slug: string; isGm: boolean }) {
  return (
    <PageContainer className="max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle>No calendar yet</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-muted-foreground">
          {isGm ? (
            <>
              <p>No calendar configured yet.</p>
              <Button asChild>
                <Link to="/campaigns/$slug/settings" params={{ slug }}>
                  Set up a calendar
                </Link>
              </Button>
            </>
          ) : (
            <p>The GM hasn't set up a calendar yet.</p>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
