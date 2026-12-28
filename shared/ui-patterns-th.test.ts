import { expect, test } from "vitest";
import { translatePattern } from "./ui-patterns-th.js";

test("lines built from data keep their data and take Thai words", () => {
  const lines: [string, string][] = [
    [
      "Prompt cache still warm for about 42 min (estimated)",
      "Prompt cache ยังอุ่นอีกประมาณ 42 นาที (ประมาณ)",
    ],
    [
      "Prompt cache gone cold: the next message re-reads about 120k tokens (estimated)",
      "Prompt cache เย็นแล้ว: ข้อความถัดไปจะอ่านใหม่ประมาณ 120k token (ประมาณ)",
    ],
    ["Prompt cache cold in about 4 min (estimated)", "Prompt cache จะเย็นในอีกประมาณ 4 นาที (ประมาณ)"],
    ["2 more lines in the session", "อีก 2 บรรทัดใน session"],
    ["1 more line in the session", "อีก 1 บรรทัดใน session"],
    ["Starts in Shop / checkout.", "เริ่มใน Shop / checkout"],
    ["12 min ago", "12 นาทีที่แล้ว"],
    ['Line 2: "0123" is not a Telegram user id', 'บรรทัด 2: "0123" ไม่ใช่ไอดีผู้ใช้ Telegram'],
    [
      "Connected as @office_bot. A message was sent to the chat.",
      "เชื่อมต่อในชื่อ @office_bot แล้ว ส่งข้อความไปยังแชตแล้ว",
    ],
    ["Messages from others ignored: 3", "ข้อความจากผู้อื่นที่ถูกเมิน: 3"],
    ["3 h ago", "3 ชั่วโมงที่แล้ว"],
    ["Said 12m ago", "พูดเมื่อ 12 นาทีที่แล้ว"],
    ["16m ago", "16 นาทีที่แล้ว"],
    ["2h ago", "2 ชั่วโมงที่แล้ว"],
    ["3d ago", "3 วันที่แล้ว"],
    ["Running Bash", "กำลังรัน Bash"],
    ["Ran mcp__paseo__office_post", "รัน mcp__paseo__office_post แล้ว"],
    ["Implement with Accept Edits", "ลงมือทำด้วย Accept Edits"],
    ["Waiting <1m", "รอ <1 นาที"],
    ["Waiting 4m", "รอ 4 นาที"],
    ["Waiting 2h", "รอ 2 ชั่วโมง"],
    ["Waiting 3d", "รอ 3 วัน"],
    ["2 h 5 min", "2 ชม. 5 นาที"],
    ["Idle for 45 min", "ว่างมา 45 นาที"],
    ["Waiting on 2 sub-agents", "รอ subagent 2 ตัว"],
    ["Sub-agent of Builder", "subagent ของ Builder"],
    ["Context 28%", "Context 28%"],
    ["3/7 tasks", "3/7 งาน"],
    ["To do, 3", "สิ่งที่ต้องทำ 3"],
    ["In progress, 1", "กำลังทำ 1"],
    ["Done, 0", "เสร็จแล้ว 0"],
    ["Notes, 2", "บันทึก 2"],
    ["Needs you, 1", "ต้องการคุณ 1"],
    ["Waiting, 4", "กำลังรอ 4"],
    ["Backlog, 3", "งานค้าง 3"],
    ["Show all 12", "แสดงทั้งหมด 12"],
    ["3 of 12", "3 จาก 12"],
    ["1 needs you", "ต้องการคุณ 1"],
    ["1 needs you · 2 stalled", "ต้องการคุณ 1 · 2 ค้าง"],
    ["Builder is idle", "Builder ว่างอยู่"],
    ["Builder is at home", "Builder อยู่บ้าน"],
    ["1 merged", "1 รวมแล้ว"],
    ["1 needs you · 1 stalled · 2 merged", "ต้องการคุณ 1 · 1 ค้าง · 2 รวมแล้ว"],
    ["1 stalled · 1 merged", "1 ค้าง · 1 รวมแล้ว"],
    ["Builder's pull request is merged", "pull request ของ Builder ถูกรวมแล้ว"],
    [
      "Builder's pull request is merged: #42 Fix the ledger total",
      "pull request ของ Builder ถูกรวมแล้ว: #42 Fix the ledger total",
    ],
    ["Stack: 2 of 3", "สแต็ก: 2 จาก 3"],
    ["4 more lines", "อีก 4 บรรทัด"],
    ["1 more line", "อีก 1 บรรทัด"],
    ["3 need you", "ต้องการคุณ 3"],
    ["Needs you: Which region?", "ต้องการคุณ: Which region?"],
    ["Builder needs: Which region?", "Builder ต้องการ: Which region?"],
    ["Jira SHOP-12: Checkout fails · 2 more open", "Jira SHOP-12: Checkout fails · เปิดอยู่อีก 2"],
    ["Checkout is stuck in a loop", "Checkout ติดลูป"],
    ["Task · claimed by Builder", "งาน · Builder รับแล้ว"],
    ["Team QA-GO", "ทีม QA-GO"],
    ["for team QA-GO", "สำหรับทีม QA-GO"],
    [
      "Hand p12 over to an agent of another provider? Builder loses it, and a note says where it was left.",
      "ส่งต่อ p12 ให้เอเจนต์ของผู้ให้บริการรายอื่น? Builder จะเสียงานนี้ไป และโน้ตจะบอกว่าทิ้งไว้ตรงไหน",
    ],
    ["not for Codex", "ไม่ใช่สำหรับ Codex"],
    ["1 teammate", "1 เพื่อนร่วมทีม"],
    ["2 teammates", "2 เพื่อนร่วมทีม"],
    ["3 h 20 min at work", "ทำงานมา 3 ชม. 20 นาที"],
    ["1.5 GB free", "ว่าง 1.5 GB"],
    ["Put back 1 file", "คืนค่า 1 ไฟล์"],
    ["3 changed since the turn", "3 ไฟล์ถูกแก้ไขหลังรอบนั้น"],
    ["1 ignored by git", "1 ไฟล์ที่ git ละเว้น"],
    ["1 left: a folder with other files is in the way", "1 ไฟล์ที่ค้างไว้: มีโฟลเดอร์ที่มีไฟล์อื่นขวางอยู่"],
    ["8 more", "อีก 8"],
    ["13:40 · 5 files", "13:40 · 5 ไฟล์"],
    ["Last read 12:40: 3 imported", "อ่านล่าสุด 12:40: นำเข้า 3"],
    ["Last read 12:40: nothing new", "อ่านล่าสุด 12:40: ไม่มีอะไรใหม่"],
    ["Open PROJ-12 in Jira", "เปิด PROJ-12 ใน Jira"],
    ["Open acme/x#4 on GitHub", "เปิด acme/x#4 บน GitHub"],
  ];
  for (const [english, thai] of lines) expect(translatePattern(english)).toBe(thai);
});

