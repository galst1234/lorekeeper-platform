import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import type { MapPinResponse } from "@/api/generated";
import { listLocationsOptions } from "@/api/generated/@tanstack/react-query.gen";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getErrorMessage } from "@/lib/utils";
import { PinIconPicker } from "./pin-icon-picker";
import { usePinMutations } from "./use-pin-mutations";

const pinSchema = z.object({
  label: z.string().trim(),
  locationSlug: z.string(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/)
    .nullable(),
  icon: z.string().nullable(),
});

export function PinEditor({
  pin,
  campaignSlug,
  mapSlug,
  onDelete,
  onSave,
}: {
  pin: MapPinResponse;
  campaignSlug: string;
  mapSlug: string;
  onDelete: () => void;
  onSave: () => void;
}) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const locations = useQuery(listLocationsOptions({ path: { slug: campaignSlug } }));
  const { path, updatePin, deletePin } = usePinMutations(campaignSlug, mapSlug);
  const form = useForm<z.infer<typeof pinSchema>>({
    resolver: zodResolver(pinSchema),
    defaultValues: {
      label: pin.label ?? "",
      locationSlug: pin.location?.slug ?? "__none__",
      color: pin.color,
      icon: pin.icon,
    },
  });
  const isRestricted = (locationSlug: string | undefined) =>
    Boolean(locations.data?.find((location) => location.slug === locationSlug)?.restricted);
  const losesRestriction = isRestricted(pin.location?.slug) && !isRestricted(form.watch("locationSlug"));
  const pending = updatePin.isPending || deletePin.isPending;
  const error = updatePin.error ?? locations.error;

  return (
    <Form {...form}>
      <form
        className="mt-3 space-y-3"
        onSubmit={form.handleSubmit((values) => {
          const location = locations.data?.find((candidate) => candidate.slug === values.locationSlug);
          updatePin.mutate(
            {
              path: { ...path, pin_id: pin.id },
              body: {
                label: values.label || null,
                color: values.color,
                icon: values.icon,
                ...(values.locationSlug !== pin.location?.slug && { location_id: location?.id ?? null }),
              },
            },
            { onSuccess: onSave }
          );
        })}
      >
        <FormField
          control={form.control}
          name="label"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Label</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="locationSlug"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Location</FormLabel>
              <Select value={field.value} onValueChange={field.onChange} disabled={!locations.data}>
                <FormControl>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose a location" />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value="__none__">No linked location</SelectItem>
                  {pin.location && !locations.data?.some((location) => location.slug === pin.location?.slug) && (
                    <SelectItem value={pin.location.slug}>{pin.location.name}</SelectItem>
                  )}
                  {locations.data?.map((location) => (
                    <SelectItem key={location.id} value={location.slug}>
                      {location.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {losesRestriction && (
                <p role="status" className="text-sm text-muted-foreground">
                  The current location is restricted. After saving, everyone who can see the map will see this pin.
                </p>
              )}
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="color"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Color</FormLabel>
              <div className="flex items-center gap-2">
                <FormControl>
                  <Input
                    {...field}
                    type="color"
                    value={field.value ?? "#000000"}
                    onChange={(event) => field.onChange(event.target.value.toLowerCase())}
                    className="h-9 w-12 p-1"
                  />
                </FormControl>
                <span className="text-sm text-muted-foreground">{field.value ?? "Default"}</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={field.value === null}
                onClick={() => field.onChange(null)}
              >
                Reset to default
              </Button>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="icon"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Icon</FormLabel>
              <FormControl>
                <PinIconPicker {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        {Boolean(error) && (
          <p role="alert" className="text-sm text-destructive">
            {getErrorMessage(error, "Could not update pin. Please try again.")}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={pending || !locations.data}>
            {updatePin.isPending ? "Saving…" : "Save"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={pending}
            onClick={() => {
              deletePin.reset();
              setDeleteOpen(true);
            }}
          >
            Delete
          </Button>
        </div>
      </form>
      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!deletePin.isPending) setDeleteOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete "{pin.label || pin.location?.name || "Unlabeled pin"}"?</DialogTitle>
            <DialogDescription>This cannot be undone.</DialogDescription>
          </DialogHeader>
          {deletePin.isError && (
            <p role="alert" className="text-sm text-destructive">
              {getErrorMessage(deletePin.error, "Could not delete pin. Please try again.")}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={deletePin.isPending} onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletePin.isPending}
              onClick={() =>
                deletePin.mutate(
                  { path: { ...path, pin_id: pin.id } },
                  {
                    onSuccess: () => {
                      setDeleteOpen(false);
                      onDelete();
                    },
                  }
                )
              }
            >
              {deletePin.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Form>
  );
}
