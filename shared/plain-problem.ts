// What a failed connection comes to, in words. A system code (ENOTFOUND) says nothing to most
// owners, and the error it comes in can name an address; the code itself goes to the server log.

const REASONS: readonly (readonly [readonly string[], string])[] = [
  [["ENOTFOUND", "EAI_AGAIN"], "the address could not be found, check the host name"],
  [["ECONNREFUSED"], "the connection was refused"],
  [["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"], "it did not answer in time"],
  [["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"], "the connection was lost"],
  [["EHOSTUNREACH", "ENETUNREACH"], "there is no network route to it"],
  [
    [
      "CERT_HAS_EXPIRED",
      "DEPTH_ZERO_SELF_SIGNED_CERT",
      "SELF_SIGNED_CERT_IN_CHAIN",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "ERR_TLS_CERT_ALTNAME_INVALID",
    ],
    "its certificate is not trusted",
  ],
  [["ERR_INVALID_URL"], "the address is not valid"],
];

const CODE = new RegExp(`\\b(${REASONS.flatMap(([codes]) => codes).join("|")})\\b`);

/** The words for a system code, as they follow a colon; null for a code with none. */
export function networkReason(code: string | null | undefined): string | null {
  return REASONS.find(([codes]) => codes.includes(code ?? ""))?.[1] ?? null;
}

/**
 * A system code as the log may repeat it: capitals, digits and underscores. An error can carry
 * anything in its `code`, a token among it.
 */
export function loggedCode(code: unknown): string | undefined {
  return typeof code === "string" && /^[A-Z][A-Z0-9_]{1,59}$/.test(code) ? code : undefined;
}

/** A message that holds a system code, as a sentence without it; any other as it is. */
export function plainError(message: string): string {
  const reason = networkReason(CODE.exec(message)?.[1]);
  return reason === null ? message : `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`;
}
