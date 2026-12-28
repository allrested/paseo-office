import { expect, test } from "vitest";
import { translatePattern } from "./ui-patterns-id.js";

test("lines built from data keep their data and take Indonesian words", () => {
  const lines: [string, string][] = [
    [
      "Prompt cache still warm for about 42 min (estimated)",
      "Cache prompt masih aktif selama sekitar 42 menit (perkiraan)",
    ],
    [
      "Prompt cache gone cold: the next message re-reads about 120k tokens (estimated)",
      "Cache prompt sudah kedaluwarsa: pesan berikutnya membaca ulang sekitar 120k token (perkiraan)",
    ],
    [
      "Prompt cache cold in about 4 min (estimated)",
      "Cache prompt kedaluwarsa sekitar 4 menit lagi (perkiraan)",
    ],
    ["2 more lines in the session", "2 baris lagi di sesi"],
    ["1 more line in the session", "1 baris lagi di sesi"],
    ["Starts in Shop / checkout.", "Mulai di Shop / checkout."],
    ["12 min ago", "12 mnt lalu"],
    [
      "acme/web: the first 20 matches are already imported: narrow the search",
      "acme/web: 20 hasil pertama sudah diimpor: persempit pencarian",
    ],
    ["acme/web is no longer read: not commented", "acme/web tidak lagi dibaca: tidak dikomentari"],
    ["GitHub: last read 12:40: 2 imported", "GitHub: terakhir dibaca 12:40: 2 diimpor"],
    ['Line 2: "-evil/x" is not owner/repo', 'Baris 2: "-evil/x" bukan owner/repo'],
    ['Line 2: "0123" is not a Telegram user id', 'Baris 2: "0123" bukan ID pengguna Telegram'],
    [
      "Connected as @office_bot. A message was sent to the chat.",
      "Terhubung sebagai @office_bot. Pesan telah dikirim ke chat.",
    ],
    ["Messages from others ignored: 3", "Pesan dari orang lain diabaikan: 3"],
    ["3 h ago", "3 jam lalu"],
    ["Said 12m ago", "Diucapkan 12 mnt lalu"],
    ["16m ago", "16 mnt lalu"],
    ["2h ago", "2 jam lalu"],
    ["3d ago", "3 hr lalu"],
    ["Running Bash", "Menjalankan Bash"],
    ["Ran mcp__paseo__office_post", "Sudah menjalankan mcp__paseo__office_post"],
    ["Implement with Accept Edits", "Terapkan dengan Accept Edits"],
    ["Waiting <1m", "Menunggu <1 mnt"],
    ["Waiting 4m", "Menunggu 4 mnt"],
    ["Waiting 2h", "Menunggu 2 jam"],
    ["Waiting 3d", "Menunggu 3 hr"],
    ["just now", "baru saja"],
    ["2 h 5 min", "2 jam 5 mnt"],
    ["Idle for 45 min", "Menganggur selama 45 mnt"],
    ["Waiting on 2 sub-agents", "Menunggu 2 sub-agen"],
    ["Sub-agent of Builder", "Sub-agen dari Builder"],
    ["Context 28%", "Konteks 28%"],
    ["All sessions · 8", "Semua sesi · 8"],
    ["To do, 3", "Akan dikerjakan, 3"],
    ["In progress, 1", "Sedang dikerjakan, 1"],
    ["Done, 0", "Selesai, 0"],
    ["Notes, 2", "Catatan, 2"],
    ["Needs you, 1", "Butuh Anda, 1"],
    ["Waiting, 4", "Menunggu, 4"],
    ["Backlog, 3", "Antrean, 3"],
    ["Show all 12", "Tampilkan semua 12"],
    ["3 of 12", "3 dari 12"],
    ["1 needs you", "1 butuh Anda"],
    ["2 need you · 1 stalled", "2 butuh Anda · 1 macet"],
    ["Builder is idle", "Builder menganggur"],
    ["Builder is at home", "Builder ada di rumah"],
    ["1 merged", "1 digabung"],
    ["1 needs you · 1 stalled · 2 merged", "1 butuh Anda · 1 macet · 2 digabung"],
    ["1 stalled · 1 merged", "1 macet · 1 digabung"],
    ["Builder's pull request is merged", "Pull request milik Builder telah digabung"],
    [
      "Builder's pull request is merged: #42 Fix the ledger total",
      "Pull request milik Builder telah digabung: #42 Fix the ledger total",
    ],
    ["Stack: 2 of 3", "Tumpukan: 2 dari 3"],
    ["4 more lines", "4 baris lagi"],
    ["1 more line", "1 baris lagi"],
    ["3 need you", "3 butuh Anda"],
    ["Needs you: Which region?", "Butuh Anda: Which region?"],
    ["Builder needs: Which region?", "Builder butuh: Which region?"],
    ["3/7 tasks", "3/7 tugas"],
    ["2 open · a check failed", "2 terbuka · satu pemeriksaan gagal"],
    ["Jira SHOP-12: Checkout fails · 2 more open", "Jira SHOP-12: Checkout fails · 2 lagi terbuka"],
    ["Checkout is stuck in a loop", "Checkout terjebak dalam perulangan"],
    ["Task · claimed by Builder", "Tugas · diambil oleh Builder"],
    ["Team QA-GO", "Tim QA-GO"],
    ["for team QA-GO", "untuk tim QA-GO"],
    [
      "Hand p12 over to an agent of another provider? Builder loses it, and a note says where it was left.",
      "Serahkan p12 ke agen dari penyedia lain? Builder kehilangannya, dan sebuah catatan menyebutkan di mana tugas ditinggalkan.",
    ],
    ["not for Codex", "bukan untuk Codex"],
    ["1 teammate", "1 anggota tim"],
    ["2 teammates", "2 anggota tim"],
    ["Replay · 14:05 · 60×", "Putar ulang · 14:05 · 60×"],
    ["3 h 20 min at work", "3 jam 20 mnt bekerja"],
    ["1.5 GB free", "1.5 GB kosong"],
    ["Put back 1 file", "1 berkas dikembalikan"],
    ["3 changed since the turn", "3 berkas diubah sejak giliran itu"],
    ["1 ignored by git", "1 berkas diabaikan git"],
    [
      "1 left: a folder with other files is in the way",
      "1 berkas dibiarkan: ada folder berisi berkas lain yang menghalangi",
    ],
    ["8 more", "8 lagi"],
    ["13:40 · 5 files", "13:40 · 5 berkas"],
    ["Last read 12:40: 3 imported", "Terakhir dibaca 12:40: 3 diimpor"],
    ["Last read 12:40: nothing new", "Terakhir dibaca 12:40: tidak ada yang baru"],
    ["Open PROJ-12 in Jira", "Buka PROJ-12 di Jira"],
    ["Open acme/x#4 on GitHub", "Buka acme/x#4 di GitHub"],
  ];
  for (const [english, indonesian] of lines) expect(translatePattern(english)).toBe(indonesian);
});

