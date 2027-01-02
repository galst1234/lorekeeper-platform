import { Link, useLocation } from "@tanstack/react-router";
import { ENTITY_KINDS, type EntityDirectiveType } from "@/components/markdown/entity-registry";
import { badgeVariants } from "@/components/ui/badge";
import { isEditorPath } from "@/lib/entity-peek";
import { serializeTagFilter } from "@/lib/tag-filter";
import { cn } from "@/lib/utils";

interface TagRowProps {
  tags: string[];
  campaignSlug: string;
  entityType: EntityDirectiveType;
  className?: string;
}

export function TagRow({ tags, campaignSlug, entityType, className }: TagRowProps) {
  const opensInNewTab = useLocation({ select: (location) => isEditorPath(location.pathname) });
  const kind = ENTITY_KINDS.find((candidate) => candidate.type === entityType);
  if (!kind || tags.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {tags.map((tag) => (
        <Link
          key={tag}
          to={kind.listRouteTo}
          params={{ slug: campaignSlug }}
          search={{ tags: serializeTagFilter([{ kind: "tag", tag }]) }}
          target={opensInNewTab ? "_blank" : undefined}
          rel={opensInNewTab ? "noreferrer" : undefined}
          title={`Show all ${kind.label.toLowerCase()} tagged "${tag}"`}
          className={cn(
            badgeVariants({ variant: "secondary" }),
            "font-normal text-muted-foreground hover:text-foreground"
          )}
        >
          {tag}
        </Link>
      ))}
    </div>
  );
}
