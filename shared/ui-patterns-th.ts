import { SESSION_NOTES_MAX } from "./session-notes.js";
import { translateMetaLine } from "./ui-meta-line.js";
import { UI_TH } from "./ui-words-th.js";

/**
 * The interface's lines that are put together from data, in Thai: an age, a count, a name
 * with a few words around it. Each is the English line's shape and what it becomes; the parts
 * that are data are carried over as they are. A line that fits none stays English.
 *
 * A session's title, a chat message and a post are drawn through the same text, so a rule takes a
 * line only by words no title is likely to end in: none here matches "<anything> failed" or
 * "<anything> team".
 */
type Rule = readonly [RegExp, (...parts: string[]) => string];

/** A label as it reads after "ไม่สามารถ": its Thai, with a space before a Latin word. */
const label = (text: string) => {
  const thai = translatePattern(`${text.charAt(0).toUpperCase()}${text.slice(1)}`);
  return /^[A-Za-z0-9]/.test(thai) ? ` ${thai}` : thai;
};

/** A done task's "took 23 min · $0.42": the time through the duration rules, the cost as it is. */
const spent = (time: string, cost: string | undefined) => {
  const days = /^(\d+) d$/.exec(time)?.[1];
  let span = translatePattern(time);
  if (time === "under a minute") span = "ไม่ถึงหนึ่งนาที";
  if (days !== undefined) span = `${days} วัน`;
  const price = cost === "under $0.01" ? "ต่ำกว่า $0.01" : cost;
  return `ใช้เวลา ${span}${price === undefined ? "" : ` · ${price}`}`;
};

/** The units of a List row's short time ("4m", "2h", "3d"). */
const SHORT_UNITS: Readonly<Record<string, string>> = { m: "นาที", h: "ชั่วโมง", d: "วัน" };

