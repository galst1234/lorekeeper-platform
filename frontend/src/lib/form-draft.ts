import { z } from "zod";

export type DraftEntityType = "character" | "item" | "location" | "map" | "quest" | "chronicle";
export const draftLifetime = 30 * 24 * 60 * 60 * 1000;

const envelopeSchema = z.object({
  savedAt: z.number().finite(),
  baseUpdatedAt: z.string().nullable(),
  values: z.record(z.string(), z.unknown()),
  slugEdited: z.boolean(),
  image: z.enum(["unchanged", "selected", "removed"]),
  canAdvance: z.boolean().optional(),
});

export type FormDraft<Values> = Omit<z.infer<typeof envelopeSchema>, "values"> & { values: Values };
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export function formDraftKey(campaignSlug: string, entityType: DraftEntityType, entitySlug?: string): string {
  return `draft:${campaignSlug}:${entityType}:${entitySlug === undefined ? "new" : `edit:${entitySlug}`}`;
}

function structurallyValid<Values>(schema: z.ZodType<Values>, values: unknown): values is Values {
  const result = schema.safeParse(values);
  return (
    result.success ||
    !result.error.issues.some((issue) => issue.code === "invalid_type" || issue.code === "invalid_value")
  );
}

function parseEnvelope(serialized: string, now: number) {
  try {
    const result = envelopeSchema.safeParse(JSON.parse(serialized));
    return result.success && now - result.data.savedAt < draftLifetime ? result.data : null;
  } catch {
    return null;
  }
}

export function parseFormDraft<Values>(
  serialized: string,
  schema: z.ZodType<Values>,
  now = Date.now()
): FormDraft<Values> | null {
  const envelope = parseEnvelope(serialized, now);
  if (!envelope || !structurallyValid(schema, envelope.values)) return null;
  return { ...envelope, values: envelope.values };
}

export function readFormDraft<Values>(
  storage: DraftStorage | null,
  key: string,
  schema: z.ZodType<Values>,
  now = Date.now()
): FormDraft<Values> | null {
  try {
    const serialized = storage?.getItem(key);
    return serialized ? parseFormDraft(serialized, schema, now) : null;
  } catch {
    return null;
  }
}

export function writeFormDraft<Values>(storage: DraftStorage | null, key: string, draft: FormDraft<Values>): void {
  try {
    storage?.setItem(key, JSON.stringify(draft));
  } catch {}
}

export function removeFormDraft(storage: DraftStorage | null, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {}
}

export function pruneFormDrafts(storage: DraftStorage | null, now = Date.now()): void {
  try {
    if (!storage) return;
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (key?.startsWith("draft:") && !parseEnvelope(storage.getItem(key) ?? "", now)) removeFormDraft(storage, key);
    }
  } catch {}
}
