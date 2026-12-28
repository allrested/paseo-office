import { expect, test } from "vitest";
import { loggedCode, networkReason, plainError } from "./plain-problem.js";
import { translatePattern as id } from "./ui-patterns-id.js";
import { translatePattern as th } from "./ui-patterns-th.js";
import { translatePattern as vi } from "./ui-patterns-vi.js";

const CODES = [
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "CERT_HAS_EXPIRED",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "ERR_INVALID_URL",
];
const SERVICES = ["Jira", "Sentry", "Telegram", "The webhook", "The weather service"];

test.each(CODES)("%s is said in words, with no code in them", (code) => {
  const reason = networkReason(code)!;
  expect(reason).toMatch(/^[a-z]/);
  expect(reason).not.toContain(code);
});

test("a code the office does not know has no sentence", () => {
  expect(networkReason("EWHATEVER")).toBeNull();
  expect(networkReason(undefined)).toBeNull();
});

test("a system error from anywhere becomes the sentence, without the address it named", () => {
  expect(plainError("getaddrinfo ENOTFOUND secret.internal")).toBe(
    "The address could not be found, check the host name.",
  );
  expect(plainError("connect ECONNREFUSED 10.0.0.7:22")).toBe("The connection was refused.");
  expect(plainError("The session is gone")).toBe("The session is gone");
});

test("every sentence is in every language", () => {
  const lines = [
    ...CODES.map((code) => plainError(code)),
    ...SERVICES.map((service) => `${service} could not be reached`),
    ...SERVICES.flatMap((service) =>
      CODES.map((code) => `${service} could not be reached: ${networkReason(code)}`),
    ),
    "Jira did not accept the sign-in: check the email and API token",
    "Sentry did not accept the sign-in: check the token",
    "Jira did not accept the sign-in: check the email and ATLASSIAN_API_TOKEN",
    "Sentry did not accept the sign-in: check SENTRY_AUTH_TOKEN",
    "The webhook could not be reached: the request failed",
    "The webhook could not be reached: it did not answer in 10 seconds",
    "Jira did not answer in 30 s",
  ];
  for (const translate of [id, vi, th]) {
    for (const line of lines) {
      expect(translate(line), line).not.toBe(line);
      expect(translate(`Unable to test connection: ${line}`), line).not.toContain(line);
    }
  }
});

test("only a code's own shape reaches the log", () => {
  expect(loggedCode("ECONNREFUSED")).toBe("ECONNREFUSED");
  expect(loggedCode("UND_ERR_SOCKET")).toBe("UND_ERR_SOCKET");
  expect(loggedCode("X123456:AAH-secret_value")).toBeUndefined();
  expect(loggedCode("https://user:pass@host.test")).toBeUndefined();
  expect(loggedCode(42)).toBeUndefined();
});
