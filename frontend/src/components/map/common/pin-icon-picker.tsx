import { useQuery } from "@tanstack/react-query";
import { ChevronsUpDown, Dot, Icon } from "lucide-react";
import { forwardRef, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { filterPinIcons } from "./filter-pin-icons";
import { PinIconGrid } from "./pin-icon-grid";
import { loadPinIconLibrary, usePinIcon } from "./pin-icons";

function IconPreview({ name }: { name: string | null }) {
  const data = usePinIcon(name);
  return data ? (
    <Icon icon={data} className="size-4 shrink-0" aria-hidden="true" />
  ) : (
    <Dot className="size-4 shrink-0" aria-hidden="true" />
  );
}

export const PinIconPicker = forwardRef<
  HTMLButtonElement,
  {
    value: string | null;
    onChange: (value: string | null) => void;
    onBlur?: () => void;
    id?: string;
  }
>(({ value, onChange, ...props }, ref) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const library = useQuery({
    queryKey: ["map-pin-icon-library"],
    queryFn: loadPinIconLibrary,
    enabled: open,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const names = library.data?.iconNames;
  const matches = useMemo(() => filterPinIcons(names ?? [], query), [names, query]);
  const content = useRef<HTMLDivElement>(null);
  const select = (name: string | null) => {
    onChange(name);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button {...props} ref={ref} type="button" variant="outline" className="w-full justify-between">
          <IconPreview name={value} />
          <span className="truncate">{value ?? "No icon"}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={content}
        className="w-96 max-w-[calc(100vw-2rem)] p-0"
        align="start"
        onEscapeKeyDown={(event) => {
          event.stopPropagation();
        }}
      >
        <div className="border-b p-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search icons..."
            aria-label="Search pin icons"
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
              event.preventDefault();
              const buttons = content.current?.querySelectorAll<HTMLButtonElement>("[data-pin-icon-cell]");
              buttons?.[event.key === "ArrowDown" ? 0 : buttons.length - 1]?.focus();
            }}
          />
        </div>
        {names ? (
          <PinIconGrid
            key={query}
            names={matches}
            showAliases={Boolean(query.trim())}
            value={value}
            onSelect={select}
          />
        ) : (
          <div className="p-2">
            <Button type="button" variant="ghost" onClick={() => select(null)} aria-pressed={value === null}>
              No icon
            </Button>
          </div>
        )}
        {library.isError ? (
          <div className="p-3 text-sm">
            <p role="alert" className="text-destructive">
              Could not load icons.
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={() => library.refetch()}>
              Retry
            </Button>
          </div>
        ) : !names ? (
          <p role="status" className="p-3 text-sm text-muted-foreground">
            Loading icons...
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
});
PinIconPicker.displayName = "PinIconPicker";
