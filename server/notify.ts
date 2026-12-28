import { networkReason } from "../shared/plain-problem.js";
import { createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Notice } from "../shared/notify.js";
import { isTokenSafe } from "../shared/settings.js";

export const NOTIFY_TIMEOUT_MS = 10_000;

/** The webhook's signing secret as its file keeps it; an empty one is none. */
export const NotifySecretFileSchema = z.object({ version: z.literal(1), secret: z.string() });
export type NotifySecretFile = z.output<typeof NotifySecretFileSchema>;

export type NotifyResult = { ok: true } | { ok: false; problem: string };

export interface NotifierPorts {
  /** The owner's webhook address; empty for none. */
  url(): string;
  /** The owner's signing secret; empty or absent for none, and the request is then as it was. */
  secret?(): string | Promise<string>;
  /** Epoch ms: the second a signed message is made in. */
  now?(): number;
  /** An id of its own for a signed message, so a receiver can drop a repeat. */
  id?(): string;
  fetchFn?: typeof fetch;
  log(message: string): void;
}

export interface Notifier {
  /** Sends one message. Never rejects, and never names the address: it may hold a key. */
  send(notice: Notice): Promise<NotifyResult>;
}

// Only these words leave a failed request: its message may hold the address.
function reason(error: unknown): { shown: string; code: string | null } {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return { shown: "it did not answer in 10 seconds", code: null };
  }
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  const code = (cause as { code?: unknown } | undefined)?.code;
  const known = typeof code === "string" ? networkReason(code) : null;
  return known === null
    ? { shown: "the request failed", code: null }
    : { shown: known, code: code as string };
}

/**
 * What a signed message carries beside its body: the second it was made in, the lowercase hex
 * HMAC-SHA256 of `<timestamp>.<body>` under the secret, and an id of its own. A receiver that
 * holds the secret knows the office sent it, drops one older than its window, and drops a repeat.
 * It is what a Hermes webhook route checks with `signature: generic`.
 */
export function signedHeaders(
  secret: string,
  body: string,
  at: number,
  id: string,
): Record<string, string> {
  const timestamp = String(Math.floor(at / 1000));
  return {
    "x-webhook-timestamp": timestamp,
    "x-webhook-signature-v2": createHmac("sha256", secret)
      .update(`${timestamp}.${body}`)
      .digest("hex"),
    "x-request-id": id,
  };
}

/**
 * Posts what the office raises to one address as JSON, so the owner hears of it with no office
 * open. The plugin SDK has no notification of its own for a server.
 */
export function createNotifier(ports: NotifierPorts): Notifier {
  return {
    async send(notice) {
      const url = ports.url().trim();
      if (url === "") return { ok: false, problem: "No webhook address is set" };
      if (!isTokenSafe(url)) {
        return {
          ok: false,
          problem: "The webhook address is not https (plain http only on this machine)",
        };
      }
      const body = JSON.stringify(notice);
      const secret = (await ports.secret?.()) ?? "";
      const signed =
        secret === ""
          ? {}
          : signedHeaders(secret, body, (ports.now ?? Date.now)(), (ports.id ?? randomUUID)());
      let problem: string;
      let detail = "";
      try {
        const response = await (ports.fetchFn ?? fetch)(url, {
          method: "POST",
          headers: { "content-type": "application/json", ...signed },
          body,
          redirect: "error",
          signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
        });
        if (response.ok) return { ok: true };
        problem = `The webhook answered ${response.status}`;
      } catch (error) {
        const { shown, code } = reason(error);
        problem = `The webhook could not be reached: ${shown}`;
        if (code !== null) detail = ` (${code})`;
      }
      ports.log(`[office] notify (${notice.kind}): ${problem}${detail}`);
      return { ok: false, problem };
    },
  };
}
