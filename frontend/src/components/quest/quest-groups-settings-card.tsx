import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useState } from "react";
import { useFieldArray, useForm, useFormContext } from "react-hook-form";
import { z } from "zod";
import { type QuestGroupsResponse, replaceQuestGroups } from "@/api/generated";
import {
  getQuestQueryKey,
  listQuestGroupsOptions,
  listQuestGroupsQueryKey,
  listQuestsOptions,
  listQuestsQueryKey,
} from "@/api/generated/@tanstack/react-query.gen";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/utils";

const subgroupSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Name is required"),
});
const groupsSchema = z.object({
  groups: z.array(subgroupSchema.extend({ subgroups: z.array(subgroupSchema) })),
});
type GroupsFormValues = z.infer<typeof groupsSchema>;

function GroupOrderButtons({
  label,
  index,
  count,
  move,
  remove,
}: {
  label: string;
  index: number;
  count: number;
  move: (from: number, to: number) => void;
  remove: (index: number) => void;
}) {
  return (
    <div className="flex items-center gap-1 pt-6">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Move ${label} up`}
        disabled={index === 0}
        onClick={() => move(index, index - 1)}
      >
        <ArrowUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Move ${label} down`}
        disabled={index === count - 1}
        onClick={() => move(index, index + 1)}
      >
        <ArrowDown />
      </Button>
      <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label}`} onClick={() => remove(index)}>
        <Trash2 className="text-destructive" />
      </Button>
    </div>
  );
}

function SubgroupFields({ groupIndex }: { groupIndex: number }) {
  const form = useFormContext<GroupsFormValues>();
  const subgroups = useFieldArray({ control: form.control, name: `groups.${groupIndex}.subgroups` });
  return (
    <div className="ml-4 space-y-3 border-l border-border pl-4">
      {subgroups.fields.map((subgroup, subgroupIndex) => (
        <div key={subgroup.id} className="flex items-start gap-2">
          <FormField
            control={form.control}
            name={`groups.${groupIndex}.subgroups.${subgroupIndex}.name`}
            render={({ field }) => (
              <FormItem className="min-w-0 flex-1">
                <FormLabel className="sr-only">Subgroup {subgroupIndex + 1}</FormLabel>
                <FormControl>
                  <Input placeholder="Subgroup name" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <GroupOrderButtons
            label={`subgroup ${subgroupIndex + 1} in group ${groupIndex + 1}`}
            index={subgroupIndex}
            count={subgroups.fields.length}
            move={subgroups.move}
            remove={subgroups.remove}
          />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => subgroups.append({ name: "" })}>
        Add subgroup
      </Button>
    </div>
  );
}

function QuestGroupsForm({
  campaignSlug,
  initialGroups,
  onSaved,
}: {
  campaignSlug: string;
  initialGroups: QuestGroupsResponse;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const form = useForm<GroupsFormValues>({ resolver: zodResolver(groupsSchema), defaultValues: initialGroups });
  const groups = useFieldArray({ control: form.control, name: "groups" });
  const saveMutation = useMutation({
    mutationFn: async (values: GroupsFormValues) =>
      (await replaceQuestGroups({ path: { slug: campaignSlug }, body: values, throwOnError: true })).data,
    onSuccess: async () => {
      const quests = queryClient.getQueryData(listQuestsOptions({ path: { slug: campaignSlug } }).queryKey) ?? [];
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: listQuestGroupsQueryKey({ path: { slug: campaignSlug } }) }),
        queryClient.invalidateQueries({ queryKey: listQuestsQueryKey({ path: { slug: campaignSlug } }) }),
        ...quests.map((quest) =>
          queryClient.invalidateQueries({
            queryKey: getQuestQueryKey({ path: { slug: campaignSlug, quest_slug: quest.slug } }),
          })
        ),
      ]);
      onSaved();
    },
  });
  function submit(values: GroupsFormValues) {
    const retainedIds = new Set(
      values.groups.flatMap((group) => [group.id, ...group.subgroups.map((subgroup) => subgroup.id)])
    );
    const removesGroups = initialGroups.groups.some(
      (group) => !retainedIds.has(group.id) || group.subgroups.some((subgroup) => !retainedIds.has(subgroup.id))
    );
    if (removesGroups) setConfirmOpen(true);
    else saveMutation.mutate(values);
  }
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
        <fieldset disabled={saveMutation.isPending || confirmOpen} className="space-y-4">
          {groups.fields.map((group, groupIndex) => (
            <div key={group.id} className="space-y-3 rounded-md border border-border p-3">
              <div className="flex items-start gap-2">
                <FormField
                  control={form.control}
                  name={`groups.${groupIndex}.name`}
                  render={({ field }) => (
                    <FormItem className="min-w-0 flex-1">
                      <FormLabel className="sr-only">Main group {groupIndex + 1}</FormLabel>
                      <FormControl>
                        <Input placeholder="Group name" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <GroupOrderButtons
                  label={`main group ${groupIndex + 1}`}
                  index={groupIndex}
                  count={groups.fields.length}
                  move={groups.move}
                  remove={groups.remove}
                />
              </div>
              <SubgroupFields groupIndex={groupIndex} />
            </div>
          ))}
          <Button type="button" variant="outline" onClick={() => groups.append({ name: "", subgroups: [] })}>
            Add main group
          </Button>
        </fieldset>
        {saveMutation.isError && (
          <p className="text-sm text-destructive" role="alert">
            {getErrorMessage(saveMutation.error, "Failed to save quest groups.")}
          </p>
        )}
        <Button type="submit" disabled={saveMutation.isPending || confirmOpen}>
          {saveMutation.isPending ? "Saving…" : "Save"}
        </Button>
      </form>
      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!saveMutation.isPending) setConfirmOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove quest groups?</DialogTitle>
            <DialogDescription>
              Quests assigned to removed groups or subgroups will become ungrouped. The quests themselves will be kept.
            </DialogDescription>
          </DialogHeader>
          {saveMutation.isError && (
            <p className="text-sm text-destructive" role="alert">
              {getErrorMessage(saveMutation.error, "Failed to save quest groups.")}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saveMutation.isPending}
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={saveMutation.isPending}
              onClick={form.handleSubmit((values) => saveMutation.mutate(values))}
            >
              {saveMutation.isPending ? "Saving…" : "Save and remove groups"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Form>
  );
}

export function QuestGroupsSettingsCard({ campaignSlug }: { campaignSlug: string }) {
  const { data, isError, isFetching, refetch } = useQuery(listQuestGroupsOptions({ path: { slug: campaignSlug } }));
  const [editOpen, setEditOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quest groups</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {isError ? (
          <div className="space-y-2">
            <p className="text-sm text-destructive" role="alert">
              Failed to load quest groups.
            </p>
            <Button variant="outline" disabled={isFetching} onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        ) : data ? (
          <>
            <p className="text-sm text-muted-foreground">
              {data.groups.length ? `${data.groups.length} main groups configured.` : "No quest groups configured yet."}
            </p>
            {saved && (
              <p className="text-sm text-muted-foreground" role="status">
                Quest groups saved.
              </p>
            )}
            <Dialog open={editOpen} onOpenChange={setEditOpen}>
              <DialogTrigger asChild>
                <Button onClick={() => setSaved(false)}>Edit quest groups</Button>
              </DialogTrigger>
              <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                  <DialogTitle>Edit quest groups</DialogTitle>
                  <DialogDescription>
                    Add, rename, remove, and reorder main groups and subgroups. Changes apply when you save.
                  </DialogDescription>
                </DialogHeader>
                <QuestGroupsForm
                  campaignSlug={campaignSlug}
                  initialGroups={data}
                  onSaved={() => {
                    setEditOpen(false);
                    setSaved(true);
                  }}
                />
              </DialogContent>
            </Dialog>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Loading quest groups…</p>
        )}
      </CardContent>
    </Card>
  );
}
