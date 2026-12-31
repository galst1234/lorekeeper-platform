import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext } from "@tanstack/react-router";
import { RootLayout } from "@/layouts/root-layout";
import type { PeekLocation } from "@/lib/entity-peek";

interface RouterContext {
  queryClient: QueryClient;
  getResolvedLocation: () => PeekLocation | undefined;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
});
