import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { getMeOptions, listMembersOptions } from "@/api/generated/@tanstack/react-query.gen";
import { audienceMemberName } from "@/components/audience/audience-label";
import { badgeVariants } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface RestrictedBadgeProps {
  campaignSlug: string;
  audienceUserIds: string[];
  className?: string;
}

function RestrictedAudienceContent({ campaignSlug, audienceUserIds }: Omit<RestrictedBadgeProps, "className">) {
  const {
    data: members,
    isPending: membersPending,
    isError: membersError,
  } = useQuery(listMembersOptions({ path: { slug: campaignSlug } }));
  const { data: currentUser, isPending: currentUserPending, isError: currentUserError } = useQuery(getMeOptions());

  if (audienceUserIds.length === 0) return <p className="text-sm">GM only</p>;

  if (membersPending || currentUserPending) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Loading...
      </p>
    );
  }

  if (membersError || currentUserError) {
    return <p className="text-sm text-muted-foreground">Unable to load the audience.</p>;
  }

  const audienceMembers = members.filter((member) => member.role !== "gm" && audienceUserIds.includes(member.user_id));

  return (
    <div className="space-y-2 text-sm">
      <p className="font-medium">Visible to:</p>
      <ul className="space-y-1">
        <li>GM</li>
        {audienceMembers.map((member) => (
          <li key={member.user_id}>{audienceMemberName(member, currentUser.id)}</li>
        ))}
      </ul>
    </div>
  );
}

export function RestrictedBadge({ campaignSlug, audienceUserIds, className }: RestrictedBadgeProps) {
  const [open, setOpen] = useState(false);
  const closeTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = () => {
    if (closeTimeout.current) {
      clearTimeout(closeTimeout.current);
      closeTimeout.current = null;
    }
  };
  const openOnHover = () => {
    cancelClose();
    setOpen(true);
  };
  const closeAfterHover = () => {
    cancelClose();
    closeTimeout.current = setTimeout(() => setOpen(false), 150);
  };

  useEffect(
    () => () => {
      if (closeTimeout.current) clearTimeout(closeTimeout.current);
    },
    []
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(badgeVariants({ variant: "outline" }), "cursor-pointer", className)}
          onMouseEnter={openOnHover}
          onMouseLeave={closeAfterHover}
        >
          Restricted
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-56"
        aria-label="Entity audience"
        onMouseEnter={openOnHover}
        onMouseLeave={closeAfterHover}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <RestrictedAudienceContent campaignSlug={campaignSlug} audienceUserIds={audienceUserIds} />
      </PopoverContent>
    </Popover>
  );
}