test("a failure reads in Thai up to the host's own reason", () => {
  const dismiss = translatePattern("Dismiss");
  expect(translatePattern("Unable to dismiss: The host is offline")).toBe(
    `ไม่สามารถ${dismiss}: The host is offline`,
  );
  expect(translatePattern("Unable to load the office")).toBe("โหลดออฟฟิศไม่ได้");
});

test("a failure's reason is in Thai too when it is one of the office's own lines", () => {
  expect(translatePattern("Unable to bring them back: The host refused the settings")).toBe(
    "ไม่สามารถนำกลับมา: host ปฏิเสธการตั้งค่านี้",
  );
});

test("the offer to bring kept settings back keeps the copy's day and its counts", () => {
  const lines: [string, string][] = [
    [
      "The office kept the settings of 27 Nov 2026, 08:14. 12 of them are back at their defaults here.",
      "ออฟฟิศเก็บการตั้งค่าของ 27 Nov 2026, 08:14 ไว้ มี 12 รายการที่กลับเป็นค่าเริ่มต้นที่นี่",
    ],
    [
      "The office kept the settings of 27 Nov 2026, 08:14. 1 of them is back at its default here.",
      "ออฟฟิศเก็บการตั้งค่าของ 27 Nov 2026, 08:14 ไว้ มี 1 รายการที่กลับเป็นค่าเริ่มต้นที่นี่",
    ],
    [
      "The office kept the settings of 27 Nov 2026, 08:14.",
      "ออฟฟิศเก็บการตั้งค่าของ 27 Nov 2026, 08:14 ไว้",
    ],
    [
      "The settings are back, except 2 this version no longer accepts: telegramUsers, notifyUrl.",
      "การตั้งค่ากลับมาแล้ว ยกเว้น 2 รายการที่เวอร์ชันนี้ไม่รับแล้ว: telegramUsers, notifyUrl",
    ],
  ];
  for (const [english, said] of lines) expect(translatePattern(english)).toBe(said);
});

