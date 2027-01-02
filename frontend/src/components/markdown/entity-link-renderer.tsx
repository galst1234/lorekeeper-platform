import { EntityPeekLink } from "@/components/entity-peek/common/entity-peek-link";
import type { EntityResolver } from "@/components/markdown/use-entity-resolver";

interface EntityLinkRendererProps {
  entityType?: string;
  slug?: string;
  label?: string;
  campaignSlug: string;
  resolver: EntityResolver;
}

export function EntityLinkRenderer({ entityType, slug, label, campaignSlug, resolver }: EntityLinkRendererProps) {
  const resolved = entityType && slug ? resolver.resolve(entityType, slug) : null;
  const displayText = label || resolved?.name || slug || "";

  if (!resolved || !campaignSlug) {
    return (
      <span className="border-b border-dashed border-destructive/60 text-destructive/80" title="Broken link">
        {displayText}
      </span>
    );
  }

  const linkClassName = "font-medium text-primary underline underline-offset-2 hover:no-underline";

  return (
    <EntityPeekLink
      entityType={resolved.type}
      entitySlug={resolved.slug}
      campaignSlug={campaignSlug}
      className={linkClassName}
    >
      {displayText}
    </EntityPeekLink>
  );
}
