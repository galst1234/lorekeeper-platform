import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createMapPinMutation,
  deleteMapPinMutation,
  getMapQueryKey,
  listMapPinsQueryKey,
  patchMapPinMutation,
} from "@/api/generated/@tanstack/react-query.gen";

export function usePinMutations(campaignSlug: string, mapSlug: string) {
  const queryClient = useQueryClient();
  const path = { slug: campaignSlug, map_slug: mapSlug };
  const invalidatePins = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getMapQueryKey({ path }) }),
      queryClient.invalidateQueries({ queryKey: listMapPinsQueryKey({ path }) }),
    ]);
  };

  const createPin = useMutation({ ...createMapPinMutation(), onSuccess: invalidatePins });
  const updatePin = useMutation({ ...patchMapPinMutation(), onSuccess: invalidatePins });
  const deletePin = useMutation({ ...deleteMapPinMutation(), onSuccess: invalidatePins });

  return { path, createPin, updatePin, deletePin };
}
