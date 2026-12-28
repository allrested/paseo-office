import { createHmac } from "node:crypto";
import { expect, test } from "vitest";
import {
  alertNotice,
  coldNotice,
  hostNotice,
  incidentNotice,
  planNotice,
  testNotice,
  waitingNotice,
  wanted,
} from "../shared/notify.js";
import { createNotifier } from "./notify.js";

const ADDRESS = "https://hooks.test/in/SECRET";

/** `signing` is the owner's signing secret with the moment and the id of the next message. */
function setup(
  answer: () => Promise<Response> | Response,
  url = ADDRESS,
  signing?: { secret: string; now: number; id: string },
) {
  const calls: { url: string; init: RequestInit }[] = [];
  const logs: string[] = [];
  const notifier = createNotifier({
    url: () => url,
    ...(signing === undefined
      ? {}
      : { secret: () => signing.secret, now: () => signing.now, id: () => signing.id }),
    fetchFn: (async (input: string, init: RequestInit) => {
      calls.push({ url: input, init });
      return answer();
    }) as unknown as typeof fetch,
    log: (line) => logs.push(line),
  });
  return { notifier, calls, logs };
}

test("a message is posted as JSON, without following a redirect", async () => {
  const { notifier, calls, logs } = setup(() => new Response("ok"));
  const notice = testNotice(5, "Acme Studio");
  expect(await notifier.send(notice)).toEqual({ ok: true });
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe(ADDRESS);
  expect(calls[0].init).toMatchObject({
    method: "POST",
    headers: { "content-type": "application/json" },
    redirect: "error",
  });
  expect(JSON.parse(calls[0].init.body as string)).toEqual(notice);
  expect(logs).toEqual([]);
});

test("with a signing secret a message carries its second, a signature of both and an id of its own", async () => {
  // 2026-12-06T05:37:31.352Z: the header is in whole seconds, as a receiver's replay window reads it.
  const signing = {
    secret: "s3cret",
    now: 1_796_535_451_352,
    id: "0b9f6f0e-7a54-4a55-9d5c-1f0c6f6f2a11",
  };
  const { notifier, calls } = setup(() => new Response("ok"), ADDRESS, signing);
  const notice = testNotice(signing.now, "Acme Studio");
  expect(await notifier.send(notice)).toEqual({ ok: true });
  const body = calls[0].init.body as string;
  expect(JSON.parse(body)).toEqual(notice);
  // HMAC-SHA256 of "<timestamp>.<body>" in lowercase hex, as `openssl dgst -sha256 -hmac` gives it.
  expect(calls[0].init.headers).toEqual({
    "content-type": "application/json",
    "x-webhook-timestamp": "1796535451",
    "x-webhook-signature-v2": "ed4732b4d022a444b9569711e20b6b2541e578e84cc605925deb749b197b3e44",
    "x-request-id": signing.id,
  });
  // The check a Hermes webhook route makes (`signature: generic`): the timestamp, a dot, the raw body.
  const expected = createHmac("sha256", signing.secret)
    .update(Buffer.concat([Buffer.from("1796535451"), Buffer.from("."), Buffer.from(body)]))
    .digest("hex");
  expect((calls[0].init.headers as Record<string, string>)["x-webhook-signature-v2"]).toBe(
    expected,
  );
});

test("with no signing secret, or an empty one, nothing is added to the request", async () => {
  const none = setup(() => new Response("ok"));
  await none.notifier.send(testNotice(5, "Acme Studio"));
  const empty = setup(() => new Response("ok"), ADDRESS, { secret: "", now: 5, id: "an-id" });
  await empty.notifier.send(testNotice(5, "Acme Studio"));
  for (const { init } of [...none.calls, ...empty.calls]) {
    expect(init.headers).toEqual({ "content-type": "application/json" });
  }
  expect([none.calls.length, empty.calls.length]).toEqual([1, 1]);
});

