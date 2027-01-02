import { Link, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ENTITY_KINDS, type EntityDirectiveType } from "@/components/markdown/entity-registry";
import { formatEntityPeek, nextPeekDepth } from "@/lib/entity-peek";

export function EntityPeekLink({
  entityType,
  entitySlug,
  campaignSlug,
  className,
  children,
}: {
  entityType: EntityDirectiveType;
  entitySlug: string;
  campaignSlug: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const kind = ENTITY_KINDS.find((candidate) => candidate.type === entityType);
  if (!kind) return null;
  return (
    <Link
      to={kind.routeTo}
      params={kind.buildParams(campaignSlug, entitySlug)}
      className={className}
      onClick={(event) => {
        if (
          event.defaultPrevented ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey ||
          event.button !== 0
        )
          return;
        event.preventDefault();
        const peek = formatEntityPeek({ type: entityType, slug: entitySlug });
        const { search, state } = router.state.location;
        if (search.peek === peek) return;
        void router.navigate({
          to: ".",
          search: (previous) => ({ ...previous, peek }),
          resetScroll: false,
          state: { ...state, peekDepth: nextPeekDepth(search.peek, state.peekDepth) },
        });
      }}
    >
      {children}
    </Link>
  );
}
