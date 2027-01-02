import { type MouseEvent, useEffect, useRef, useState } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import { type FormDraft, removeFormDraft, writeFormDraft } from "@/lib/form-draft";
import { draftStorage } from "./form-draft-gate";

function comparableValues(values: FieldValues) {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(values)
        .filter(([key]) => key !== "advanceCurrentDate")
        .sort(([first], [second]) => first.localeCompare(second))
    )
  );
}

export function useFormDraft<Values extends FieldValues>({
  form,
  draftKey,
  baseline,
  baseUpdatedAt,
  slugEdited,
  image = "unchanged",
  canAdvance,
}: {
  form: UseFormReturn<Values>;
  draftKey: string;
  baseline: Values;
  baseUpdatedAt: string | null;
  slugEdited: boolean;
  image?: FormDraft<Values>["image"];
  canAdvance?: boolean;
}) {
  const latest = useRef({ slugEdited, image, canAdvance });
  latest.current = { slugEdited, image, canAdvance };
  const [persistence] = useState(() => {
    const baselineValues = comparableValues(baseline);
    let stopped = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      clearTimeout(timer);
      if (stopped || !pending) return;
      pending = false;
      const values = form.getValues();
      const metadata = latest.current;
      if (comparableValues(values) === baselineValues && metadata.image !== "removed") {
        removeFormDraft(draftStorage(), draftKey);
      } else {
        writeFormDraft(draftStorage(), draftKey, { savedAt: Date.now(), baseUpdatedAt, values, ...metadata });
      }
    };
    return {
      flush,
      schedule: () => {
        if (stopped) return;
        pending = true;
        clearTimeout(timer);
        timer = setTimeout(flush, 500);
      },
      clear: () => {
        stopped = true;
        pending = false;
        clearTimeout(timer);
        removeFormDraft(draftStorage(), draftKey);
      },
    };
  });

  useEffect(() => {
    let previousValues = JSON.stringify(form.getValues());
    const subscription = form.watch((_values, { name, type }) => {
      const currentValues = JSON.stringify(form.getValues());
      if (currentValues === previousValues) return;
      previousValues = currentValues;
      if (name === "advanceCurrentDate" && type === undefined) return;
      persistence.schedule();
    });
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") persistence.flush();
    };
    window.addEventListener("pagehide", persistence.flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      subscription.unsubscribe();
      window.removeEventListener("pagehide", persistence.flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      persistence.flush();
    };
  }, [form, persistence]);

  const previousMetadata = useRef({ slugEdited, image, canAdvance });
  useEffect(() => {
    const previous = previousMetadata.current;
    if (previous.slugEdited !== slugEdited || previous.image !== image || previous.canAdvance !== canAdvance)
      persistence.schedule();
    previousMetadata.current = { slugEdited, image, canAdvance };
  }, [slugEdited, image, canAdvance, persistence]);

  return {
    clear: persistence.clear,
    onCancel: (event: MouseEvent) => {
      if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
        persistence.clear();
    },
  };
}

export function restoredAudienceUserIds(restored: string[], members: { user_id: string }[], saved: string[]) {
  const allowed = new Set([...members.map((member) => member.user_id), ...saved]);
  return restored.filter((identifier) => allowed.has(identifier));
}