test("a message signed without a clock or an id of the test's own still carries all three", async () => {
  const calls: RequestInit[] = [];
  const notifier = createNotifier({
    url: () => ADDRESS,
    secret: () => "s3cret",
    fetchFn: (async (_input: string, init: RequestInit) => {
      calls.push(init);
      return new Response("ok");
    }) as unknown as typeof fetch,
    log: () => undefined,
  });
  const before = Math.floor(Date.now() / 1000);
  await notifier.send(testNotice(5, "Acme Studio"));
  await notifier.send(testNotice(5, "Acme Studio"));
  const headers = calls.map((init) => init.headers as Record<string, string>);
  const second = Number(headers[0]["x-webhook-timestamp"]);
  expect(headers[0]["x-webhook-timestamp"]).toMatch(/^\d+$/);
  expect(second).toBeGreaterThanOrEqual(before);
  expect(second).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  expect(headers[0]["x-webhook-signature-v2"]).toMatch(/^[0-9a-f]{64}$/);
  // A receiver drops a repeat by its id: each message has its own.
  expect(headers[0]["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  expect(headers[1]["x-request-id"]).not.toBe(headers[0]["x-request-id"]);
});

test("a refusal and a failed request are said without the address", async () => {
  const refused = setup(() => new Response("no", { status: 403 }));
  expect(await refused.notifier.send(testNotice(0, "Office 3D"))).toEqual({
    ok: false,
    problem: "The webhook answered 403",
  });
  const down = setup(() => {
    throw Object.assign(new TypeError(`fetch failed: ${ADDRESS}`), {
      cause: { code: "ECONNREFUSED" },
    });
  });
  expect(await down.notifier.send(testNotice(0, "Office 3D"))).toEqual({
    ok: false,
    problem: "The webhook could not be reached: the connection was refused",
  });
  const odd = setup(() => {
    throw new Error(`something about ${ADDRESS}`);
  });
  expect(await odd.notifier.send(testNotice(0, "Office 3D"))).toEqual({
    ok: false,
    problem: "The webhook could not be reached: the request failed",
  });
  for (const line of [...refused.logs, ...down.logs, ...odd.logs]) {
    expect(line).not.toContain("SECRET");
  }
  // The code is the log's own: the interface says it in words.
  expect(down.logs).toEqual([
    "[office] notify (test): The webhook could not be reached: the connection was refused (ECONNREFUSED)",
  ]);
});

test("no address, or one that is not safe for a key, sends nothing", async () => {
  const none = setup(() => new Response("ok"), "  ");
  expect(await none.notifier.send(testNotice(0, "Office 3D"))).toMatchObject({ ok: false });
  const plain = setup(() => new Response("ok"), "http://hooks.test/in");
  expect(await plain.notifier.send(testNotice(0, "Office 3D"))).toMatchObject({ ok: false });
  const local = setup(() => new Response("ok"), "http://127.0.0.1:5678/webhook/office");
  expect(await local.notifier.send(testNotice(0, "Office 3D"))).toEqual({ ok: true });
  expect([none.calls.length, plain.calls.length, local.calls.length]).toEqual([0, 0, 1]);
});

test("an alert and an incident read as one line a chat can show, with what a receiver can sort by", () => {
  const alert = {
    id: "loop:a",
    kind: "loop" as const,
    at: 7,
    agentId: "a",
    title: "Checkout is stuck in a loop",
    detail: "Bash failed 3 times running",
  };
  expect(alertNotice(alert, "Checkout", "Acme Studio")).toEqual({
    source: "paseo-office",
    text: "Acme Studio: Checkout is stuck in a loop\nBash failed 3 times running",
    kind: "loop",
    severity: "danger",
    title: "Checkout is stuck in a loop",
    detail: "Bash failed 3 times running",
    agent: "Checkout",
    at: 7,
  });
  const warning = alertNotice({ ...alert, kind: "checks" }, null, "Office 3D");
  expect(warning).toMatchObject({ severity: "warning" });
  // Danger only, the default, leaves a warning out; a loop goes either way.
  expect(wanted(warning, "danger")).toBe(false);
  expect(wanted(warning, "warning")).toBe(true);
  expect(wanted(alertNotice(alert, "Checkout", "Office 3D"), "danger")).toBe(true);
  expect(
    incidentNotice(
      {
        id: "jira:SHOP-3",
        source: "jira",
        key: "SHOP-3",
        title: "Checkout fails",
        url: "https://example.atlassian.net/browse/SHOP-3",
        createdAt: 1,
        foundAt: 9,
      },
      "Office 3D",
    ),
  ).toEqual({
    source: "paseo-office",
    text: "Office 3D: Incident SHOP-3\nCheckout fails\nhttps://example.atlassian.net/browse/SHOP-3",
    kind: "incident",
    severity: "danger",
    title: "Incident SHOP-3",
    detail: "Checkout fails",
    url: "https://example.atlassian.net/browse/SHOP-3",
    at: 9,
  });
});

test("a plan limit is a warning at 80 and 95 and danger at 100, and a host is danger", () => {
  const level = (usedPct: number) => planNotice("Claude", "5 hours", usedPct, 9, "Acme").severity;
  expect([80, 95, 100].map(level)).toEqual(["warning", "warning", "danger"]);
  const plan = planNotice("Claude", "5 hours", 95, 9, "Acme");
  expect(plan).toMatchObject({
    source: "paseo-office",
    kind: "plan",
    title: "Claude is at 95% of its 5 hours limit",
    at: 9,
  });
  expect(plan.text).toBe("Acme: Claude is at 95% of its 5 hours limit");
  expect(planNotice("Claude", "5 hours", 100, 9, "Acme").title).toBe(
    "Claude is out of its 5 hours limit",
  );
  const host = hostNotice(93, 9, "Acme");
  expect(host).toMatchObject({
    kind: "host",
    severity: "danger",
    title: "The host is low on memory",
  });
  expect(host.detail).toBe("93% of memory is in use");
  expect(wanted(host, "danger")).toBe(true);
  expect(wanted(plan, "danger")).toBe(false);
  expect(wanted(plan, "warning")).toBe(true);
});

test("a session about to go cold is a warning that names it, the minutes left and what a late answer re-reads", () => {
  const cold = coldNotice({ agent: "Acme billing", left: 5 * 60_000, tokens: 120_400 }, 9, "Acme");
  expect(cold).toEqual({
    source: "paseo-office",
    kind: "cold",
    severity: "warning",
    title: "Acme billing goes cold in about 5 min",
    detail:
      "It waits for your answer. Answered now it goes on cheaply; once its prompt cache is cold, the next message re-reads about 120k tokens (estimated).",
    agent: "Acme billing",
    at: 9,
    text: "Acme: Acme billing goes cold in about 5 min\nIt waits for your answer. Answered now it goes on cheaply; once its prompt cache is cold, the next message re-reads about 120k tokens (estimated).",
  });
  expect(wanted(cold, "danger")).toBe(false);
  expect(wanted(cold, "warning")).toBe(true);
});

test("a session that waits for an answer is a warning that names it and what it asks", () => {
  const waiting = waitingNotice({ agent: "Checkout", asks: "Bash: npm run deploy" }, 9, "Acme");
  expect(waiting).toEqual({
    source: "paseo-office",
    kind: "waiting",
    severity: "warning",
    title: "Checkout waits for your answer",
    detail: "Bash: npm run deploy",
    agent: "Checkout",
    at: 9,
    text: "Acme: Checkout waits for your answer\nBash: npm run deploy",
  });
  expect(wanted(waiting, "danger")).toBe(false);
  expect(wanted(waiting, "warning")).toBe(true);
});

test("the minutes left are rounded up and never under one, and a session of unknown size re-reads its context", () => {
  const title = (left: number) => coldNotice({ agent: "Jo", left, tokens: 0 }, 9, "Acme").title;
  expect(title(61_000)).toBe("Jo goes cold in about 2 min");
  expect(title(60_000)).toBe("Jo goes cold in about 1 min");
  expect(title(900)).toBe("Jo goes cold in about 1 min");
  expect(coldNotice({ agent: "Jo", left: 60_000, tokens: 0 }, 9, "Acme").detail).toBe(
    "It waits for your answer. Answered now it goes on cheaply; once its prompt cache is cold, the next message re-reads its whole context (estimated).",
  );
});
