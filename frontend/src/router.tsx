import type { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import type { PeekLocation } from "./lib/entity-peek";
import { RouteErrorPage } from "./pages/route-error-page";
import { routeTree } from "./routeTree.gen";

export function createAppRouter(queryClient: QueryClient) {
  const router = createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    defaultErrorComponent: RouteErrorPage,
    context: { queryClient, getResolvedLocation: (): PeekLocation | undefined => router.state.resolvedLocation },
  });
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
