import { describe, expect, test } from "vitest";
import { removalRefusal, type Forgotten } from "../shared/forgotten.js";
import { translatePattern as id } from "../shared/ui-patterns-id.js";
import { translatePattern as th } from "../shared/ui-patterns-th.js";
import { translatePattern as vi } from "../shared/ui-patterns-vi.js";
import {
  REFUSALS,
  interruptedAfter,
  leftAloneAfter,
  nestedAt,
  unreadableFolder,
} from "./forgotten-work.js";
import {
  AGENT_MOVED,
  DAEMON_OWN,
  NOT_IDLE,
  NOT_PERMITTED,
  NOT_RESUMABLE,
  PENDING_REQUEST,
  SIGNAL_FAILED,
  UNKNOWN_AGENT,
  UNVERIFIED_CLOSE,
} from "./machine/cleanup.js";
import { BRANCH_HELPER_PROBLEM } from "./branch.js";
import { HELPER_NOTE_TEXTS, HELPER_PROBLEM_TEXTS, unsafeFlagProblem } from "./helper.js";
import {
  MAC_CHAIN_UNPROVED,
  MAC_CLEANUP_OFF,
  MAC_LISTING_FAILED,
  MAC_NO_ENVIRONMENT,
} from "./machine/macos.js";

// A refusal the server words is shown through the translators. One added without words or a rule
// shows in English to an Indonesian, Vietnamese or Thai user: these fail until it has them.
const TRANSLATORS = { Indonesian: id, Vietnamese: vi, Thai: th };

/** Texts that are the same in every language on purpose. None now. */
const SAME_IN_ALL = new Set<string>();

/** The verb "to branch", which is not the word for git's branch (the noun) in these languages. */
const BRANCH_VERB = {
  Indonesian: "Tidak dapat bercabang",
  Vietnamese: "Không thể rẽ nhánh",
  Thai: "ไม่สามารถแตกแขนง",
};

const place: Forgotten = {
  id: "x",
  name: "team",
  workspaceId: null,
  folder: null,
  branch: null,
  kind: "linked",
  locked: false,
  unread: false,
  workspaceKind: null,
  changed: 0,
  unpushed: 0,
  stashes: 0,
};

/** Every reason the Remove button can give, with one and with several of what it counts. */
function removalReasons(): string[] {
  const asked: [Partial<Forgotten>, number][] = [
    [{ unread: true }, 0],
    [{ kind: "main" }, 0],
    [{ workspaceId: "w" }, 0],
    [{ locked: true }, 0],
    ...[1, 2].flatMap((n): [Partial<Forgotten>, number][] => [
      [{ changed: n }, 0],
      [{ unpushed: n }, 0],
      [{ stashes: n }, 0],
      [{}, n],
    ]),
  ];
  return asked.map(([part, agents]) => removalRefusal({ ...place, ...part }, agents) ?? "");
}

const texts: [string, string][] = [
  ...Object.entries(REFUSALS).map(([name, text]): [string, string] => [name, text]),
  ...removalReasons().map((text): [string, string] => [text, text]),
  ["unreadable folder", unreadableFolder("/work/tree/sub")],
  ["nested repository", nestedAt("/work/tree/sub/.git")],
  ["too large, left alone", leftAloneAfter(REFUSALS.tooLarge)],
  ["nested, left alone", leftAloneAfter(nestedAt("/work/tree/sub/.git"))],
  ["unreadable, left alone", leftAloneAfter(unreadableFolder("/work/tree/sub"))],
  ["interrupted, gone", interruptedAfter(REFUSALS.unreadAfterInterrupt)],
  ["interrupted, still there", interruptedAfter(REFUSALS.stillThere)],
  ...Object.entries({
    NOT_PERMITTED,
    AGENT_MOVED,
    PENDING_REQUEST,
    SIGNAL_FAILED,
    UNVERIFIED_CLOSE,
    DAEMON_OWN,
    UNKNOWN_AGENT,
    NOT_RESUMABLE,
    NOT_IDLE,
    MAC_LISTING_FAILED,
    MAC_NO_ENVIRONMENT,
    MAC_CHAIN_UNPROVED,
    MAC_CLEANUP_OFF,
  }).map(([name, text]): [string, string] => [name, text]),
  ["a prompt helper is never branched", BRANCH_HELPER_PROBLEM],
  ...HELPER_PROBLEM_TEXTS.map((text): [string, string] => [text, text]),
  ["the refusal that names a flag", unsafeFlagProblem("managed-settings")],
  ...HELPER_NOTE_TEXTS.map((text): [string, string] => [text, text]),
];

describe("server refusals are translated", () => {
  test("the removal reasons are all real texts", () => {
    expect(removalReasons().every((text) => text !== "")).toBe(true);
  });

  for (const [language, translate] of Object.entries(TRANSLATORS)) {
    test(`${language} words every refusal`, () => {
      const same = texts.filter(([, text]) => translate(text) === text && !SAME_IN_ALL.has(text));
      expect(same.map(([name]) => name)).toEqual([]);
    });

    test(`${language} words a refusal inside a failed button's line`, () => {
      const line = `Unable to remove worktree: ${removalRefusal({ ...place, changed: 2 }, 0)}`;
      expect(translate(line)).not.toContain("files are not committed");
    });

    test(`${language} keeps the path of a refusal as it is`, () => {
      expect(translate(nestedAt("/work/tree/sub/.git"))).toContain("/work/tree/sub/.git");
    });

    test(`${language} says "Unable to branch" with its own words`, () => {
      expect(translate("Unable to branch")).toBe(BRANCH_VERB[language as keyof typeof BRANCH_VERB]);
      expect(translate("Unable to branch: busy")).toBe(
        `${BRANCH_VERB[language as keyof typeof BRANCH_VERB]}: busy`,
      );
    });
  }
});