test("a title, a message or a name that only ends like one of the office's lines is left alone", () => {
  for (const said of [
    "Check why the login failed",
    "Fix the platform team",
    "Update the release board",
    "Message queue retries",
    "Who has it",
    "Notes for the payments team",
    "Deploy LoyaPro services to agent s",
  ]) {
    expect(translatePattern(said)).toBe(said);
  }
});

test("the cards' longer lines are in Thai too, with their names and numbers kept", () => {
  const lines: [string, string][] = [
    ["claude does not report its context", "claude ไม่รายงาน context"],
    ["2 agents left something running", "2 agent ทิ้งงานที่ยังรันอยู่"],
    [
      "12 skills on this host, 4 in the teams' workspaces.",
      "12 skill บน host นี้ 4 อยู่ในพื้นที่ทำงานของทีม",
    ],
    ["Jira connection saved on this host", "บันทึกการเชื่อมต่อ Jira บน host นี้แล้ว"],
    ["No Sentry connection on this host", "ยังไม่มีการเชื่อมต่อ Sentry บน host นี้"],
    ["3 open, 1 to review", "เปิดอยู่ 3 รอตรวจ 1"],
    ["Changes requested on #12", "มีการขอให้แก้ไขใน #12"],
    ["Checks fail on #12", "การตรวจสอบล้มเหลวใน #12"],
    ["Context 91% full, 182k of 200k tokens", "Context เต็ม 91%, 182k จาก 200k token"],
    ["Out of Claude", "Claude หมดแล้ว"],
    ["Account Switcher: 1 of 2 out", "Account Switcher: หมดแล้ว 1 จาก 2"],
    ["Out of GitHub Copilot", "GitHub Copilot หมดแล้ว"],
    ["Claude 85% · Codex week: out by Thu 14:00", "Claude 85% · Codex week: จะหมดภายใน Thu 14:00"],
    ["Claude 5 hours: out by Thu 14:00", "Claude 5 hours: จะหมดภายใน Thu 14:00"],
    [
      "Host resources. Plan limit: Claude 5 hours: out by Thu 14:00",
      "ทรัพยากรของ host ลิมิตของแพลน: Claude 5 hours: จะหมดภายใน Thu 14:00",
    ],
    ["Claude 94% · out by 17:51", "Claude 94% · จะหมดภายใน 17:51"],
    [
      "Claude 85% · Weekly · Fable: out by Thu 14:00",
      "Claude 85% · Weekly · Fable: จะหมดภายใน Thu 14:00",
    ],
    ["Starting by itself", "เริ่มงานเอง"],
    ["Starting by itself: nothing here is ready to start", "เริ่มงานเอง: ที่นี่ยังไม่มีงานที่พร้อมเริ่ม"],
    [
      "Starting by itself: waiting, Claude's 5 hours is at 82% (starts under 70%)",
      "เริ่มงานเอง: รออยู่ 5 hours ของ Claude ใช้ไป 82% (เริ่มเมื่อต่ำกว่า 70%)",
    ],
    [
      "Starting by itself: waiting, 3 tasks are in progress or to do (at most 3)",
      "เริ่มงานเอง: รออยู่ มี 3 งานกำลังทำหรือรอทำ (สูงสุด 3)",
    ],
    [
      "Starting by itself: done for today, 10 started (at most 10 a day)",
      "เริ่มงานเอง: เสร็จสำหรับวันนี้ เริ่มไปแล้ว 10 งาน (สูงสุด 10 ต่อวัน)",
    ],
    ["120 times the clock", "เร็วกว่านาฬิกา 120 เท่า"],
    [
      "3 agents have no desk on this floor. The list shows everyone.",
      "agent 3 ตัวไม่มีโต๊ะบนชั้นนี้ รายการแสดงทุกคน",
    ],
    ["The writer could not start: no provider is ready", "ผู้เขียนเริ่มไม่ได้: no provider is ready"],
    ["Unable to clean up 1 of 3. The first reason: busy", "เคลียร์ไม่ได้ 1 จาก 3 เหตุผลแรก: busy"],
    ["ended with an error (exit 2)", "จบด้วยข้อผิดพลาด (exit 2)"],
    ["Add SHOP-12 to the lobby board", "เพิ่ม SHOP-12 ไปยังบอร์ดล็อบบี้"],
    ["Duty 2 time", "เวลาของเวร 2"],
  ];
  for (const [english, thai] of lines) expect(translatePattern(english)).toBe(thai);
});

