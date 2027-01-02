import * as Sentry from "@sentry/react";
import { QueryErrorResetBoundary, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useRouter, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight, X } from "lucide-react";
import { type ComponentType, type CSSProperties, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import {
  getCharacterOptions,
  getChronicleEntryOptions,
  getItemOptions,
  getLocationOptions,
  getMapOptions,
  getQuestOptions,
} from "@/api/generated/@tanstack/react-query.gen";
import { CharacterInfo } from "@/components/character/character-info";
import { ChronicleEntryInfo } from "@/components/chronicle/chronicle-entry-info";
import { PeekResizeHandle } from "@/components/entity-peek/peek-resize-handle";
import { ItemInfo } from "@/components/item/item-info";
import { LocationInfo } from "@/components/location/location-info";
import { LazyMapViewer } from "@/components/map/common/lazy-map-viewer";
import { MapInfo } from "@/components/map/map-info";
import { ENTITY_KINDS, type EntityDirectiveType } from "@/components/markdown/entity-registry";
import { QuestInfo } from "@/components/quest/quest-info";
import { SecretsSection } from "@/components/secret/secrets-section";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { isEditorPath, parseEntityPeek } from "@/lib/entity-peek";
import { parseStoredPeekWidth } from "@/lib/entity-peek-width";

const Route = getRouteApi("/campaigns/$slug");
const WIDTH_STORAGE_KEY = "entity-peek-width";

interface PeekBodyProps {
  campaignSlug: string;
  entitySlug: string;
  titleAction: ReactNode;
}

function EntityPeekImage({ imageUrl, name }: { imageUrl: string | null | undefined; name: string }) {
  return imageUrl ? <img src={imageUrl} alt={name} className="mt-4 max-h-80 max-w-full rounded-md" /> : null;
}

function CharacterPeekBody({ campaignSlug, entitySlug, titleAction }: PeekBodyProps) {
  const { data: character } = useSuspenseQuery(
    getCharacterOptions({ path: { slug: campaignSlug, character_slug: entitySlug } })
  );
  return (
    <div className="min-w-0 space-y-6">
      <CharacterInfo
        character={character}
        campaignSlug={campaignSlug}
        readOnly
        titleAction={titleAction}
        media={<EntityPeekImage imageUrl={character.image_url} name={character.name} />}
      />
      <SecretsSection
        key={`${campaignSlug}:character:${character.slug}`}
        campaignSlug={campaignSlug}
        entityType="character"
        entity={character}
        readOnly
      />
    </div>
  );
}

function ItemPeekBody({ campaignSlug, entitySlug, titleAction }: PeekBodyProps) {
  const { data: item } = useSuspenseQuery(getItemOptions({ path: { slug: campaignSlug, item_slug: entitySlug } }));
  return (
    <div className="min-w-0 space-y-6">
      <ItemInfo
        item={item}
        campaignSlug={campaignSlug}
        readOnly
        titleAction={titleAction}
        media={<EntityPeekImage imageUrl={item.image_url} name={item.name} />}
      />
      <SecretsSection
        key={`${campaignSlug}:item:${item.slug}`}
        campaignSlug={campaignSlug}
        entityType="item"
        entity={item}
        readOnly
      />
    </div>
  );
}

function EntryPeekBody({ campaignSlug, entitySlug, titleAction }: PeekBodyProps) {
  const { data: entry } = useSuspenseQuery(
    getChronicleEntryOptions({ path: { slug: campaignSlug, entry_slug: entitySlug } })
  );
  return (
    <div className="min-w-0 space-y-6">
      <ChronicleEntryInfo entry={entry} campaignSlug={campaignSlug} readOnly titleAction={titleAction} />
      <SecretsSection
        key={`${campaignSlug}:entry:${entry.slug}`}
        campaignSlug={campaignSlug}
        entityType="entry"
        entity={entry}
        readOnly
      />
    </div>
  );
}

function LocationPeekBody({ campaignSlug, entitySlug, titleAction }: PeekBodyProps) {
  const { data: location } = useSuspenseQuery(
    getLocationOptions({ path: { slug: campaignSlug, location_slug: entitySlug } })
  );
  return (
    <div className="min-w-0 space-y-6">
      <LocationInfo
        location={location}
        campaignSlug={campaignSlug}
        readOnly
        titleAction={titleAction}
        media={<EntityPeekImage imageUrl={location.image_url} name={location.name} />}
      />
      <SecretsSection
        key={`${campaignSlug}:location:${location.slug}`}
        campaignSlug={campaignSlug}
        entityType="location"
        entity={location}
        readOnly
      />
    </div>
  );
}

function MapPeekBody({ campaignSlug, entitySlug, titleAction }: PeekBodyProps) {
  const { data: map } = useSuspenseQuery(getMapOptions({ path: { slug: campaignSlug, map_slug: entitySlug } }));
  return (
    <div className="min-w-0 space-y-6">
      <MapInfo map={map} campaignSlug={campaignSlug} readOnly titleAction={titleAction} />
      <Suspense
        fallback={
          <p role="status" className="text-sm text-muted-foreground">
            Loading map...
          </p>
        }
      >
        <LazyMapViewer map={map} campaignSlug={campaignSlug} isEditing={false} readOnly heightClassName="h-80" />
      </Suspense>
      <SecretsSection
        key={`${campaignSlug}:map:${map.slug}`}
        campaignSlug={campaignSlug}
        entityType="map"
        entity={map}
        readOnly
      />
    </div>
  );
}

function QuestPeekBody({ campaignSlug, entitySlug, titleAction }: PeekBodyProps) {
  const { data: quest } = useSuspenseQuery(getQuestOptions({ path: { slug: campaignSlug, quest_slug: entitySlug } }));
  return (
    <div className="min-w-0 space-y-6">
      <QuestInfo quest={quest} campaignSlug={campaignSlug} readOnly titleAction={titleAction} />
      <SecretsSection
        key={`${campaignSlug}:quest:${quest.slug}`}
        campaignSlug={campaignSlug}
        entityType="quest"
        entity={quest}
        readOnly
      />
    </div>
  );
}

const PEEK_BODIES: Record<EntityDirectiveType, ComponentType<PeekBodyProps>> = {
  character: CharacterPeekBody,
  item: ItemPeekBody,
  entry: EntryPeekBody,
  location: LocationPeekBody,
  map: MapPeekBody,
  quest: QuestPeekBody,
};

function PeekSkeleton() {
  return (
    <div role="status" aria-label="Loading entity" className="space-y-4">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export function EntityPeekDrawer() {
  const { slug: campaignSlug } = Route.useParams();
  const { peek } = Route.useSearch();
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [lastPeek, setLastPeek] = useState(peek);
  const [width, setWidth] = useState(() => parseStoredPeekWidth(localStorage.getItem(WIDTH_STORAGE_KEY)));

  useEffect(() => {
    localStorage.setItem(WIDTH_STORAGE_KEY, String(width));
  }, [width]);

  const closing = useRef(false);

  useEffect(() => {
    if (!peek) closing.current = false;
  }, [peek]);

  if (peek && peek !== lastPeek) setLastPeek(peek);
  const displayedPeek = peek ?? lastPeek;
  const entity = parseEntityPeek(displayedPeek);
  const kind = ENTITY_KINDS.find((candidate) => candidate.type === entity?.type);
  if (!entity || !kind) return null;
  const PeekBody = PEEK_BODIES[entity.type];

  function closePeek() {
    if (closing.current) return;
    closing.current = true;
    const { peekDepth = 0 } = router.state.location.state;
    if (peekDepth > 0) {
      router.history.go(-peekDepth);
      return;
    }
    void router.navigate({
      to: ".",
      search: (previous) => {
        const { peek: removedPeek, ...search } = previous;
        return search;
      },
      replace: true,
      resetScroll: false,
    });
  }

  const opensInNewTab = isEditorPath(pathname);
  const fullPageLink = (
    <Button
      variant="ghost"
      size="icon"
      className="-mx-2 h-8 w-8 shrink-0 translate-y-0.5 text-muted-foreground"
      asChild
    >
      <Link
        to={kind.routeTo}
        params={kind.buildParams(campaignSlug, entity.slug)}
        target={opensInNewTab ? "_blank" : undefined}
        rel={opensInNewTab ? "noreferrer" : undefined}
        aria-label="Open full page"
        title="Open full page"
      >
        <ArrowUpRight className="h-4 w-4" />
      </Link>
    </Button>
  );

  return (
    <Sheet open={Boolean(peek)} onOpenChange={(open) => !open && closePeek()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:w-(--entity-peek-width) sm:max-w-[95vw]"
        style={{ "--entity-peek-width": `${width}px` } as CSSProperties}
        overlayClassName="bg-background/40"
        onPointerDownOutside={(event) => {
          if (event.detail.originalEvent.button !== 0) event.preventDefault();
        }}
      >
        <div className="flex shrink-0 items-center justify-between px-3 pt-4">
          <SheetClose asChild>
            <Button variant="ghost" size="icon" aria-label="Close entity preview">
              <X className="h-4 w-4" />
            </Button>
          </SheetClose>
          <SheetTitle className="pr-3 text-sm font-normal text-muted-foreground">{kind.singularLabel}</SheetTitle>
          <SheetDescription className="sr-only">Read-only entity preview</SheetDescription>
        </div>
        <div key={displayedPeek} className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">
          <QueryErrorResetBoundary key={displayedPeek}>
            {({ reset }) => (
              <Sentry.ErrorBoundary
                key={displayedPeek}
                onReset={reset}
                fallback={({ resetError }) => (
                  <div role="alert" className="space-y-4">
                    <p className="text-sm text-muted-foreground">Unable to load this entity.</p>
                    <Button variant="outline" onClick={resetError}>
                      Retry
                    </Button>
                  </div>
                )}
              >
                <Suspense key={displayedPeek} fallback={<PeekSkeleton />}>
                  <PeekBody campaignSlug={campaignSlug} entitySlug={entity.slug} titleAction={fullPageLink} />
                </Suspense>
              </Sentry.ErrorBoundary>
            )}
          </QueryErrorResetBoundary>
        </div>
        <PeekResizeHandle width={width} onResize={setWidth} />
      </SheetContent>
    </Sheet>
  );
}
