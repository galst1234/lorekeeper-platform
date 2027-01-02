import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import { getCharacterOptions } from "@/api/generated/@tanstack/react-query.gen";
import { CharacterInfo } from "@/components/character/character-info";
import { CharacterSidebarCard } from "@/components/character/character-sidebar-card";
import { PageContainer } from "@/components/layout/page-container";
import { SecretsSection } from "@/components/secret/secrets-section";

const Route = getRouteApi("/campaigns/$slug/characters/$characterSlug");

export function CharacterDetailPage() {
  const { slug, characterSlug } = Route.useParams();
  const { data: character } = useSuspenseQuery(getCharacterOptions({ path: { slug, character_slug: characterSlug } }));
  const router = useRouter();
  const imageUploadFailed = Boolean(router.state.location.state.imageUploadFailed);

  return (
    <PageContainer>
      <Link
        to="/campaigns/$slug/characters"
        params={{ slug }}
        className="text-sm text-muted-foreground hover:text-foreground inline-block mb-6"
      >
        ← Back to Characters
      </Link>

      {imageUploadFailed && (
        <p className="text-sm text-destructive mb-4">Image failed to upload — try again from the edit page.</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        <div className="md:col-span-2">
          <CharacterInfo character={character} campaignSlug={slug} />
          <SecretsSection
            key={`${slug}:character:${character.slug}`}
            campaignSlug={slug}
            entityType="character"
            entity={character}
          />
        </div>
        <div>
          <CharacterSidebarCard character={character} />
        </div>
      </div>
    </PageContainer>
  );
}
