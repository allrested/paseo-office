import { z } from "zod";
import { SESSION_NOTE_MAX } from "../shared/session-notes.js";

/**
 * The office's file of session notes held back from agents a write would disturb, by agent id
 * (see the notes handler in index.server.ts): the roster's way, for the same reason.
 */
export const HeldNotesFileSchema = z.object({
  version: z.literal(1),
  notes: z.record(
    z.string(),
    z.array(
      z.object({
        id: z.string(),
        text: z.string().max(SESSION_NOTE_MAX),
        said: z.number().optional(),
      }),
    ),
  ),
});
export type HeldNotesFile = z.output<typeof HeldNotesFileSchema>;