test("a done task's time and cost line takes the language, its dollar amount as it is", () => {
  const lines: [string, string][] = [
    ["took 23 min · $0.42", "ใช้เวลา 23 นาที · $0.42"],
    ["took 1 h 5 min", "ใช้เวลา 1 ชม. 5 นาที"],
    ["took 2 d", "ใช้เวลา 2 วัน"],
    ["took 1 d 3 h · $12.50", "ใช้เวลา 1 วัน 3 ชม. · $12.50"],
    ["took under a minute · under $0.01", "ใช้เวลา ไม่ถึงหนึ่งนาที · ต่ำกว่า $0.01"],
  ];
  for (const [english, there] of lines) expect(translatePattern(english)).toBe(there);
  // Only the exact line: a post that starts with the word is left alone.
  expect(translatePattern("took the bus to work")).toBe("took the bus to work");
});

test("a meta line joined with · is translated part by part, whatever follows the claim", () => {
  const lines: [string, string][] = [
    [
      "claimed by Planner · for team QA-GO · not for Codex · on Planner's board",
      "Planner รับแล้ว · สำหรับทีม QA-GO · ไม่ใช่สำหรับ Codex · บนบอร์ดของ Planner",
    ],
    [
      "claimed by Planner · for Planner · for team QA-GO · not for Codex",
      "Planner รับแล้ว · สำหรับ Planner · สำหรับทีม QA-GO · ไม่ใช่สำหรับ Codex",
    ],
    [
      "Task · claimed by Planner · You → Planner · for team QA-GO · not for Codex · from lobby task p12",
      "งาน · Planner รับแล้ว · You → Planner · สำหรับทีม QA-GO · ไม่ใช่สำหรับ Codex · จากงานของล็อบบี้ p12",
    ],
    ["claimed by Planner · not for Codex", "Planner รับแล้ว · ไม่ใช่สำหรับ Codex"],
  ];
  for (const [english, there] of lines) expect(translatePattern(english)).toBe(there);
});

test("a line with · that is not a meta line is left to the other rules", () => {
  for (const said of [
    "Fix the build · for the demo",
    "for me · not now",
    "Task · fix the build · now",
  ]) {
    expect(translatePattern(said)).toBe(said);
  }
});

