import { useCallback, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { chatRpc, GroupPhotoSchema } from "../shared/contracts.js";

export type GroupPhotoCapture = () => string | null | Promise<string | null>;

interface Shot {
  requestId: string;
  data: string;
}

const newRequestId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** One in-flight action per office. Repeat an unacknowledged post with its original picture and ID. */
export function useGroupPhoto() {
  const call = useRpc(chatRpc);
  const [capture, setCapture] = useState<GroupPhotoCapture | null>(null);
  const pending = useRef<Promise<void> | null>(null);
  // Whose action is in flight: a second press of the same one shares its answer, another does not.
  const busyWith = useRef<"group" | "recap">("group");
  const busy = () => Promise.reject(new Error("Another photo is still being sent."));
  const shot = useRef<Shot | null>(null);
  const onPhotoReady = useCallback((next: GroupPhotoCapture | null) => {
    setCapture(() => next);
  }, []);
  const send = useCallback(() => {
    if (pending.current) return busyWith.current === "group" ? pending.current : busy();
    const run = async () => {
      if (!shot.current) {
        const data = GroupPhotoSchema.safeParse(await capture?.());
        if (!data.success)
          throw new Error(
            "The office could not take a photo. Try again when the 3D floor is ready.",
          );
        shot.current = { requestId: newRequestId(), data: data.data };
      }
      const result = await call({ op: "photo", ...shot.current });
      if (!result.ok) {
        shot.current = null;
        throw new Error(result.error);
      }
      shot.current = null;
    };
    busyWith.current = "group";
    pending.current = run().finally(() => {
      pending.current = null;
    });
    return pending.current;
  }, [call, capture]);
  // A picture made elsewhere (the recap) takes the same RPC and the same one-at-a-time guard. It is
  // sent once: the person presses Post again if it is refused, so there is no shot to keep.
  const postPhoto = useCallback(
    (data: string) => {
      if (pending.current) return busy();
      const run = async () => {
        const result = await call({ op: "photo", requestId: newRequestId(), data });
        if (!result.ok) throw new Error(result.error);
      };
      busyWith.current = "recap";
      pending.current = run().finally(() => {
        pending.current = null;
      });
      return pending.current;
    },
    [call],
  );
  return { onPhotoReady, onGroupPhoto: capture ? send : undefined, postPhoto };
}
