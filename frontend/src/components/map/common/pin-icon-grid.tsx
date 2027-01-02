import { Dot, Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { loadPinIconBatch, nextPinIconIndex } from "./pin-icon-batches";
import { loadPinIcon, type PinIconData } from "./pin-icons";

interface PinIconGridProps {
  names: readonly string[];
  showAliases: boolean;
  value: string | null;
  onSelect: (name: string | null) => void;
}

export function PinIconGrid({ names, showAliases, value, onSelect }: PinIconGridProps) {
  const [items, setItems] = useState<{ name: string; data: PinIconData | null }[]>([]);
  const [offset, setOffset] = useState(0);
  const [requested, setRequested] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);
  const scrollContainer = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!requested) return;
    let current = true;
    void loadPinIconBatch(names, offset, showAliases, loadPinIcon).then((batch) => {
      if (!current) return;
      setItems((previous) => [...previous, ...batch.items]);
      setOffset(batch.nextOffset);
      setRequested(false);
    });
    return () => {
      current = false;
    };
  }, [names, offset, requested, showAliases]);

  useEffect(() => {
    if (requested || offset >= names.length || !sentinel.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setRequested(true);
      },
      { root: scrollContainer.current, rootMargin: "150px" }
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [requested, offset, names.length]);

  const cells = [{ name: null, data: null }, ...items];
  return (
    <div ref={scrollContainer} className="max-h-80 overflow-y-auto overscroll-contain">
      <ul aria-label="Pin icons" className="grid grid-cols-4 gap-1 p-2">
        {cells.map(({ name, data }, index) => {
          const selected = value === name;
          return (
            <li key={name ?? "__none__"} className="min-w-0">
              <button
                type="button"
                title={name ?? "No icon"}
                aria-pressed={selected}
                tabIndex={activeIndex === index ? 0 : -1}
                data-pin-icon-cell
                className={cn(
                  "flex w-full min-w-0 flex-col items-center gap-2 rounded-md border border-transparent px-1 py-3 text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected && "border-primary bg-accent text-accent-foreground"
                )}
                onFocus={() => setActiveIndex(index)}
                onClick={() => onSelect(name)}
                onKeyDown={(event) => {
                  if (!event.key.startsWith("Arrow")) return;
                  event.preventDefault();
                  const nextIndex = nextPinIconIndex(index, event.key, cells.length);
                  const buttons = scrollContainer.current?.querySelectorAll<HTMLButtonElement>("[data-pin-icon-cell]");
                  buttons?.[nextIndex]?.focus();
                }}
              >
                {data ? (
                  <Icon icon={data} className="size-5 shrink-0" aria-hidden="true" />
                ) : (
                  <Dot className="size-5 shrink-0" aria-hidden="true" />
                )}
                <span className="w-full truncate">{name ?? "No icon"}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div ref={sentinel} className="h-px" />
      {requested ? (
        <p role="status" className="p-3 text-sm text-muted-foreground">
          Loading icons...
        </p>
      ) : items.length === 0 ? (
        <p role="status" className="p-3 text-sm text-muted-foreground">
          No matching icons.
        </p>
      ) : null}
    </div>
  );
}