test("a branch's refusal keeps its numbers, alone and after the failed button", () => {
  expect(
    translatePattern("12 branches have started in the last hour. Try again in 7 minutes."),
  ).toBe("12 แขนงเริ่มไปแล้วในช่วงหนึ่งชั่วโมงที่ผ่านมา ลองใหม่ใน 7 นาที");
  expect(
    translatePattern("12 branches have started in the last hour. Try again in 1 minute."),
  ).toBe("12 แขนงเริ่มไปแล้วในช่วงหนึ่งชั่วโมงที่ผ่านมา ลองใหม่ใน 1 นาที");
  expect(
    translatePattern("5 branches are already at work. Wait for one to finish its first turn."),
  ).toBe("มี 5 แขนงกำลังทำงานอยู่ รอให้แขนงหนึ่งจบรอบแรกก่อน");
  expect(
    translatePattern(
      "Unable to start branch: 3 branches are already at work. Wait for one to finish its first turn.",
    ),
  ).toContain("มี 3 แขนงกำลังทำงานอยู่ รอให้แขนงหนึ่งจบรอบแรกก่อน");
});

test("a reason that is itself a failure is not translated again, however deep it nests", () => {
  const tail = `${"Unable to a: ".repeat(999)}x`;
  const out = translatePattern(`Unable to a: ${tail}`);
  expect(out.endsWith(`: ${tail}`)).toBe(true);
  expect(out.length).toBeLessThan(`Unable to a: ${tail}`.length + 40);
  const long = "y".repeat(301);
  expect(translatePattern(`Unable to start branch: ${long}`).endsWith(`: ${long}`)).toBe(true);
});

test("the Host card's verdict keeps its figures and takes Thai words", () => {
  expect(translatePattern("Memory is 93% full")).toBe("หน่วยความจำเต็ม 93%");
  expect(translatePattern("Swap in use: 3.0 GB")).toBe("swap ที่ใช้อยู่: 3.0 GB");
  expect(translatePattern("Disk almost full: 4.0 GB free")).toBe("ดิสก์เกือบเต็ม: เหลือว่าง 4.0 GB");
  expect(translatePattern("CPU is at 96%")).toBe("CPU อยู่ที่ 96%");
  expect(translatePattern("3 idle sessions hold 4.1 GB: clean up")).toBe(
    "session ที่ว่างอยู่ 3 รายการใช้ 4.1 GB: ล้างข้อมูล",
  );
  expect(translatePattern("1 idle session holds 2.0 GB: clean up")).toBe(
    "session ที่ว่างอยู่ 1 รายการใช้ 2.0 GB: ล้างข้อมูล",
  );
});

// A session's title or a chat line is drawn through the same text: what starts like a button's
// label is the user's own words, and stays as written.
test("a title that starts like a button's label is not rewritten", () => {
  for (const text of [
    "Delete: stale branches",
    "Open: the release notes",
    "Say now: ship it",
    "Edit: the readme",
    "Give to an agent: the cleanup",
    "Remove worktree: old",
    "Delete task: x",
    "Delete note: x",
    "Start task: x",
    "Follow-up: x",
    "Workspace cleanup",
    "Change the model for billing",
    "Rename team channels",
  ]) {
    expect(translatePattern(text)).toBe(text);
  }
});

test("the helper's off line with a flag keeps the flag, and takes nothing else", () => {
  const line = 'Help me write this is off: the Claude provider sets the flag "--permission-mode".';
  expect(translatePattern(line)).toBe(
    'ปิดฟีเจอร์ช่วยฉันเขียนสิ่งนี้อยู่: ผู้ให้บริการ Claude ตั้งแฟล็ก "--permission-mode"',
  );
  const other = 'Help me write this is off: the Claude provider sets the flag "--x y".';
  expect(translatePattern(other)).toBe(other);
});
