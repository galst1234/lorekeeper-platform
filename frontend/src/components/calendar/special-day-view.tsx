import type { CalendarDefinition } from "@/api/generated/types.gen";
import { CalendarHeader } from "@/components/calendar/calendar-navigation";
import { PageContainer } from "@/components/layout/page-container";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type CalendarSearch,
  getSegmentNeighbors,
  type MonthDate,
  resolveYear,
  type SpecialDate,
} from "@/lib/calendar";
import { cn } from "@/lib/utils";

export function SpecialDayView({
  definition,
  year,
  slug,
  slugValue,
  search,
  currentDate,
}: {
  definition: CalendarDefinition;
  year: number;
  slug: string;
  slugValue: string;
  search: CalendarSearch;
  currentDate: MonthDate | SpecialDate;
}) {
  const isCurrentDate = "special" in currentDate && currentDate.year === year && currentDate.special === slugValue;
  const special = (definition.special_days ?? []).find((candidate) => candidate.slug === slugValue);
  const resolved = resolveYear(definition, year);
  const index = resolved.segments.findIndex((segment) => segment.kind === "special" && segment.slug === slugValue);
  const occurs = index >= 0;
  const neighbors = occurs ? getSegmentNeighbors(definition, year, index) : null;

  const describeSlot = (afterMonth: number): string => {
    if (afterMonth === 0) {
      return `before ${definition.months[0]?.name ?? "the first month"}`;
    }
    const before = definition.months[afterMonth - 1];
    const after = definition.months[afterMonth];
    if (!after) return `after ${before?.name ?? "the last month"}`;
    return `between ${before?.name} and ${after.name}`;
  };

  return (
    <PageContainer className="max-w-[100rem] space-y-4">
      <CalendarHeader
        definition={definition}
        slug={slug}
        year={year}
        search={search}
        currentDate={currentDate}
        isOnCurrentDate={isCurrentDate}
        title={`${special?.name ?? slugValue} ${year}`}
        prev={neighbors?.prev ?? null}
        next={neighbors?.next ?? null}
      />
      <Card className={cn(isCurrentDate && "ring-2 ring-primary")} aria-current={isCurrentDate ? "date" : undefined}>
        <CardHeader>
          <CardTitle>{special?.name ?? slugValue}</CardTitle>
          {isCurrentDate && (
            <Badge variant="secondary" className="w-fit">
              Current date
            </Badge>
          )}
        </CardHeader>
        <CardContent className="space-y-2 text-muted-foreground">
          {special && (
            <p>
              {describeSlot(special.after_month)}, {year}
            </p>
          )}
          {special?.leap_only && <p>Occurs only in leap years.</p>}
          {!occurs && <p>This day does not occur in {year}.</p>}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
