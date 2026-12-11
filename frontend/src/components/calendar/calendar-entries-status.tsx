import { Button } from "@/components/ui/button";

export function CalendarEntriesStatus({
  isPending,
  isError,
  retry,
  isFetching,
}: {
  isPending: boolean;
  isError: boolean;
  retry: () => void;
  isFetching: boolean;
}) {
  if (isError) {
    return (
      <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
        Could not load chronicle entries.
        <Button variant="outline" size="sm" onClick={retry} disabled={isFetching}>
          Retry
        </Button>
      </div>
    );
  }
  if (isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading chronicle entries…
      </p>
    );
  return null;
}
