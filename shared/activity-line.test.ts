import { expect, test } from "vitest";
import { describeActivity } from "./activity-line.js";
import { translatePattern as translateId } from "./ui-patterns-id.js";
import { translatePattern as translateTh } from "./ui-patterns-th.js";
import { translatePattern as translateVi } from "./ui-patterns-vi.js";

test("names the newest item it knows", () => {
  expect(
    describeActivity([
      { type: "user_message" },
      { type: "tool_call", name: "Bash", status: "running" },
    ]),
  ).toBe("Running Bash");
  expect(describeActivity([{ type: "tool_call", name: "Read", status: "completed" }])).toBe(
    "Ran Read",
  );
  expect(
    describeActivity([
      { type: "tool_call", name: "Read", status: "completed" },
      { type: "assistant_message" },
    ]),
  ).toBe("Writing a reply");
  expect(describeActivity([{ type: "reasoning" }])).toBe("Thinking");
  expect(describeActivity([{ type: "user_message" }, { type: "todo" }])).toBe("Reading the prompt");
  expect(describeActivity([{ type: "todo" }])).toBe(null);
  expect(describeActivity([])).toBe(null);
});

test("shows a tool name only when it looks like an identifier", () => {
  const running = (name: unknown) =>
    describeActivity([{ type: "tool_call", name, status: "running" }]);
  expect(running("Bash")).toBe("Running Bash");
  expect(running("mcp__paseo__list_agents")).toBe("Running mcp__paseo__list_agents");
  expect(running("x".repeat(60))).toBe(`Running ${"x".repeat(60)}`);
  expect(running("x".repeat(61))).toBe("Running a tool");
  expect(running("rm -rf /tmp/x")).toBe("Running a tool");
  expect(running(`/home/user/${"dir/".repeat(20)}file.ts`)).toBe("Running a tool");
  expect(running("")).toBe("Running a tool");
  expect(running("Bash\nrm -rf x")).toBe("Running a tool");
  expect(describeActivity([{ type: "tool_call", name: "Read file", status: "completed" }])).toBe(
    "Ran a tool",
  );
});

test("every line an agent's activity reads as is in the interface's languages", () => {
  const lines = [
    describeActivity([{ type: "tool_call", name: "Bash", status: "running" }]),
    describeActivity([{ type: "tool_call", name: "Bash", status: "completed" }]),
    // A name that is no identifier is not shown: "a tool".
    describeActivity([{ type: "tool_call", name: "npm run build", status: "running" }]),
    describeActivity([{ type: "tool_call", name: "npm run build", status: "completed" }]),
    describeActivity([{ type: "assistant_message" }]),
    describeActivity([{ type: "reasoning" }]),
    describeActivity([{ type: "user_message" }]),
  ];
  expect(lines).toEqual([
    "Running Bash",
    "Ran Bash",
    "Running a tool",
    "Ran a tool",
    "Writing a reply",
    "Thinking",
    "Reading the prompt",
  ]);
  const languages = { id: translateId, vi: translateVi, th: translateTh };
  for (const [language, translate] of Object.entries(languages)) {
    for (const line of lines) {
      expect(translate(line ?? ""), `${language}: ${line}`).not.toBe(line);
    }
  }
});
