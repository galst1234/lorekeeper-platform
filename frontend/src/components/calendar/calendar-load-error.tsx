import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function CalendarLoadError({ retry, isRetrying }: { retry: () => Promise<unknown>; isRetrying: boolean }) {
  return (
    <Card role="alert" aria-busy={isRetrying}>
      <CardHeader>
        <CardTitle>Calendar unavailable</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          The calendar could not be loaded. Check your connection and try again.
        </p>
        <Button type="button" variant="outline" disabled={isRetrying} onClick={() => void retry()}>
          {isRetrying ? "Retrying…" : "Retry"}
        </Button>
      </CardContent>
    </Card>
  );
}
