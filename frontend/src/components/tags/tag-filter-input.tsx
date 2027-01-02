import { useQuery } from "@tanstack/react-query";
import { Command as CommandPrimitive } from "cmdk";
import { Tag, X } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { listCampaignTagsOptions } from "@/api/generated/@tanstack/react-query.gen";
import { Badge } from "@/components/ui/badge";
import { Command, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { useHorizontalScrollFade } from "@/hooks/use-horizontal-scroll-fade";
import {
  asTagFilterSymbol,
  describeParenthesesProblem,
  detachTokens,
  parseTagFilter,
  serializeTagFilter,
  TAG_FILTER_KEYWORDS,
  type TagFilterToken,
} from "@/lib/tag-filter";
import { cn } from "@/lib/utils";

interface TagFilterInputProps {
  campaignSlug: string;
  value: string;
  onChange: (value: string) => void;
  "aria-label": string;
}

interface FilterItem {
  id: number;
  token: TagFilterToken;
}

let lastItemId = 0;

function createItems(tokens: readonly TagFilterToken[]): FilterItem[] {
  return tokens.map((token) => {
    lastItemId += 1;
    return { id: lastItemId, token };
  });
}

export function TagFilterInput({ campaignSlug, value, onChange, "aria-label": ariaLabel }: TagFilterInputProps) {
  const { data: campaignTags } = useQuery(listCampaignTagsOptions({ path: { slug: campaignSlug } }));
  const availableTags = campaignTags?.tags ?? [];

  const [items, setItems] = useState(() => createItems(parseTagFilter(value)));
  const [cursor, setCursor] = useState(items.length);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [highlighted, setHighlighted] = useState("");
  const pendingValues = useRef<string[]>([]);
  const shouldRevealCursor = useRef(true);
  const fieldRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const problemId = useId();
  const scrollFadeStyle = useHorizontalScrollFade(scrollRef, items.length);

  // The URL catches up with edits asynchronously, so only values this field did not send itself replace its content.
  useEffect(() => {
    const pendingIndex = pendingValues.current.indexOf(value);
    if (pendingIndex !== -1) {
      pendingValues.current = pendingValues.current.slice(pendingIndex + 1);
      return;
    }
    pendingValues.current = [];
    const nextItems = createItems(parseTagFilter(value));
    setItems(nextItems);
    setCursor(nextItems.length);
    setDraft("");
    shouldRevealCursor.current = true;
  }, [value]);

  useLayoutEffect(() => {
    if (!shouldRevealCursor.current) return;
    shouldRevealCursor.current = false;
    if (cursor === items.length) scrollToEnd();
    else inputRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const resizeObserver = new ResizeObserver(() => {
      if (document.activeElement !== inputRef.current) container.scrollLeft = container.scrollWidth;
    });
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, []);

  function scrollToEnd() {
    const container = scrollRef.current;
    if (container) container.scrollLeft = container.scrollWidth;
  }

  function moveCursor(nextCursor: number) {
    setCursor(nextCursor);
    shouldRevealCursor.current = true;
  }

  function updateItems(nextItems: FilterItem[], nextCursor: number) {
    const nextValue = serializeTagFilter(nextItems.map((item) => item.token));
    setItems(nextItems);
    moveCursor(nextCursor);
    if (nextValue === value) pendingValues.current = [];
    else pendingValues.current.push(nextValue);
    onChange(nextValue);
  }

  function insertTokens(tokens: TagFilterToken[], nextDraft = "") {
    updateItems([...items.slice(0, cursor), ...createItems(tokens), ...items.slice(cursor)], cursor + tokens.length);
    setDraft(nextDraft);
    inputRef.current?.focus();
  }

  function removeItem(index: number) {
    updateItems(
      items.filter((_, itemIndex) => itemIndex !== index),
      index < cursor ? cursor - 1 : cursor
    );
  }

  function handleDraftChange(text: string) {
    const detached = detachTokens(text, availableTags);
    if (detached.tokens.length > 0) insertTokens(detached.tokens, detached.draft);
    else setDraft(text);
    setOpen(true);
  }

  const normalizedDraft = draft.trim().toLowerCase();
  const suggestions = availableTags
    .filter((tag) => tag.includes(normalizedDraft))
    .sort((first, second) => Number(second.startsWith(normalizedDraft)) - Number(first.startsWith(normalizedDraft)));
  const isTypingKeyword = TAG_FILTER_KEYWORDS.some((keyword) => keyword.startsWith(normalizedDraft));
  const showNoMatches = suggestions.length === 0 && !isTypingKeyword;
  const parenthesesProblem = focused ? null : describeParenthesesProblem(items.map((item) => item.token));
  const isEmpty = items.length === 0 && draft === "";

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === ",") {
      event.preventDefault();
      if (normalizedDraft !== "" && suggestions.length > 0) {
        insertTokens([{ kind: "tag", tag: suggestions.includes(highlighted) ? highlighted : suggestions[0] }]);
      }
      return;
    }
    if (event.key === "Enter") {
      const symbol = asTagFilterSymbol(draft);
      if (symbol && !availableTags.includes(normalizedDraft)) {
        event.preventDefault();
        insertTokens([{ kind: "symbol", symbol }]);
      }
      return;
    }
    if (draft !== "") return;
    if (event.key === "ArrowLeft" && cursor > 0) {
      event.preventDefault();
      moveCursor(cursor - 1);
    } else if (event.key === "ArrowRight" && cursor < items.length) {
      event.preventDefault();
      moveCursor(cursor + 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveCursor(0);
    } else if (event.key === "End") {
      event.preventDefault();
      moveCursor(items.length);
    } else if (event.key === "Backspace" && cursor > 0) {
      event.preventDefault();
      removeItem(cursor - 1);
    } else if (event.key === "Delete" && cursor < items.length) {
      event.preventDefault();
      removeItem(cursor);
    }
  }

  function handleBlur() {
    const isWindowSwitch = document.activeElement === inputRef.current;
    if (isWindowSwitch) return;
    setFocused(false);
    moveCursor(items.length);
  }

  function keepInputFocused(event: MouseEvent<HTMLElement>) {
    if (event.target !== inputRef.current) event.preventDefault();
  }

  function placeCursorBeside(event: MouseEvent<HTMLElement>, index: number) {
    const bounds = event.currentTarget.getBoundingClientRect();
    moveCursor(event.clientX < bounds.left + bounds.width / 2 ? index : index + 1);
    inputRef.current?.focus();
    setOpen(true);
  }

  function renderItem({ id, token }: FilterItem, index: number) {
    if (token.kind === "symbol") {
      return (
        <button
          key={id}
          type="button"
          tabIndex={-1}
          className="shrink-0 cursor-text text-sm text-muted-foreground"
          onClick={(event) => placeCursorBeside(event, index)}
        >
          {token.symbol}
        </button>
      );
    }
    return (
      <Badge
        key={id}
        variant="secondary"
        className="shrink-0 cursor-text gap-1"
        onClick={(event) => placeCursorBeside(event, index)}
      >
        {token.tag}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            removeItem(index);
          }}
          aria-label={`Remove ${token.tag}`}
        >
          <X className="h-3 w-3" />
        </button>
      </Badge>
    );
  }

  const keepOpenInsideField = (event: Event) => {
    if (fieldRef.current?.contains(event.target as Node)) event.preventDefault();
  };

  return (
    <fieldset className="min-w-0" onMouseDown={keepInputFocused}>
      <Command
        shouldFilter={false}
        value={highlighted}
        onValueChange={setHighlighted}
        className="h-auto overflow-visible bg-transparent"
      >
        <Popover open={open && (suggestions.length > 0 || showNoMatches)} onOpenChange={setOpen}>
          <PopoverAnchor asChild>
            <div
              ref={fieldRef}
              className="flex h-10 items-center gap-2 rounded-md border border-input bg-background px-3 ring-offset-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2"
            >
              <Tag className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div
                ref={scrollRef}
                style={scrollFadeStyle}
                className="flex h-full min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overflow-y-hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {items.slice(0, cursor).map(renderItem)}
                <CommandPrimitive.Input
                  ref={inputRef}
                  value={draft}
                  onValueChange={handleDraftChange}
                  onClick={() => setOpen(true)}
                  onFocus={() => {
                    setFocused(true);
                    setOpen(true);
                  }}
                  onBlur={handleBlur}
                  onKeyDown={handleKeyDown}
                  placeholder={items.length === 0 ? "Filter by tags, e.g. ally and not dead" : undefined}
                  aria-label={ariaLabel}
                  aria-describedby={parenthesesProblem ? problemId : undefined}
                  style={cursor < items.length ? { width: `${draft.length + 1}ch` } : undefined}
                  className={cn(
                    "h-full shrink-0 border-0 bg-transparent p-0 text-base shadow-none outline-none placeholder:text-muted-foreground md:text-sm",
                    cursor === items.length && "min-w-24 flex-1"
                  )}
                />
                {items.slice(cursor).map((item, offset) => renderItem(item, cursor + offset))}
              </div>
              {!isEmpty && (
                <button
                  type="button"
                  onClick={() => {
                    updateItems([], 0);
                    setDraft("");
                    inputRef.current?.focus();
                  }}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label="Clear tag filter"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </PopoverAnchor>
          <PopoverContent
            className="w-[var(--radix-popover-trigger-width)] p-1"
            align="start"
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            onPointerDownOutside={keepOpenInsideField}
            onFocusOutside={keepOpenInsideField}
          >
            <CommandList>
              {showNoMatches && <p className="px-2 py-1.5 text-sm text-muted-foreground">No matching tags.</p>}
              {suggestions.map((tag) => (
                <CommandItem key={tag} value={tag} onSelect={() => insertTokens([{ kind: "tag", tag }])}>
                  {tag}
                </CommandItem>
              ))}
            </CommandList>
          </PopoverContent>
        </Popover>
      </Command>
      {parenthesesProblem && (
        <p id={problemId} className="mt-1 text-sm text-destructive">
          {parenthesesProblem}
        </p>
      )}
    </fieldset>
  );
}
