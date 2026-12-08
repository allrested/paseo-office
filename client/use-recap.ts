import { useCallback, useState } from "react";
import { useSettings } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { GroupPhotoSchema } from "../shared/contracts.js";
import { officeHostSettings } from "../shared/settings.js";
import type { Timeline } from "../shared/timeline.js";
import { useT } from "./ui-language.js";

/** Opens the scene's recap card for a timeline; false where it cannot draw. Set by the 3D floor. */
export type OpenRecap = (timeline: Timeline, streamer: boolean) => boolean;

/**
 * The Recap picture's host side. The 3D floor says it can draw one (`onRecapReady`) and then
 * `onRecapPicture` exists for the Timeline card; absent, nothing offers it. A picture the person
 * posts comes back as a small JPEG (`onRecapPost`) and goes to the team chat as a group photo does
 * (`post`), under the same schema and the same host checks.
 */
export function useRecap(post: (photo: string) => Promise<void>) {
  const toast = useToast();
  const t = useT();
  const [open, setOpen] = useState<OpenRecap | null>(null);
  const host = useSettings(officeHostSettings);
  // Until the host has said, the team is kept out: the safe side of Streamer mode.
  const streamer = host.status === "ready" ? host.values.streamerMode : true;
  const onRecapReady = useCallback((next: OpenRecap | null) => setOpen(() => next), []);
  const onRecapPicture = useCallback(
    (timeline: Timeline) => {
      open?.(timeline, streamer);
    },
    [open, streamer],
  );
  const onRecapPost = useCallback(
    (photo: string) => {
      if (!GroupPhotoSchema.safeParse(photo).success) {
        toast.show(t("The office could not take a photo. Try again when the 3D floor is ready."));
        return;
      }
      // The scene only says it is sending: this one toast says how it went.
      post(photo).then(
        () => toast.show(t("Posted to team chat")),
        (error: unknown) => toast.show(t(error instanceof Error ? error.message : String(error))),
      );
    },
    [post, toast, t],
  );
  return {
    onRecapReady,
    onRecapPost,
    onRecapPicture: open === null ? undefined : onRecapPicture,
    streamer,
  };
}