export const RULES: readonly Rule[] = [
  [/^Put back (\d+) files?$/, (n) => `คืนค่า ${n} ไฟล์`],
  [
    /^(\d+) (changed since the turn|already as before the turn|outside the repository|inside \.git|ignored by git|left alone as links|in a linked folder|left alone as submodules|could not be written|not reached: git stopped|not reached: an agent began working|not put back yet: undo again to finish|left: a folder with other files is in the way)$/,
    (n, why) => `${n} ไฟล์${translatePattern(why)}`,
  ],
  [/^(\d+) more$/, (n) => `อีก ${n}`],
  [/^(\d\d:\d\d) · (\d+) files?$/, (time, n) => `${time} · ${n} ไฟล์`],
  [/^(\d+) min ago$/, (n) => `${n} นาทีที่แล้ว`],
  [/^(\d+) h ago$/, (n) => `${n} ชั่วโมงที่แล้ว`],
  // A List row's short ages (list-text.ts): "16m ago", "2h ago", "3d ago".
  [/^(\d+)m ago$/, (n) => `${n} นาทีที่แล้ว`],
  [/^(\d+)h ago$/, (n) => `${n} ชั่วโมงที่แล้ว`],
  [/^(\d+)d ago$/, (n) => `${n} วันที่แล้ว`],
  // The Notes tab: when a session's note was last said, and how many of its 12 are used.
  [/^Said (\d+)m ago$/, (n) => `พูดเมื่อ ${n} นาทีที่แล้ว`],
  [/^Said (\d+)h ago$/, (n) => `พูดเมื่อ ${n} ชั่วโมงที่แล้ว`],
  [/^Said (\d+)d ago$/, (n) => `พูดเมื่อ ${n} วันที่แล้ว`],
  [new RegExp(`^(\\d+) of ${SESSION_NOTES_MAX}$`), (n) => `${n} จาก ${SESSION_NOTES_MAX}`],
  [/^(\d+) min$/, (n) => `${n} นาที`],
  [/^(\d+) h$/, (n) => `${n} ชม.`],
  [/^(\d+) h (\d+) min$/, (h, m) => `${h} ชม. ${m} นาที`],
  [/^(\d+) d (\d+) h$/, (d, h) => `${d} วัน ${h} ชม.`],
  [
    /^took (under a minute|\d+ min|\d+ h(?: \d+ min)?|\d+ d(?: \d+ h)?)(?: · (\$\d+\.\d\d|under \$0\.01))?$/,
    spent,
  ],
  [/^Idle for (.+)$/, (time) => `ว่างมา ${translatePattern(time)}`],
  // A plan's answer as Paseo labels it for Claude: "Implement with Accept Edits".
  [/^Implement with (.+)$/, (mode) => `ลงมือทำด้วย ${mode}`],
  // An agent's step by its tool's name, as describeActivity (server/activity.ts) writes it.
  [/^Running ([A-Za-z0-9_.:-]{1,60})$/, (tool) => `กำลังรัน ${tool}`],
  [/^Ran ([A-Za-z0-9_.:-]{1,60})$/, (tool) => `รัน ${tool} แล้ว`],
  // A waiting row's time, before the longer waits below: "Waiting <1m", "Waiting 4m".
  [/^Waiting <1m$/, () => "รอ <1 นาที"],
  [/^Waiting (\d+)([mhd])$/, (n, unit) => `รอ ${n} ${SHORT_UNITS[unit]}`],
  [/^Waiting (\d.*)$/, (time) => `รอ ${translatePattern(time)}`],
  [/^Waiting on (\d+) sub-agents?$/, (n) => `รอ subagent ${n} ตัว`],
  [/^Sub-agent of (.+)$/, (name) => `subagent ของ ${name}`],
  [/^Context (\d+)%$/, (n) => `Context ${n}%`],
  [/^context (\d+)%$/, (n) => `context ${n}%`],
  [/^Fullest context (\d+)%$/, (n) => `context เต็มที่สุด ${n}%`],
  [/^(\d+) contexts nearly full$/, (n) => `context ใกล้เต็ม ${n} รายการ`],
  [/^Memory (\d+)%$/, (n) => `หน่วยความจำ ${n}%`],
  // The Host card's verdict: why the host is slow, and what to do about it.
  [/^Memory is (\d+)% full$/, (n) => `หน่วยความจำเต็ม ${n}%`],
  [/^Swap in use: (.+)$/, (size) => `swap ที่ใช้อยู่: ${size}`],
  [/^Disk almost full: (.+) free$/, (size) => `ดิสก์เกือบเต็ม: เหลือว่าง ${size}`],
  [/^CPU is at (\d+)%$/, (n) => `CPU อยู่ที่ ${n}%`],
  [
    /^(\d+) idle sessions? holds? (.+): clean up$/,
    (n, size) => `session ที่ว่างอยู่ ${n} รายการใช้ ${size}: ล้างข้อมูล`,
  ],
  [/^All sessions · (\d+)$/, (n) => `session ทั้งหมด · ${n}`],
  // A heading's name as it is read out, with its count: "To do, 3". Needs you's is its own
  // shape, below.
  [
    /^(Backlog|To do|In progress|Waiting|Done|Notes), (\d+)$/,
    (title, n) => `${translatePattern(title)} ${n}`,
  ],
  [/^Show all (\d+)$/, (n) => `แสดงทั้งหมด ${n}`],
  [/^(\d+)\/(\d+) tasks$/, (done, all) => `${done}/${all} งาน`],
  [/^(\d+) open$/, (n) => `เปิดอยู่ ${n}`],
  [/^(\d+) open · a check failed$/, (n) => `เปิดอยู่ ${n} · การตรวจสอบล้มเหลว 1 รายการ`],
  [/^(.+) · (\d+) more open$/, (line, n) => `${line} · เปิดอยู่อีก ${n}`],
  [/^(\d+) agents?$/, (n) => `${n} agent`],
  [/^(\d+) members$/, (n) => `${n} สมาชิก`],
  [/^(\d+) lines$/, (n) => `${n} บรรทัด`],
  [/^(\d+) problems$/, (n) => `${n} ปัญหา`],
  [/^(\d+) waiting$/, (n) => `รอ ${n}`],
  [/^(\d+) running$/, (n) => `ทำงานอยู่ ${n}`],
  [/^(\d+) failing$/, (n) => `ล้มเหลว ${n}`],
  [/^(\d+) claimed$/, (n) => `รับแล้ว ${n}`],
  [/^(\d+) to review$/, (n) => `รอตรวจ ${n}`],
  [/^(\d+) needs? you$/, (n) => `ต้องการคุณ ${n}`],
  [/^(\d+) stalled$/, (n) => `${n} ค้าง`],
  [/^(\d+) merged$/, (n) => `${n} รวมแล้ว`],
  [
    /^(\d+ (?:needs? you|stalled|merged)(?: · \d+ (?:stalled|merged))+)$/,
    (parts) => parts.split(" · ").map(translatePattern).join(" · "),
  ],
  [
    /^(.+)'s pull request is merged(?:: (.+))?$/,
    (name, pullRequest) =>
      `pull request ของ ${name} ถูกรวมแล้ว${pullRequest === undefined ? "" : `: ${pullRequest}`}`,
  ],
  [/^(\d+) tool steps$/, (n) => `${n} ขั้นตอนของเครื่องมือ`],
  [/^(\d+) cores?$/, (n) => `${n} คอร์`],
  [/^Task · claimed by (.+)$/, (name) => `งาน · ${name} รับแล้ว`],
  [/^Task · open$/, () => "งาน · เปิดอยู่"],
  [/^Task · claimed$/, () => "งาน · รับแล้ว"],
  [/^Task · done$/, () => "งาน · เสร็จแล้ว"],
  [/^claimed by (.+)$/, (name) => `${name} รับแล้ว`],
  [/^Done by (.+)$/, (name) => `${name} ทำเสร็จแล้ว`],
  [/^(.+) is stuck in a loop$/, (name) => `${name} ติดลูป`],
  [/^(.+) stopped on an error$/, (name) => `${name} หยุดเพราะข้อผิดพลาด`],
  [/^(.+) is idle$/, (name) => `${name} ว่างอยู่`],
  [/^(.+) is at home$/, (name) => `${name} อยู่บ้าน`],
  [/^(.+) waits for your answer$/, (name) => `${name} รอคำตอบจากคุณ`],
  [/^Needs permission: (.+)$/, (what) => `ต้องได้รับสิทธิ์: ${what}`],
  [/^Replay · (.+)$/, (rest) => `ย้อนหลัง · ${rest}`],
  [/^Yesterday (.+)$/, (time) => `เมื่อวาน ${time}`],
  [/^Today's entry written at (.+)$/, (time) => `บันทึกของวันนี้เขียนเมื่อ ${time}`],
  [/^Agent ([0-9a-f]{8})$/, (id) => `Agent ${id}`],
  [/^Delete (\d+) finished to-dos\?$/, (n) => `ลบรายการที่เสร็จแล้ว ${n} รายการ?`],
  [/^Ask (\d+) agents for an update$/, (n) => `ขอความคืบหน้าจาก ${n} agent`],
  [/^Clean up all (\d+)$/, (n) => `เคลียร์ทั้ง ${n}`],
  [/^Show (\d+) skills$/, (n) => `แสดง ${n} skill`],
  [/^(.+) is typing…$/, (name) => `${name} กำลังพิมพ์…`],
  [/^(.+) and (.+) are typing…$/, (a, b) => `${a} และ ${b} กำลังพิมพ์…`],
  [/^(\d+) process(?:es)? · resident memory$/, (n) => `${n} โพรเซส · หน่วยความจำที่ใช้อยู่`],
  [/^([\d.]+ ?[KMGT]?B) free$/, (size) => `ว่าง ${size}`],
  [/^(\d[\d hdmin]*) at work$/, (time) => `ทำงานมา ${translatePattern(time)}`],
  [/^(\d+) calls$/, (n) => `${n} การเรียก`],
  [/^(.+) does not report its context$/, (name) => `${name} ไม่รายงาน context`],
  [
    /^(.+) has no mode "(.+)": the writer starts in (.+)\.$/,
    (provider, mode, used) => `${provider} ไม่มีโหมด "${mode}": ผู้เขียนเริ่มใน ${used}`,
  ],
  [/^(.+) writes it and answers on the team's board\.$/, (name) => `${name} เขียนและตอบบนบอร์ดของทีม`],
  [/^(\d+) agents? left something running$/, (n) => `${n} agent ทิ้งงานที่ยังรันอยู่`],
  [
    /^(\d+) skills? on this host, (\d+) in the teams' workspaces\.$/,
    (host, teams) => `${host} skill บน host นี้ ${teams} อยู่ในพื้นที่ทำงานของทีม`,
  ],
  [/^(\d+) lines, read at (.+)$/, (n, time) => `${n} บรรทัด อ่านเมื่อ ${time}`],
  [/^(.+); sub-agents: (.+)$/, (lead, subs) => `${lead}; subagent: ${subs}`],
  [/^(.+) agents are at a skill now\.$/, (who) => `${who} agent กำลังใช้ skill`],
  [/^(.+) is at a skill now\.$/, (who) => `${who} กำลังใช้ skill`],
  [
    /^(.+) connection from the host's environment; a saved one replaces it$/,
    (name) => `การเชื่อมต่อ ${name} จาก environment ของ host; ที่บันทึกไว้จะมาแทนที่`,
  ],
  [/^(.+) connection saved on this host$/, (name) => `บันทึกการเชื่อมต่อ ${name} บน host นี้แล้ว`],
  [/^No (.+) connection on this host$/, (name) => `ยังไม่มีการเชื่อมต่อ ${name} บน host นี้`],
  [/^(\d+) open, none waiting for a review$/, (n) => `เปิดอยู่ ${n} ไม่มีรายการที่รอตรวจ`],
  [/^(\d+) open, (\d+) to review$/, (n, m) => `เปิดอยู่ ${n} รอตรวจ ${m}`],
  [/^(.+) has conflicts$/, (ref) => `${ref} มีคอนฟลิกต์`],
  [
    /^(.+) is idle and gets the request on the team's board\.$/,
    (name) => `${name} ว่างอยู่และรับคำขอบนบอร์ดของทีม`,
  ],
  [/^(.+): show less$/, (name) => `${name}: แสดงน้อยลง`],
  [/^(.+): show all of what it is for$/, (name) => `${name}: แสดงทั้งหมดว่าใช้ทำอะไร`],
  [/^(.+) is still starting\.$/, (name) => `${name} ยังเริ่มต้นอยู่`],
  [/^Starts in (.+)\.$/, (place) => `เริ่มใน ${place}`],
  [/^(\d+) more lines? in the session$/, (n) => `อีก ${n} บรรทัดใน session`],
  [
    /^Prompt cache still warm for about (\d+) min \(estimated\)$/,
    (n) => `Prompt cache ยังอุ่นอีกประมาณ ${n} นาที (ประมาณ)`,
  ],
  [
    /^Prompt cache gone cold: the next message re-reads about (.+) tokens \(estimated\)$/,
    (tokens) => `Prompt cache เย็นแล้ว: ข้อความถัดไปจะอ่านใหม่ประมาณ ${tokens} token (ประมาณ)`,
  ],
  [
    /^Prompt cache cold in about (\d+) min \(estimated\)$/,
    (n) => `Prompt cache จะเย็นในอีกประมาณ ${n} นาที (ประมาณ)`,
  ],
  // The kept settings' offer (client/kept-settings.tsx). The line with a count comes first:
  // the shape without one fits it too.
  [
    /^The office kept the settings of (.+)\. (\d+) of them (?:are back at their defaults|is back at its default) here\.$/,
    (when, n) => `ออฟฟิศเก็บการตั้งค่าของ ${when} ไว้ มี ${n} รายการที่กลับเป็นค่าเริ่มต้นที่นี่`,
  ],
  [/^The office kept the settings of (.+)\.$/, (when) => `ออฟฟิศเก็บการตั้งค่าของ ${when} ไว้`],
  [
    /^The settings are back, except (\d+) this version no longer accepts: (.+)\.$/,
    (n, names) => `การตั้งค่ากลับมาแล้ว ยกเว้น ${n} รายการที่เวอร์ชันนี้ไม่รับแล้ว: ${names}`,
  ],
  [/^(.+): (.+) in the last 30 minutes$/, (title, range) => `${title}: ${range} ใน 30 นาทีที่ผ่านมา`],
  [/^(\d+) people on the floor$/, (n) => `${n} คนบนชั้น`],
  [/^(\d+) times the clock$/, (n) => `เร็วกว่านาฬิกา ${n} เท่า`],
  [
    /^1 agent has no desk on this floor\. The list shows everyone\.$/,
    () => "agent 1 ตัวไม่มีโต๊ะบนชั้นนี้ รายการแสดงทุกคน",
  ],
  [
    /^(\d+) agents have no desk on this floor\. The list shows everyone\.$/,
    (n) => `agent ${n} ตัวไม่มีโต๊ะบนชั้นนี้ รายการแสดงทุกคน`,
  ],
  [
    /^1, 5 and 15 min · (\d+) CPUs available to Paseo$/,
    (n) => `1, 5 และ 15 นาที · Paseo ใช้ CPU ได้ ${n} ตัว`,
  ],
  [
    /^Asked (\d+) agents?\. Each answers on its team's board, and its note shows here\.$/,
    (n) => `ถาม ${n} agent แล้ว แต่ละตัวตอบบนบอร์ดของทีม และบันทึกของมันจะแสดงที่นี่`,
  ],
  [/^Stack: (\d+) of (\d+)$/, (n, m) => `สแต็ก: ${n} จาก ${m}`],
  [/^(\d+) more lines?$/, (n) => `อีก ${n} บรรทัด`],
  [/^Changes requested on (.+)$/, (ref) => `มีการขอให้แก้ไขใน ${ref}`],
  [/^Checks fail on (.+)$/, (ref) => `การตรวจสอบล้มเหลวใน ${ref}`],
  [/^Context (\d+)% full, (.+)$/, (n, rest) => `Context เต็ม ${n}%, ${translatePattern(rest)}`],
  [/^(.+) of (.+) tokens$/, (used, max) => `${used} จาก ${max} token`],
  [/^Details read at (.+)$/, (time) => `อ่านรายละเอียดเมื่อ ${time}`],
  [
    /^Host resources\. Plan limit: (.+)$/,
    (plan) => `ทรัพยากรของ host ลิมิตของแพลน: ${translatePattern(plan)}`,
  ],
  [/^Last answer (.+): (.+)\.$/, (age, what) => `คำตอบล่าสุด ${translatePattern(age)}: ${what}`],
  [/^Log of (.+)$/, (name) => `Log ของ ${name}`],
  [/^Needs you, (\d+)$/, (n) => `ต้องการคุณ ${n}`],
  [/^Needs you: ([\s\S]+)$/, (reason) => `ต้องการคุณ: ${reason}`],
  // A blocked task on the Tasks card: its holder, then what it asked for.
  [/^(.+?) needs: ([\s\S]+)$/, (name, reason) => `${name} ต้องการ: ${reason}`],
  [
    /^No idle agent, so nobody can be asked, in (.+)\.$/,
    (teams) => `ไม่มี agent ที่ว่าง จึงไม่มีใครให้ถามได้ ใน ${teams}`,
  ],
  [/^No output yet, read at (.+)$/, (time) => `ยังไม่มีเอาต์พุต อ่านเมื่อ ${time}`],
  [
    /^Out of (Account Switcher|GitHub Copilot|Kiro CLI|OpenCode Go|Z\.ai|[A-Z][A-Za-z]+)$/,
    (name) => `${name} หมดแล้ว`,
  ],
  [
    /^(Account Switcher|GitHub Copilot|Kiro CLI|OpenCode Go|Z\.ai|[A-Z][A-Za-z]+): (\d+) of (\d+) out$/,
    (name, out, of) => `${name}: หมดแล้ว ${out} จาก ${of}`,
  ],
  // The closest limit, then the pace of its own window: the time alone.
  [/^(.+?) · out by (.+)$/, (note, time) => `${translatePattern(note)} · จะหมดภายใน ${time}`],
  [
    /^(.+?) · (.+): out by (.+)$/,
    (note, name, time) => `${translatePattern(note)} · ${name}: จะหมดภายใน ${time}`,
  ],
  [/^(.+): out by (.+)$/, (name, time) => `${name}: จะหมดภายใน ${time}`],
  [/^Starting by itself: (.+)$/, (why) => `เริ่มงานเอง: ${translatePattern(why)}`],
  [
    /^waiting, (.+)'s (.+) is at (\d+)% \(starts under (\d+)%\)$/,
    (provider, window, used, under) =>
      `รออยู่ ${window} ของ ${provider} ใช้ไป ${used}% (เริ่มเมื่อต่ำกว่า ${under}%)`,
  ],
  [
    /^waiting, a limit of the plan is too high \(starts under (\d+)%\)$/,
    (under) => `รออยู่ ขีดจำกัดของแพ็กเกจสูงเกินไป (เริ่มเมื่อต่ำกว่า ${under}%)`,
  ],
  [
    /^waiting, (\d+) tasks? (?:is|are) in progress or to do \(at most (\d+)\)$/,
    (n, most) => `รออยู่ มี ${n} งานกำลังทำหรือรอทำ (สูงสุด ${most})`,
  ],
  [
    /^waiting, enough tasks are in progress or to do \(at most (\d+)\)$/,
    (most) => `รออยู่ มีงานกำลังทำหรือรอทำมากพอแล้ว (สูงสุด ${most})`,
  ],
  [
    /^done for today, (\d+) started \(at most (\d+) a day\)$/,
    (n, most) => `เสร็จสำหรับวันนี้ เริ่มไปแล้ว ${n} งาน (สูงสุด ${most} ต่อวัน)`,
  ],
  [/^resets in (.+)$/, (time) => `รีเซ็ตใน ${translatePattern(time)}`],
  [
    /^Owed from (.+?(?:[\u0E00-\u0E7F]\.(?= )|(?=\. )))\.? (.+)$/,
    (day, state) => `ค้างตั้งแต่ ${day} ${translatePattern(state)}`,
  ],
  [/^The conversation cannot be read: (.+)$/, (why) => `อ่านบทสนทนาไม่ได้: ${why}`],
  [/^The report cannot be read: (.+)$/, (why) => `อ่านรายงานไม่ได้: ${why}`],
  [/^The vault cannot be searched: (.+)$/, (why) => `ค้นหาในคลังไม่ได้: ${why}`],
  [/^The writer could not start: (.+)$/, (why) => `ผู้เขียนเริ่มไม่ได้: ${why}`],
  [/^The writer's modes cannot be listed: (.+)$/, (why) => `แสดงรายการโหมดของผู้เขียนไม่ได้: ${why}`],
  [/^The host has no folder for (.+)\.$/, (teams) => `host ไม่มีโฟลเดอร์สำหรับ ${teams}`],
  [
    /^The newest (\d+), read at (.+)\. The terminal has (\d+) more above\.$/,
    (n, time, more) => `ล่าสุด ${n} บรรทัด อ่านเมื่อ ${time} เทอร์มินัลยังมีอีก ${more} บรรทัดด้านบน`,
  ],
  [/^This message has (\d+) tasks\.$/, (n) => `ข้อความนี้มี ${n} งาน`],
  [
    /^Unable to clean up (\d+) of (\d+)\. The first reason: (.+)$/,
    (failed, all, why) => `เคลียร์ไม่ได้ ${failed} จาก ${all} เหตุผลแรก: ${reasonOf(why)}`,
  ],
  [/^What a skill of (.+) should teach$/, (team) => `skill ของ ${team} ควรสอนอะไร`],
  [/^Your answer to (.+)$/, (header) => `คำตอบของคุณต่อ ${header}`],
  [/^ended with an error \(exit (\d+)\)$/, (code) => `จบด้วยข้อผิดพลาด (exit ${code})`],
  [/^from lobby task (.+)$/, (id) => `จากงานของล็อบบี้ ${id}`],
  [/^on (.+)'s board$/, (name) => `บนบอร์ดของ ${name}`],
  [/^Team (.+)$/, (name) => `ทีม ${name}`],
  [/^for team (.+)$/, (name) => `สำหรับทีม ${name}`],
  [
    /^Hand (p\d+) over to an agent of another provider\? (.+) loses it, and a note says where it was left\.$/,
    (id, name) =>
      `ส่งต่อ ${id} ให้เอเจนต์ของผู้ให้บริการรายอื่น? ${name} จะเสียงานนี้ไป และโน้ตจะบอกว่าทิ้งไว้ตรงไหน`,
  ],
  [/^not for (.+)$/, (name) => `ไม่ใช่สำหรับ ${name}`],
  [/^(\d+) teammates?$/, (n) => `${n} เพื่อนร่วมทีม`],
  [
    /^(.+) text could not be loaded; the scene is in English$/,
    (language) => `โหลดข้อความ${language}ไม่ได้ ฉากจึงเป็นภาษาอังกฤษ`,
  ],
  [/^The host sent no (.+) text$/, (language) => `host ไม่ได้ส่งข้อความ${language}`],
  [/^Started (.+)$/, (title) => `เริ่ม ${title}`],
  [/^Waiting on (p\d+(?:, p\d+)*)$/, (ids) => `รอ ${ids}`],
  [/^After (p\d+(?:, p\d+)*)$/, (ids) => `หลังจาก ${ids}`],
  [/^Save the (.+) setting$/, (name) => `บันทึกการตั้งค่า${label(name)}`],
  [/^Start an agent to analyze (.+)$/, (key) => `เริ่ม agent เพื่อวิเคราะห์ ${key}`],
  [/^Add (.+) to the lobby board$/, (key) => `เพิ่ม ${key} ไปยังบอร์ดล็อบบี้`],
  [/^Duty (\d+) time$/, (n) => `เวลาของเวร ${n}`],
  [
    /^For the 3D view\. Company floor has (\d+) desks, Cozy room (\d+), and Headquarters (\d+)\. Headquarters may draw more slowly on a phone\. Changing it starts the 3D view again\.$/,
    (pro, cozy, hq) =>
      `สำหรับมุมมอง 3D ชั้นบริษัทมี ${pro} โต๊ะ ห้องเล็ก ${cozy} และสำนักงานใหญ่ ${hq} สำนักงานใหญ่อาจวาดช้าลงบนมือถือ การเปลี่ยนค่านี้จะเริ่มมุมมอง 3D ใหม่`,
  ],
  [
    /^Your notes on the 3D whiteboard, with ; between them\. Up to (\d+), (\d+) characters each\.$/,
    (most, each) =>
      `บันทึกของคุณบนไวต์บอร์ด 3D คั่นด้วย ; ได้สูงสุด ${most} รายการ รายการละไม่เกิน ${each} ตัวอักษร`,
  ],
  [
    /^An address that answers in open-meteo's shape, for example (\S+)\. https, or http on the host itself\. The host reads it every 15 minutes while an office is open\.$/,
    (example) =>
      `ที่อยู่ที่ตอบกลับในรูปแบบของ open-meteo เช่น ${example} ใช้ https หรือ http บน host เอง host จะอ่านทุก 15 นาทีขณะที่เปิดออฟฟิศอยู่`,
  ],
  // The intake's status line, and the chip that opens a task's ticket.
  [/^Last read (\d{2}:\d{2}): (\d+) imported$/, (time, n) => `อ่านล่าสุด ${time}: นำเข้า ${n}`],
  [/^Last read (\d{2}:\d{2}): nothing new$/, (time) => `อ่านล่าสุด ${time}: ไม่มีอะไรใหม่`],
  [
    /^GitHub: last read (\d{2}:\d{2}): (\d+) imported$/,
    (time, n) => `GitHub: อ่านล่าสุด ${time}: นำเข้า ${n}`,
  ],
  [
    /^GitHub: last read (\d{2}:\d{2}): nothing new$/,
    (time) => `GitHub: อ่านล่าสุด ${time}: ไม่มีอะไรใหม่`,
  ],
  [
    /^Line (\d+): "(.+)" is not owner\/repo$/,
    (n, entry) => `บรรทัด ${n}: "${entry}" ไม่ใช่ owner/repo`,
  ],
  [/^Line (\d+): "(.+)" is there twice$/, (n, entry) => `บรรทัด ${n}: "${entry}" ซ้ำกัน`],
  [
    /^(\S+): the first 20 matches are already imported: narrow the search$/,
    (repo) => `${repo}: 20 รายการแรกนำเข้าแล้ว: ให้จำกัดการค้นหาให้แคบลง`,
  ],
  [/^(\S+) is no longer read: not commented$/, (repo) => `${repo} ไม่ได้อ่านแล้ว: ไม่ได้คอมเมนต์`],
  [/^Open (\S+) in Jira$/, (key) => `เปิด ${key} ใน Jira`],
  [/^Open (\S+) on GitHub$/, (key) => `เปิด ${key} บน GitHub`],
  [
    /^Line (\d+): "(.+)" is not a Telegram user id$/,
    (n, entry) => `บรรทัด ${n}: "${entry}" ไม่ใช่ไอดีผู้ใช้ Telegram`,
  ],
  [
    /^Connected as @(\S+)\. A message was sent to the chat\.$/,
    (bot) => `เชื่อมต่อในชื่อ @${bot} แล้ว ส่งข้อความไปยังแชตแล้ว`,
  ],
  [/^Messages from others ignored: (\d+)$/, (n) => `ข้อความจากผู้อื่นที่ถูกเมิน: ${n}`],
  // The refusals of the forgotten-work rows: the counts and paths are the host's, the words ours.
  [
    /^(\d+) files? (?:is|are) not committed\. Commit or discard them first\.$/,
    (n) => `${n} ไฟล์ยังไม่ได้ commit ให้ commit หรือทิ้งก่อน`,
  ],
  [
    /^(\d+) commits? (?:is|are) on no remote\. Push them first\.$/,
    (n) => `${n} commit ยังไม่อยู่ใน remote ใดเลย ให้ push ก่อน`,
  ],
  [
    /^The repository has (\d+) (?:stash|stashes)\. Apply or drop them first\.$/,
    (n) => `ที่เก็บโค้ดมี stash ${n} รายการ ให้ apply หรือทิ้งก่อน`,
  ],
  [
    /^(\d+) agents? (?:has|have) this folder as its working folder \(running, resting, closed or archived agents all count\)\.$/,
    (n) => `${n} agent ใช้โฟลเดอร์นี้เป็นโฟลเดอร์ทำงาน (นับทั้ง agent ที่กำลังทำงาน พัก ปิด หรือเก็บถาวร)`,
  ],
  [
    /^(.+) could not be read, so what is inside it is not known\.$/,
    (p) => `อ่าน ${p} ไม่ได้ จึงไม่รู้ว่าข้างในมีอะไร`,
  ],
  [/^There is a repository inside this folder, at (.+)\.$/, (p) => `มีที่เก็บโค้ดอยู่ในโฟลเดอร์นี้ ที่ ${p}`],
  [/^(.+) The worktree is left alone\.$/, (f) => `${translatePattern(f)} ปล่อย worktree ไว้ตามเดิม`],
  [
    /^The removal was interrupted and may be partial\. (.+) Check again\.$/,
    (s) => `การลบถูกขัดจังหวะและอาจเสร็จเพียงบางส่วน ${translatePattern(s)} ตรวจสอบอีกครั้ง`,
  ],
  [
    /^Unable to branch(?:: ([\s\S]*))?$/,
    (why) => `ไม่สามารถแตกแขนง${why === undefined ? "" : `: ${reasonOf(why)}`}`,
  ],
  // A failure reads "Unable to <the button>: <why>". The why is the host's own, as it said it,
  // unless it is a line the office wrote itself.
  [
    /^Unable to ([^:]+?)(?:: ([\s\S]*))?$/,
    (what, why) => `ไม่สามารถ${label(what)}${why === undefined ? "" : `: ${reasonOf(why)}`}`,
  ],
  // A branch's refusals, with the limit as the server counts it.
  [
    /^(\d+) branches are already at work\. Wait for one to finish its first turn\.$/,
    (n) => `มี ${n} แขนงกำลังทำงานอยู่ รอให้แขนงหนึ่งจบรอบแรกก่อน`,
  ],
  [
    /^(\d+) branches have started in the last hour\. Try again in (\d+) minutes?\.$/,
    (n, m) => `${n} แขนงเริ่มไปแล้วในช่วงหนึ่งชั่วโมงที่ผ่านมา ลองใหม่ใน ${m} นาที`,
  ],
  // A floor of the lift, as the picker reads it out and the page of every host heads it: the
  // host's name is its own.
  [
    /^Floor (\d+) · (.+?)(?:, (offline)|, (\d+) needs? you)?$/,
    (n, host, offline, waiting) =>
      `ชั้น ${n} · ${host}${offline ? ", ออฟไลน์" : ""}${waiting ? `, ${waiting} ต้องการคุณ` : ""}`,
  ],
  // A host's line on the page of every host: its agents, who waits, and whether it is current.
  [
    /^(No agents|\d+ agents?)((?: · \d+ needs? you)?)((?: · not updating)?)$/,
    (agents, waits, stale) => {
      const waiting = /\d+/.exec(waits)?.[0];
      return `${translatePattern(agents)}${waiting ? ` · ${waiting} ต้องการคุณ` : ""}${stale ? " · ไม่อัปเดต" : ""}`;
    },
  ],
  [/^Offline: (.+)$/, (names) => `ออฟไลน์: ${names}`],
  [
    /^The prompt helper was not started: this provider's extra argument "([a-z0-9_-]+)" could undo its limits\.$/,
    (flag) => `ไม่ได้เริ่มผู้ช่วยพรอมต์: อาร์กิวเมนต์เพิ่มเติม "${flag}" ของผู้ให้บริการนี้อาจยกเลิกข้อจำกัดของมัน`,
  ],
  [
    /^Help me write this is off: the Claude provider sets the flag "--([a-z0-9_-]+)"\.$/,
    (flag) => `ปิดฟีเจอร์ช่วยฉันเขียนสิ่งนี้อยู่: ผู้ให้บริการ Claude ตั้งแฟล็ก "--${flag}"`,
  ],
  [/^Checked at (\d\d:\d\d)$/, (at) => `ตรวจสอบเมื่อ ${at}`],
  [/^(\d+) of (\d+) checked$/, (done, all) => `ตรวจสอบแล้ว ${done} จาก ${all}`],
  [/^(\d+) hosts?$/, (n) => `${n} โฮสต์`],
  [/^(\d+) hosts? · (\d+) needs? attention$/, (n, bad) => `${n} โฮสต์ · ${bad} ต้องดูแล`],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the address could not be found, check the host name$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: ไม่พบที่อยู่ ตรวจสอบชื่อโฮสต์`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the connection was refused$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: การเชื่อมต่อถูกปฏิเสธ`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: it did not answer in time$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: ไม่ตอบกลับภายในเวลาที่กำหนด`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the connection was lost$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: การเชื่อมต่อขาดหาย`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: there is no network route to it$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: ไม่มีเส้นทางเครือข่ายไปถึง`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: its certificate is not trusted$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: ใบรับรองไม่น่าเชื่อถือ`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the address is not valid$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: ที่อยู่ไม่ถูกต้อง`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the request failed$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: คำขอล้มเหลว`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: it did not answer in 10 seconds$/,
    (who) =>
      `ติดต่อ ${{ "The webhook": "เว็บฮุก", "The weather service": "บริการสภาพอากาศ" }[who] ?? who} ไม่ได้: ไม่ตอบกลับใน 10 วินาที`,
  ],
  [/^(Jira|Sentry|Telegram) did not answer in (\d+) s$/, (who, s) => `${who} ไม่ตอบกลับใน ${s} วินาที`],
];

/**
 * A failure's reason: the office's own line through the rules, but not another failure or a long
 * text, which would run the rules again over the rest at every level.
 */
function reasonOf(why: string): string {
  if (why.startsWith("Unable to ") || why.length > 300) return UI_TH[why] ?? why;
  return translateWhole(why);
}

/** The line in Thai when a rule fits it, else the line as it is. */
export function translatePattern(text: string): string {
  const known = UI_TH[text];
  if (known !== undefined) return known;
  const meta = translateMetaLine(text, translateWhole, (name) => `สำหรับ ${name}`);
  return meta ?? translateWhole(text);
}

/** A line as one piece: its words, else the first rule that fits it. */
function translateWhole(text: string): string {
  const known = UI_TH[text];
  if (known !== undefined) return known;
  for (const [shape, write] of RULES) {
    const match = shape.exec(text);
    if (match !== null) return write(...match.slice(1));
  }
  return text;
}