test("a failure reads in Indonesian up to the host's own reason", () => {
  expect(translatePattern("Unable to dismiss: The host is offline")).toBe(
    "Tidak dapat abaikan: The host is offline",
  );
  expect(translatePattern("Unable to send a test: The webhook answered 403")).toBe(
    "Tidak dapat kirim tes: The webhook answered 403",
  );
  expect(translatePattern("Unable to load the office")).toBe("Tidak dapat memuat kantor");
});

test("a failure's reason is in Indonesian too when it is one of the office's own lines", () => {
  expect(translatePattern("Unable to bring them back: The host refused the settings")).toBe(
    "Tidak dapat kembalikan: Host menolak pengaturan itu",
  );
});

test("the offer to bring kept settings back keeps the copy's day and its counts", () => {
  const lines: [string, string][] = [
    [
      "The office kept the settings of 27 Nov 2026, 08:14. 12 of them are back at their defaults here.",
      "Kantor menyimpan pengaturan per 27 Nov 2026, 08:14. 12 di antaranya kembali ke bawaan di sini.",
    ],
    [
      "The office kept the settings of 27 Nov 2026, 08:14. 1 of them is back at its default here.",
      "Kantor menyimpan pengaturan per 27 Nov 2026, 08:14. 1 di antaranya kembali ke bawaan di sini.",
    ],
    [
      "The office kept the settings of 27 Nov 2026, 08:14.",
      "Kantor menyimpan pengaturan per 27 Nov 2026, 08:14.",
    ],
    [
      "The settings are back, except 2 this version no longer accepts: telegramUsers, notifyUrl.",
      "Pengaturan sudah kembali, kecuali 2 yang tidak lagi diterima versi ini: telegramUsers, notifyUrl.",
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

test("the cards' longer lines are in Indonesian too, with their names and numbers kept", () => {
  const lines: [string, string][] = [
    ["claude does not report its context", "claude tidak melaporkan konteksnya"],
    ["2 agents left something running", "2 agen meninggalkan sesuatu yang berjalan"],
    [
      "12 skills on this host, 4 in the teams' workspaces.",
      "12 skill di host ini, 4 di workspace tim.",
    ],
    ["Jira connection saved on this host", "Koneksi Jira tersimpan di host ini"],
    ["No Sentry connection on this host", "Belum ada koneksi Sentry di host ini"],
    ["3 open, 1 to review", "3 terbuka, 1 untuk ditinjau"],
    ["Changes requested on #12", "Perubahan diminta pada #12"],
    ["Checks fail on #12", "Pemeriksaan gagal pada #12"],
    ["Context 91% full, 182k of 200k tokens", "Konteks 91% penuh, 182k dari 200k token"],
    ["Out of Claude", "Claude habis"],
    ["Account Switcher: 1 of 2 out", "Account Switcher: 1 dari 2 habis"],
    ["Out of GitHub Copilot", "GitHub Copilot habis"],
    ["Claude 85% · Codex week: out by Thu 14:00", "Claude 85% · Codex week: habis pada Thu 14:00"],
    ["Claude 5 hours: out by Thu 14:00", "Claude 5 hours: habis pada Thu 14:00"],
    [
      "Host resources. Plan limit: Claude 5 hours: out by Thu 14:00",
      "Sumber daya host. Batas paket: Claude 5 hours: habis pada Thu 14:00",
    ],
    ["Claude 94% · out by 17:51", "Claude 94% · habis pada 17:51"],
    [
      "Claude 85% · Weekly · Fable: out by Thu 14:00",
      "Claude 85% · Weekly · Fable: habis pada Thu 14:00",
    ],
    ["Starting by itself", "Memulai sendiri"],
    [
      "Starting by itself: nothing here is ready to start",
      "Memulai sendiri: belum ada yang siap dimulai di sini",
    ],
    [
      "Starting by itself: waiting, Claude's 5 hours is at 82% (starts under 70%)",
      "Memulai sendiri: menunggu, 5 hours milik Claude sudah 82% (mulai di bawah 70%)",
    ],
    [
      "Starting by itself: waiting, 3 tasks are in progress or to do (at most 3)",
      "Memulai sendiri: menunggu, 3 tugas sedang dikerjakan atau akan dikerjakan (paling banyak 3)",
    ],
    [
      "Starting by itself: done for today, 10 started (at most 10 a day)",
      "Memulai sendiri: selesai untuk hari ini, 10 dimulai (paling banyak 10 sehari)",
    ],
    ["resets in 2 h 5 min", "direset dalam 2 jam 5 mnt"],
    ["120 times the clock", "120 kali kecepatan jam"],
    [
      "3 agents have no desk on this floor. The list shows everyone.",
      "3 agen tidak punya meja di lantai ini. Daftar menampilkan semuanya.",
    ],
    ["Last answer 12 min ago: rain, 14°.", "Jawaban terakhir 12 mnt lalu: rain, 14°."],
    [
      "The writer could not start: no provider is ready",
      "Penulis tidak dapat dimulai: no provider is ready",
    ],
    [
      "Unable to clean up 1 of 3. The first reason: busy",
      "Tidak dapat membersihkan 1 dari 3. Alasan pertama: busy",
    ],
    ["Unable to save the Sound setting: refused", "Tidak dapat simpan pengaturan Suara: refused"],
    ["ended with an error (exit 2)", "berakhir dengan galat (exit 2)"],
    ["Add SHOP-12 to the lobby board", "Tambahkan SHOP-12 ke papan lobi"],
    ["Duty 2 time", "Waktu piket 2"],
  ];
  for (const [english, indonesian] of lines) expect(translatePattern(english)).toBe(indonesian);
});

test("a done task's time and cost line takes the language, its dollar amount as it is", () => {
  const lines: [string, string][] = [
    ["took 23 min · $0.42", "memakan 23 mnt · $0.42"],
    ["took 1 h 5 min", "memakan 1 jam 5 mnt"],
    ["took 2 d", "memakan 2 hr"],
    ["took 1 d 3 h · $12.50", "memakan 1 hr 3 jam · $12.50"],
    ["took under a minute · under $0.01", "memakan kurang dari semenit · kurang dari $0.01"],
  ];
  for (const [english, there] of lines) expect(translatePattern(english)).toBe(there);
  // Only the exact line: a post that starts with the word is left alone.
  expect(translatePattern("took the bus to work")).toBe("took the bus to work");
});

test("a meta line joined with · is translated part by part, whatever follows the claim", () => {
  const lines: [string, string][] = [
    [
      "claimed by Planner · for team QA-GO · not for Codex · on Planner's board",
      "diambil oleh Planner · untuk tim QA-GO · bukan untuk Codex · di papan Planner",
    ],
    [
      "claimed by Planner · for Planner · for team QA-GO · not for Codex",
      "diambil oleh Planner · untuk Planner · untuk tim QA-GO · bukan untuk Codex",
    ],
    [
      "Task · claimed by Planner · You → Planner · for team QA-GO · not for Codex · from lobby task p12",
      "Tugas · diambil oleh Planner · You → Planner · untuk tim QA-GO · bukan untuk Codex · dari tugas lobi p12",
    ],
    ["claimed by Planner · not for Codex", "diambil oleh Planner · bukan untuk Codex"],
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
  ).toBe("12 cabang telah dimulai dalam satu jam terakhir. Coba lagi dalam 7 menit.");
  expect(
    translatePattern("12 branches have started in the last hour. Try again in 1 minute."),
  ).toBe("12 cabang telah dimulai dalam satu jam terakhir. Coba lagi dalam 1 menit.");
  expect(
    translatePattern("5 branches are already at work. Wait for one to finish its first turn."),
  ).toBe("5 cabang sedang bekerja. Tunggu salah satunya menyelesaikan giliran pertamanya.");
  expect(
    translatePattern(
      "Unable to start branch: 3 branches are already at work. Wait for one to finish its first turn.",
    ),
  ).toContain("3 cabang sedang bekerja. Tunggu salah satunya menyelesaikan giliran pertamanya.");
});

test("a reason that is itself a failure is not translated again, however deep it nests", () => {
  const tail = `${"Unable to a: ".repeat(999)}x`;
  const out = translatePattern(`Unable to a: ${tail}`);
  expect(out.endsWith(`: ${tail}`)).toBe(true);
  expect(out.length).toBeLessThan(`Unable to a: ${tail}`.length + 40);
  const long = "y".repeat(301);
  expect(translatePattern(`Unable to start branch: ${long}`).endsWith(`: ${long}`)).toBe(true);
});

test("the Host card's verdict keeps its figures and takes Indonesian words", () => {
  expect(translatePattern("Memory is 93% full")).toBe("Memori terisi 93%");
  expect(translatePattern("Swap in use: 3.0 GB")).toBe("Swap terpakai: 3.0 GB");
  expect(translatePattern("Disk almost full: 4.0 GB free")).toBe("Disk hampir penuh: sisa 4.0 GB");
  expect(translatePattern("CPU is at 96%")).toBe("CPU di 96%");
  expect(translatePattern("3 idle sessions hold 4.1 GB: clean up")).toBe(
    "3 sesi menganggur memakai 4.1 GB: bersihkan",
  );
  expect(translatePattern("1 idle session holds 2.0 GB: clean up")).toBe(
    "1 sesi menganggur memakai 2.0 GB: bersihkan",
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
    'Bantu saya menulis ini mati: provider Claude menyetel flag "--permission-mode".',
  );
  const other = 'Help me write this is off: the Claude provider sets the flag "--x y".';
  expect(translatePattern(other)).toBe(other);
});
