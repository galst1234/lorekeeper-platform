import { TagFilterInput } from "@/components/tags/tag-filter-input";
import { SearchInput } from "@/components/ui/search-input";
import type { EntityListSearch } from "@/lib/entity-list-search";

interface EntityListFiltersProps {
  campaignSlug: string;
  search: EntityListSearch;
  onSearchChange: (changes: EntityListSearch) => void;
  entityLabel: string;
}

export function EntityListFilters({ campaignSlug, search, onSearchChange, entityLabel }: EntityListFiltersProps) {
  return (
    <div className="grid items-start gap-3 md:grid-cols-2">
      <SearchInput
        value={search.q ?? ""}
        onChange={(value) => onSearchChange({ q: value })}
        placeholder={`Search ${entityLabel}`}
        aria-label={`Search ${entityLabel}`}
      />
      <TagFilterInput
        campaignSlug={campaignSlug}
        value={search.tags ?? ""}
        onChange={(value) => onSearchChange({ tags: value })}
        aria-label={`Filter ${entityLabel} by tags`}
      />
    </div>
  );
}
