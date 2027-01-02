import { useQueryClient } from "@tanstack/react-query";
import { type ErrorComponentProps, Link, useMatch, useParams, useRouter } from "@tanstack/react-router";
import { useEffect, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { findEntityKindForRoute, isInsideCampaignLayout, isPageNotFound } from "@/lib/route-error";
import { cn } from "@/lib/utils";

function NotFoundLink({ routeId }: { routeId: string }) {
  const { slug } = useParams({ strict: false });
  const kind = findEntityKindForRoute(routeId);

  return (
    <Button variant="outline" asChild>
      {kind && slug ? (
        <Link to={kind.listRouteTo} params={{ slug }}>
          Back to {kind.label}
        </Link>
      ) : (
        <Link to="/">Back to Your Campaigns</Link>
      )}
    </Button>
  );
}

export function RouteErrorPage({ error }: ErrorComponentProps) {
  const { routeId } = useMatch({ strict: false });
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isRetrying, startRetry] = useTransition();
  const isNotFound = isPageNotFound(routeId, error);

  useEffect(() => {
    // Suspense queries rethrow a cached error on remount, so drop it to make retrying or returning refetch.
    queryClient.removeQueries({
      type: "inactive",
      predicate: (query) => query.state.status === "error" && query.state.data === undefined,
    });
  }, [queryClient]);

  return (
    <div
      role="alert"
      aria-busy={isRetrying}
      className={cn(
        "flex flex-col items-center justify-center gap-4 px-6 py-24 text-center",
        !isInsideCampaignLayout(routeId) && "min-h-screen bg-background"
      )}
    >
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">{isNotFound ? "Page not found" : "Something went wrong"}</h1>
        <p className="text-sm text-muted-foreground">
          {isNotFound
            ? "We couldn't find the page you're looking for."
            : "This page could not be loaded. Check your connection and try again."}
        </p>
      </div>
      {isNotFound ? (
        <NotFoundLink routeId={routeId} />
      ) : (
        <Button variant="outline" disabled={isRetrying} onClick={() => startRetry(() => router.invalidate())}>
          {isRetrying ? "Retrying…" : "Retry"}
        </Button>
      )}
    </div>
  );
}
