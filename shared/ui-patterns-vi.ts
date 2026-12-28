import { SESSION_NOTES_MAX } from "./session-notes.js";
import { translateMetaLine } from "./ui-meta-line.js";
import { UI_VI } from "./ui-words-vi.js";

/**
 * The interface's lines that are put together from data, in Vietnamese: an age, a count, a name
 * with a few words around it. Each is the English line's shape and what it becomes; the parts
 * that are data are carried over as they are. Vietnamese has no plural, so a count is the number
 * and a classifier. A line that fits none stays English.
 *
 * A session's title, a chat message and a post are drawn through the same text, so a rule takes a
 * line only by words no title is likely to end in: none here matches "<anything> failed" or
 * "<anything> team".
 */
type Rule = readonly [RegExp, (...parts: string[]) => string];

/** A label as it reads after "Không thể": its Vietnamese, in lower case. */
const lower = (text: string) => {
  const label = translatePattern(`${text.charAt(0).toUpperCase()}${text.slice(1)}`);
  return `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
};

/** A done task's "took 23 min · $0.42": the time through the duration rules, the cost as it is. */
const spent = (time: string, cost: string | undefined) => {
  const days = /^(\d+) d$/.exec(time)?.[1];
  let span = translatePattern(time);
  if (time === "under a minute") span = "dưới một phút";
  if (days !== undefined) span = `${days} ngày`;
  const price = cost === "under $0.01" ? "dưới $0.01" : cost;
  return `mất ${span}${price === undefined ? "" : ` · ${price}`}`;
};

/** The units of a List row's short time ("4m", "2h", "3d"). */
const SHORT_UNITS: Readonly<Record<string, string>> = { m: "phút", h: "giờ", d: "ngày" };

export const RULES: readonly Rule[] = [
  [/^Put back (\d+) files?$/, (n) => `Đã khôi phục ${n} tệp`],
  [
    /^(\d+) (changed since the turn|already as before the turn|outside the repository|inside \.git|ignored by git|left alone as links|in a linked folder|left alone as submodules|could not be written|not reached: git stopped|not reached: an agent began working|not put back yet: undo again to finish|left: a folder with other files is in the way)$/,
    (n, why) => `${n} tệp ${translatePattern(why)}`,
  ],
  [/^(\d+) more$/, (n) => `${n} nữa`],
  [/^(\d\d:\d\d) · (\d+) files?$/, (time, n) => `${time} · ${n} tệp`],
  [/^(\d+) min ago$/, (n) => `${n} phút trước`],
  [/^(\d+) h ago$/, (n) => `${n} giờ trước`],
  // A List row's short ages (list-text.ts): "16m ago", "2h ago", "3d ago".
  [/^(\d+)m ago$/, (n) => `${n} phút trước`],
  [/^(\d+)h ago$/, (n) => `${n} giờ trước`],
  [/^(\d+)d ago$/, (n) => `${n} ngày trước`],
  // The Notes tab: when a session's note was last said, and how many of its 12 are used.
  [/^Said (\d+)m ago$/, (n) => `Đã nói ${n} phút trước`],
  [/^Said (\d+)h ago$/, (n) => `Đã nói ${n} giờ trước`],
  [/^Said (\d+)d ago$/, (n) => `Đã nói ${n} ngày trước`],
  [new RegExp(`^(\\d+) of ${SESSION_NOTES_MAX}$`), (n) => `${n} trên ${SESSION_NOTES_MAX}`],
  [/^(\d+) min$/, (n) => `${n} phút`],
  [/^(\d+) h$/, (n) => `${n} giờ`],
  [/^(\d+) h (\d+) min$/, (h, m) => `${h} giờ ${m} phút`],
  [/^(\d+) d (\d+) h$/, (d, h) => `${d} ngày ${h} giờ`],
  [
    /^took (under a minute|\d+ min|\d+ h(?: \d+ min)?|\d+ d(?: \d+ h)?)(?: · (\$\d+\.\d\d|under \$0\.01))?$/,
    spent,
  ],
  [/^Idle for (.+)$/, (time) => `Rảnh ${translatePattern(time)}`],
  // A plan's answer as Paseo labels it for Claude: "Implement with Accept Edits".
  [/^Implement with (.+)$/, (mode) => `Thực hiện với ${mode}`],
  // An agent's step by its tool's name, as describeActivity (server/activity.ts) writes it.
  [/^Running ([A-Za-z0-9_.:-]{1,60})$/, (tool) => `Đang chạy ${tool}`],
  [/^Ran ([A-Za-z0-9_.:-]{1,60})$/, (tool) => `Đã chạy ${tool}`],
  // A waiting row's time, before the longer waits below: "Waiting <1m", "Waiting 4m".
  [/^Waiting <1m$/, () => "Chờ <1 phút"],
  [/^Waiting (\d+)([mhd])$/, (n, unit) => `Chờ ${n} ${SHORT_UNITS[unit]}`],
  [/^Waiting (\d.*)$/, (time) => `Chờ ${translatePattern(time)}`],
  [/^Waiting on (\d+) sub-agents?$/, (n) => `Đang chờ ${n} subagent`],
  [/^Sub-agent of (.+)$/, (name) => `Subagent của ${name}`],
  [/^Context (\d+)%$/, (n) => `Ngữ cảnh ${n}%`],
  [/^context (\d+)%$/, (n) => `ngữ cảnh ${n}%`],
  [/^Fullest context (\d+)%$/, (n) => `Ngữ cảnh đầy nhất ${n}%`],
  [/^(\d+) contexts nearly full$/, (n) => `${n} ngữ cảnh gần đầy`],
  [/^Memory (\d+)%$/, (n) => `Bộ nhớ ${n}%`],
  // The Host card's verdict: why the host is slow, and what to do about it.
  [/^Memory is (\d+)% full$/, (n) => `Bộ nhớ đã đầy ${n}%`],
  [/^Swap in use: (.+)$/, (size) => `Swap đang dùng: ${size}`],
  [/^Disk almost full: (.+) free$/, (size) => `Ổ đĩa gần đầy: còn trống ${size}`],
  [/^CPU is at (\d+)%$/, (n) => `CPU ở mức ${n}%`],
  [
    /^(\d+) idle sessions? holds? (.+): clean up$/,
    (n, size) => `${n} phiên nhàn rỗi đang giữ ${size}: dọn dẹp`,
  ],
  [/^All sessions · (\d+)$/, (n) => `Tất cả phiên · ${n}`],
  // A heading's name as it is read out, with its count: "To do, 3". Needs you's is its own
  // shape, below.
  [
    /^(Backlog|To do|In progress|Waiting|Done|Notes), (\d+)$/,
    (title, n) => `${translatePattern(title)}, ${n}`,
  ],
  [/^Show all (\d+)$/, (n) => `Hiện tất cả ${n}`],
  [/^(\d+)\/(\d+) tasks$/, (done, all) => `${done}/${all} việc`],
  [/^(\d+) open$/, (n) => `${n} đang mở`],
  [/^(\d+) open · a check failed$/, (n) => `${n} đang mở · một kiểm tra lỗi`],
  [/^(.+) · (\d+) more open$/, (line, n) => `${line} · ${n} đang mở nữa`],
  [/^(\d+) agents?$/, (n) => `${n} agent`],
  [/^(\d+) members$/, (n) => `${n} thành viên`],
  [/^(\d+) lines$/, (n) => `${n} dòng`],
  [/^(\d+) problems$/, (n) => `${n} vấn đề`],
  [/^(\d+) waiting$/, (n) => `${n} đang chờ`],
  [/^(\d+) running$/, (n) => `${n} đang chạy`],
  [/^(\d+) failing$/, (n) => `${n} đang lỗi`],
  [/^(\d+) claimed$/, (n) => `${n} đã nhận`],
  [/^(\d+) to review$/, (n) => `${n} cần xem xét`],
  [/^(\d+) needs? you$/, (n) => `${n} cần bạn`],
  [/^(\d+) stalled$/, (n) => `${n} bị kẹt`],
  [/^(\d+) merged$/, (n) => `${n} đã gộp`],
  [
    /^(\d+ (?:needs? you|stalled|merged)(?: · \d+ (?:stalled|merged))+)$/,
    (parts) => parts.split(" · ").map(translatePattern).join(" · "),
  ],
  [
    /^(.+)'s pull request is merged(?:: (.+))?$/,
    (name, pullRequest) =>
      `Pull request của ${name} đã được gộp${pullRequest === undefined ? "" : `: ${pullRequest}`}`,
  ],
  [/^(\d+) tool steps$/, (n) => `${n} bước dùng công cụ`],
  [/^(\d+) cores?$/, (n) => `${n} nhân`],
  [/^Task · claimed by (.+)$/, (name) => `Việc · ${name} đã nhận`],
  [/^Task · open$/, () => "Việc · đang mở"],
  [/^Task · claimed$/, () => "Việc · đã nhận"],
  [/^Task · done$/, () => "Việc · xong"],
  [/^claimed by (.+)$/, (name) => `${name} đã nhận`],
  [/^Done by (.+)$/, (name) => `Hoàn thành bởi ${name}`],
  [/^(.+) is stuck in a loop$/, (name) => `${name} bị kẹt trong vòng lặp`],
  [/^(.+) stopped on an error$/, (name) => `${name} dừng vì lỗi`],
  [/^(.+) is idle$/, (name) => `${name} đang rảnh`],
  [/^(.+) is at home$/, (name) => `${name} đang ở nhà`],
  [/^(.+) waits for your answer$/, (name) => `${name} chờ câu trả lời của bạn`],
  [/^Needs permission: (.+)$/, (what) => `Cần quyền: ${what}`],
  [/^Replay · (.+)$/, (rest) => `Xem lại · ${rest}`],
  [/^Yesterday (.+)$/, (time) => `Hôm qua ${time}`],
  [/^Today's entry written at (.+)$/, (time) => `Ghi chú hôm nay được viết lúc ${time}`],
  [/^Agent ([0-9a-f]{8})$/, (id) => `Agent ${id}`],
  [/^Delete (\d+) finished to-dos\?$/, (n) => `Xoá ${n} việc đã xong?`],
  [/^Ask (\d+) agents for an update$/, (n) => `Hỏi ${n} agent về tiến độ`],
  [/^Clean up all (\d+)$/, (n) => `Dọn tất cả ${n}`],
  [/^Show (\d+) skills$/, (n) => `Hiện ${n} skill`],
  [/^(.+) is typing…$/, (name) => `${name} đang gõ…`],
  [/^(.+) and (.+) are typing…$/, (a, b) => `${a} và ${b} đang gõ…`],
  [/^(\d+) process(?:es)? · resident memory$/, (n) => `${n} tiến trình · bộ nhớ thường trú`],
  [/^([\d.]+ ?[KMGT]?B) free$/, (size) => `${size} trống`],
  [/^(\d[\d hdmin]*) at work$/, (time) => `${translatePattern(time)} làm việc`],
  [/^(\d+) calls$/, (n) => `${n} lệnh gọi`],
  [/^(.+) does not report its context$/, (name) => `${name} không báo cáo ngữ cảnh`],
  [
    /^(.+) has no mode "(.+)": the writer starts in (.+)\.$/,
    (provider, mode, used) =>
      `${provider} không có chế độ "${mode}": người viết bắt đầu ở chế độ ${used}.`,
  ],
  [
    /^(.+) writes it and answers on the team's board\.$/,
    (name) => `${name} viết và trả lời trên bảng của nhóm.`,
  ],
  [/^(\d+) agents? left something running$/, (n) => `${n} agent để lại thứ gì đó đang chạy`],
  [
    /^(\d+) skills? on this host, (\d+) in the teams' workspaces\.$/,
    (host, teams) => `${host} skill trên host này, ${teams} trong không gian làm việc của nhóm.`,
  ],
  [/^(\d+) lines, read at (.+)$/, (n, time) => `${n} dòng, đọc lúc ${time}`],
  [/^(.+); sub-agents: (.+)$/, (lead, subs) => `${lead}; subagent: ${subs}`],
  [/^(.+) agents are at a skill now\.$/, (who) => `${who} agent đang dùng skill.`],
  [/^(.+) is at a skill now\.$/, (who) => `${who} đang dùng skill.`],
  [
    /^(.+) connection from the host's environment; a saved one replaces it$/,
    (name) => `Kết nối ${name} từ môi trường của host; kết nối đã lưu sẽ thay thế nó`,
  ],
  [/^(.+) connection saved on this host$/, (name) => `Kết nối ${name} đã lưu trên host này`],
  [/^No (.+) connection on this host$/, (name) => `Chưa có kết nối ${name} trên host này`],
  [/^(\d+) open, none waiting for a review$/, (n) => `${n} đang mở, không có cái nào chờ xem xét`],
  [/^(\d+) open, (\d+) to review$/, (n, m) => `${n} đang mở, ${m} cần xem xét`],
  [/^(.+) has conflicts$/, (ref) => `${ref} có xung đột`],
  [
    /^(.+) is idle and gets the request on the team's board\.$/,
    (name) => `${name} đang rảnh và nhận yêu cầu trên bảng của nhóm.`,
  ],
  [/^(.+): show less$/, (name) => `${name}: thu gọn`],
  [/^(.+): show all of what it is for$/, (name) => `${name}: hiện toàn bộ công dụng`],
  [/^(.+) is still starting\.$/, (name) => `${name} vẫn đang khởi động.`],
  [/^Starts in (.+)\.$/, (place) => `Bắt đầu trong ${place}.`],
  [/^(\d+) more lines? in the session$/, (n) => `Còn ${n} dòng trong phiên`],
  [
    /^Prompt cache still warm for about (\d+) min \(estimated\)$/,
    (n) => `Bộ nhớ đệm còn ấm khoảng ${n} phút (ước tính)`,
  ],
  [
    /^Prompt cache gone cold: the next message re-reads about (.+) tokens \(estimated\)$/,
    (tokens) => `Bộ nhớ đệm đã nguội: nhắn tiếp sẽ đọc lại khoảng ${tokens} token (ước tính)`,
  ],
  [
    /^Prompt cache cold in about (\d+) min \(estimated\)$/,
    (n) => `Bộ nhớ đệm sẽ nguội sau khoảng ${n} phút (ước tính)`,
  ],
  // The kept settings' offer (client/kept-settings.tsx). The line with a count comes first:
  // the shape without one fits it too.
  [
    /^The office kept the settings of (.+)\. (\d+) of them (?:are back at their defaults|is back at its default) here\.$/,
    (when, n) =>
      `Văn phòng đã giữ lại cài đặt lúc ${when}. ${n} mục trong đó đã về mặc định ở đây.`,
  ],
  [
    /^The office kept the settings of (.+)\.$/,
    (when) => `Văn phòng đã giữ lại cài đặt lúc ${when}.`,
  ],
  [
    /^The settings are back, except (\d+) this version no longer accepts: (.+)\.$/,
    (n, names) =>
      `Cài đặt đã được khôi phục, trừ ${n} mục mà phiên bản này không còn chấp nhận: ${names}.`,
  ],
  [/^(.+): (.+) in the last 30 minutes$/, (title, range) => `${title}: ${range} trong 30 phút qua`],
  [/^(\d+) people on the floor$/, (n) => `${n} người trên tầng`],
  [/^(\d+) times the clock$/, (n) => `${n} lần tốc độ đồng hồ`],
  [
    /^1 agent has no desk on this floor\. The list shows everyone\.$/,
    () => "1 agent không có bàn trên tầng này. Danh sách hiển thị tất cả mọi người.",
  ],
  [
    /^(\d+) agents have no desk on this floor\. The list shows everyone\.$/,
    (n) => `${n} agent không có bàn trên tầng này. Danh sách hiển thị tất cả mọi người.`,
  ],
  [
    /^1, 5 and 15 min · (\d+) CPUs available to Paseo$/,
    (n) => `1, 5 và 15 phút · ${n} CPU dành cho Paseo`,
  ],
  [
    /^Asked (\d+) agents?\. Each answers on its team's board, and its note shows here\.$/,
    (n) => `Đã hỏi ${n} agent. Mỗi agent trả lời trên bảng của nhóm mình, và ghi chú hiện ở đây.`,
  ],
  [/^Stack: (\d+) of (\d+)$/, (n, m) => `Chuỗi: ${n} trong ${m}`],
  [/^(\d+) more lines?$/, (n) => `${n} dòng nữa`],
  [/^Changes requested on (.+)$/, (ref) => `Yêu cầu thay đổi trên ${ref}`],
  [/^Checks fail on (.+)$/, (ref) => `Kiểm tra lỗi trên ${ref}`],
  [/^Context (\d+)% full, (.+)$/, (n, rest) => `Ngữ cảnh đầy ${n}%, ${translatePattern(rest)}`],
  [/^(.+) of (.+) tokens$/, (used, max) => `${used} trên ${max} token`],
  [/^Details read at (.+)$/, (time) => `Chi tiết đọc lúc ${time}`],
  [
    /^Host resources\. Plan limit: (.+)$/,
    (plan) => `Tài nguyên của host. Giới hạn gói: ${translatePattern(plan)}`,
  ],
  [
    /^Last answer (.+): (.+)\.$/,
    (age, what) => `Câu trả lời gần nhất ${translatePattern(age)}: ${what}.`,
  ],
  [/^Log of (.+)$/, (name) => `Log của ${name}`],
  [/^Needs you, (\d+)$/, (n) => `Cần bạn, ${n}`],
  [/^Needs you: ([\s\S]+)$/, (reason) => `Cần bạn: ${reason}`],
  // A blocked task on the Tasks card: its holder, then what it asked for.
  [/^(.+?) needs: ([\s\S]+)$/, (name, reason) => `${name} cần: ${reason}`],
  [
    /^No idle agent, so nobody can be asked, in (.+)\.$/,
    (teams) => `Không có agent nào rảnh, nên chưa hỏi được ai, ở ${teams}.`,
  ],
  [/^No output yet, read at (.+)$/, (time) => `Chưa có kết quả, đọc lúc ${time}`],
  [
    /^Out of (Account Switcher|GitHub Copilot|Kiro CLI|OpenCode Go|Z\.ai|[A-Z][A-Za-z]+)$/,
    (name) => `Hết ${name}`,
  ],
  [
    /^(Account Switcher|GitHub Copilot|Kiro CLI|OpenCode Go|Z\.ai|[A-Z][A-Za-z]+): (\d+) of (\d+) out$/,
    (name, out, of) => `${name}: hết ${out}/${of}`,
  ],
  // The closest limit, then the pace of its own window: the time alone.
  [/^(.+?) · out by (.+)$/, (note, time) => `${translatePattern(note)} · sẽ hết lúc ${time}`],
  [
    /^(.+?) · (.+): out by (.+)$/,
    (note, name, time) => `${translatePattern(note)} · ${name}: sẽ hết lúc ${time}`,
  ],
  [/^(.+): out by (.+)$/, (name, time) => `${name}: sẽ hết lúc ${time}`],
  [/^Starting by itself: (.+)$/, (why) => `Tự động bắt đầu: ${translatePattern(why)}`],
  [
    /^waiting, (.+)'s (.+) is at (\d+)% \(starts under (\d+)%\)$/,
    (provider, window, used, under) =>
      `đang chờ, ${window} của ${provider} đã dùng ${used}% (bắt đầu khi dưới ${under}%)`,
  ],
  [
    /^waiting, a limit of the plan is too high \(starts under (\d+)%\)$/,
    (under) => `đang chờ, một giới hạn của gói quá cao (bắt đầu khi dưới ${under}%)`,
  ],
  [
    /^waiting, (\d+) tasks? (?:is|are) in progress or to do \(at most (\d+)\)$/,
    (n, most) => `đang chờ, ${n} việc đang làm hoặc cần làm (tối đa ${most})`,
  ],
  [
    /^waiting, enough tasks are in progress or to do \(at most (\d+)\)$/,
    (most) => `đang chờ, đã có đủ việc đang làm hoặc cần làm (tối đa ${most})`,
  ],
  [
    /^done for today, (\d+) started \(at most (\d+) a day\)$/,
    (n, most) => `xong cho hôm nay, đã bắt đầu ${n} việc (tối đa ${most} mỗi ngày)`,
  ],
  [/^resets in (.+)$/, (time) => `đặt lại sau ${translatePattern(time)}`],
  [
    /^Owed from (.+?(?:[\u0E00-\u0E7F]\.(?= )|(?=\. )))\.? (.+)$/,
    (day, state) => `Còn nợ từ ${day}. ${translatePattern(state)}`,
  ],
  [/^The conversation cannot be read: (.+)$/, (why) => `Không đọc được hội thoại: ${why}`],
  [/^The report cannot be read: (.+)$/, (why) => `Không đọc được báo cáo: ${why}`],
  [/^The vault cannot be searched: (.+)$/, (why) => `Không tìm được trong kho: ${why}`],
  [/^The writer could not start: (.+)$/, (why) => `Người viết không khởi động được: ${why}`],
  [
    /^The writer's modes cannot be listed: (.+)$/,
    (why) => `Không liệt kê được các chế độ của người viết: ${why}`,
  ],
  [/^The host has no folder for (.+)\.$/, (teams) => `Host không có thư mục cho ${teams}.`],
  [
    /^The newest (\d+), read at (.+)\. The terminal has (\d+) more above\.$/,
    (n, time, more) => `${n} dòng mới nhất, đọc lúc ${time}. Terminal còn ${more} dòng phía trên.`,
  ],
  [/^This message has (\d+) tasks\.$/, (n) => `Tin nhắn này có ${n} việc.`],
  [
    /^Unable to clean up (\d+) of (\d+)\. The first reason: (.+)$/,
    (failed, all, why) => `Không dọn được ${failed} trên ${all}. Lý do đầu tiên: ${reasonOf(why)}`,
  ],
  [/^What a skill of (.+) should teach$/, (team) => `Skill của ${team} nên dạy điều gì`],
  [/^Your answer to (.+)$/, (header) => `Câu trả lời của bạn cho ${header}`],
  [/^ended with an error \(exit (\d+)\)$/, (code) => `kết thúc với lỗi (exit ${code})`],
  [/^from lobby task (.+)$/, (id) => `từ việc ở sảnh ${id}`],
  [/^on (.+)'s board$/, (name) => `trên bảng của ${name}`],
  [/^Team (.+)$/, (name) => `Nhóm ${name}`],
  [/^for team (.+)$/, (name) => `cho nhóm ${name}`],
  [
    /^Hand (p\d+) over to an agent of another provider\? (.+) loses it, and a note says where it was left\.$/,
    (id, name) =>
      `Giao ${id} cho agent của nhà cung cấp khác? ${name} sẽ mất việc này, và một ghi chú nói rõ đã dừng ở đâu.`,
  ],
  [/^not for (.+)$/, (name) => `không dành cho ${name}`],
  [/^(\d+) teammates?$/, (n) => `${n} thành viên`],
  [
    /^(.+) text could not be loaded; the scene is in English$/,
    (language) => `Không tải được văn bản ${language}; cảnh hiển thị bằng tiếng Anh`,
  ],
  [/^The host sent no (.+) text$/, (language) => `Host không gửi văn bản ${language}`],
  [/^Started (.+)$/, (title) => `Đã bắt đầu ${title}`],
  [/^Waiting on (p\d+(?:, p\d+)*)$/, (ids) => `Đang chờ ${ids}`],
  [/^After (p\d+(?:, p\d+)*)$/, (ids) => `Sau ${ids}`],
  [/^Save the (.+) setting$/, (name) => `Lưu cài đặt ${translatePattern(name)}`],
  [/^Start an agent to analyze (.+)$/, (key) => `Bắt đầu một agent để phân tích ${key}`],
  [/^Add (.+) to the lobby board$/, (key) => `Thêm ${key} vào bảng sảnh`],
  [/^Duty (\d+) time$/, (n) => `Giờ trực nhật ${n}`],
  [
    /^For the 3D view\. Company floor has (\d+) desks, Cozy room (\d+), and Headquarters (\d+)\. Headquarters may draw more slowly on a phone\. Changing it starts the 3D view again\.$/,
    (pro, cozy, hq) =>
      `Cho chế độ xem 3D. Tầng công ty có ${pro} bàn, Phòng ấm cúng ${cozy}, và Trụ sở ${hq}. Trụ sở có thể vẽ chậm hơn trên điện thoại. Thay đổi sẽ khởi động lại chế độ xem 3D.`,
  ],
  [
    /^Your notes on the 3D whiteboard, with ; between them\. Up to (\d+), (\d+) characters each\.$/,
    (most, each) =>
      `Ghi chú của bạn trên bảng trắng 3D, phân tách bằng ;. Tối đa ${most}, mỗi ghi chú ${each} ký tự.`,
  ],
  [
    /^An address that answers in open-meteo's shape, for example (\S+)\. https, or http on the host itself\. The host reads it every 15 minutes while an office is open\.$/,
    (example) =>
      `Địa chỉ trả lời theo định dạng open-meteo, ví dụ ${example}. https, hoặc http trên chính host. Host đọc mỗi 15 phút khi văn phòng đang mở.`,
  ],
  // The intake's status line, and the chip that opens a task's ticket.
  [/^Last read (\d{2}:\d{2}): (\d+) imported$/, (time, n) => `Đọc lần cuối ${time}: đã nhập ${n}`],
  [/^Last read (\d{2}:\d{2}): nothing new$/, (time) => `Đọc lần cuối ${time}: không có gì mới`],
  [
    /^GitHub: last read (\d{2}:\d{2}): (\d+) imported$/,
    (time, n) => `GitHub: đọc lần cuối ${time}: đã nhập ${n}`,
  ],
  [
    /^GitHub: last read (\d{2}:\d{2}): nothing new$/,
    (time) => `GitHub: đọc lần cuối ${time}: không có gì mới`,
  ],
  [
    /^Line (\d+): "(.+)" is not owner\/repo$/,
    (n, entry) => `Dòng ${n}: "${entry}" không phải owner/repo`,
  ],
  [/^Line (\d+): "(.+)" is there twice$/, (n, entry) => `Dòng ${n}: "${entry}" xuất hiện hai lần`],
  [
    /^(\S+): the first 20 matches are already imported: narrow the search$/,
    (repo) => `${repo}: 20 kết quả đầu đã được nhập: hãy thu hẹp tìm kiếm`,
  ],
  [
    /^(\S+) is no longer read: not commented$/,
    (repo) => `${repo} không còn được đọc: không bình luận`,
  ],
  [/^Open (\S+) in Jira$/, (key) => `Mở ${key} trong Jira`],
  [/^Open (\S+) on GitHub$/, (key) => `Mở ${key} trên GitHub`],
  [
    /^Line (\d+): "(.+)" is not a Telegram user id$/,
    (n, entry) => `Dòng ${n}: "${entry}" không phải ID người dùng Telegram`,
  ],
  [
    /^Connected as @(\S+)\. A message was sent to the chat\.$/,
    (bot) => `Đã kết nối với tư cách @${bot}. Một tin nhắn đã được gửi vào cuộc trò chuyện.`,
  ],
  [/^Messages from others ignored: (\d+)$/, (n) => `Tin nhắn từ người khác bị bỏ qua: ${n}`],
  // The refusals of the forgotten-work rows: the counts and paths are the host's, the words ours.
  [
    /^(\d+) files? (?:is|are) not committed\. Commit or discard them first\.$/,
    (n) => `${n} tệp chưa được commit. Hãy commit hoặc bỏ chúng trước.`,
  ],
  [
    /^(\d+) commits? (?:is|are) on no remote\. Push them first\.$/,
    (n) => `${n} commit chưa có trên remote nào. Hãy push trước.`,
  ],
  [
    /^The repository has (\d+) (?:stash|stashes)\. Apply or drop them first\.$/,
    (n) => `Kho mã có ${n} stash. Hãy áp dụng hoặc bỏ chúng trước.`,
  ],
  [
    /^(\d+) agents? (?:has|have) this folder as its working folder \(running, resting, closed or archived agents all count\)\.$/,
    (n) =>
      `${n} agent đang dùng thư mục này làm thư mục làm việc (agent đang chạy, đang nghỉ, đã đóng hay đã lưu trữ đều được tính).`,
  ],
  [
    /^(.+) could not be read, so what is inside it is not known\.$/,
    (p) => `Không đọc được ${p} nên không biết bên trong có gì.`,
  ],
  [
    /^There is a repository inside this folder, at (.+)\.$/,
    (p) => `Có một kho mã bên trong thư mục này, tại ${p}.`,
  ],
  [/^(.+) The worktree is left alone\.$/, (f) => `${translatePattern(f)} Worktree được để nguyên.`],
  [
    /^The removal was interrupted and may be partial\. (.+) Check again\.$/,
    (s) =>
      `Việc xóa bị gián đoạn và có thể mới xong một phần. ${translatePattern(s)} Hãy kiểm tra lại.`,
  ],
  [
    /^Unable to branch(?:: ([\s\S]*))?$/,
    (why) => `Không thể rẽ nhánh${why === undefined ? "" : `: ${reasonOf(why)}`}`,
  ],
  // A failure reads "Unable to <the button>: <why>". The why is the host's own, as it said it,
  // unless it is a line the office wrote itself.
  [
    /^Unable to ([^:]+?)(?:: ([\s\S]*))?$/,
    (what, why) => `Không thể ${lower(what)}${why === undefined ? "" : `: ${reasonOf(why)}`}`,
  ],
  // A branch's refusals, with the limit as the server counts it.
  [
    /^(\d+) branches are already at work\. Wait for one to finish its first turn\.$/,
    (n) => `${n} nhánh đang làm việc. Hãy đợi một nhánh xong lượt đầu tiên.`,
  ],
  [
    /^(\d+) branches have started in the last hour\. Try again in (\d+) minutes?\.$/,
    (n, m) => `${n} nhánh đã bắt đầu trong một giờ qua. Thử lại sau ${m} phút.`,
  ],
  // A floor of the lift, as the picker reads it out and the page of every host heads it: the
  // host's name is its own.
  [
    /^Floor (\d+) · (.+?)(?:, (offline)|, (\d+) needs? you)?$/,
    (n, host, offline, waiting) =>
      `Tầng ${n} · ${host}${offline ? ", ngoại tuyến" : ""}${waiting ? `, ${waiting} cần bạn` : ""}`,
  ],
  // A host's line on the page of every host: its agents, who waits, and whether it is current.
  [
    /^(No agents|\d+ agents?)((?: · \d+ needs? you)?)((?: · not updating)?)$/,
    (agents, waits, stale) => {
      const waiting = /\d+/.exec(waits)?.[0];
      return `${translatePattern(agents)}${waiting ? ` · ${waiting} cần bạn` : ""}${stale ? " · không cập nhật" : ""}`;
    },
  ],
  [/^Offline: (.+)$/, (names) => `Ngoại tuyến: ${names}`],
  [
    /^The prompt helper was not started: this provider's extra argument "([a-z0-9_-]+)" could undo its limits\.$/,
    (flag) =>
      `Trợ lý prompt chưa được bắt đầu: đối số bổ sung "${flag}" của nhà cung cấp này có thể gỡ bỏ các giới hạn của nó.`,
  ],
  [
    /^Help me write this is off: the Claude provider sets the flag "--([a-z0-9_-]+)"\.$/,
    (flag) => `Tính năng Giúp tôi viết cái này đang tắt: nhà cung cấp Claude đặt cờ "--${flag}".`,
  ],
  [/^Checked at (\d\d:\d\d)$/, (at) => `Đã kiểm tra lúc ${at}`],
  [/^(\d+) of (\d+) checked$/, (done, all) => `Đã kiểm tra ${done}/${all}`],
  [/^(\d+) hosts?$/, (n) => `${n} host`],
  [/^(\d+) hosts? · (\d+) needs? attention$/, (n, bad) => `${n} host · ${bad} cần chú ý`],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the address could not be found, check the host name$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: không tìm thấy địa chỉ, hãy kiểm tra tên máy chủ`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the connection was refused$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: kết nối bị từ chối`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: it did not answer in time$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: không trả lời kịp thời`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the connection was lost$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: mất kết nối`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: there is no network route to it$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: không có đường mạng đến đó`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: its certificate is not trusted$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: chứng chỉ không được tin cậy`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the address is not valid$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: địa chỉ không hợp lệ`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the request failed$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: yêu cầu thất bại`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: it did not answer in 10 seconds$/,
    (who) =>
      `Không thể kết nối đến ${{ "The webhook": "Webhook", "The weather service": "Dịch vụ thời tiết" }[who] ?? who}: không trả lời trong 10 giây`,
  ],
  [
    /^(Jira|Sentry|Telegram) did not answer in (\d+) s$/,
    (who, s) => `${who} không trả lời trong ${s} giây`,
  ],
];

/**
 * A failure's reason: the office's own line through the rules, but not another failure or a long
 * text, which would run the rules again over the rest at every level.
 */
function reasonOf(why: string): string {
  if (why.startsWith("Unable to ") || why.length > 300) return UI_VI[why] ?? why;
  return translateWhole(why);
}

/** The line in Vietnamese when a rule fits it, else the line as it is. */
export function translatePattern(text: string): string {
  const known = UI_VI[text];
  if (known !== undefined) return known;
  const meta = translateMetaLine(text, translateWhole, (name) => `cho ${name}`);
  return meta ?? translateWhole(text);
}

/** A line as one piece: its words, else the first rule that fits it. */
function translateWhole(text: string): string {
  const known = UI_VI[text];
  if (known !== undefined) return known;
  for (const [shape, write] of RULES) {
    const match = shape.exec(text);
    if (match !== null) return write(...match.slice(1));
  }
  return text;
}
