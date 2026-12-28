import { SESSION_NOTES_MAX } from "./session-notes.js";
import { translateMetaLine } from "./ui-meta-line.js";
import { UI_ID } from "./ui-words-id.js";

/**
 * The interface's lines that are put together from data, in Indonesian: an age, a count, a name
 * with a few words around it. Each is the English line's shape and what it becomes; the parts
 * that are data are carried over as they are. A line that fits none stays English.
 *
 * A session's title, a chat message and a post are drawn through the same text, so a rule takes a
 * line only by words no title is likely to end in: none here matches "<anything> failed" or
 * "<anything> team".
 */
type Rule = readonly [RegExp, (...parts: string[]) => string];

/** A label as it reads after "Tidak dapat": its Indonesian, in lower case. */
const lower = (text: string) => {
  const label = translatePattern(`${text.charAt(0).toUpperCase()}${text.slice(1)}`);
  return `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
};

/** A done task's "took 23 min · $0.42": the time through the duration rules, the cost as it is. */
const spent = (time: string, cost: string | undefined) => {
  const days = /^(\d+) d$/.exec(time)?.[1];
  let span = translatePattern(time);
  if (time === "under a minute") span = "kurang dari semenit";
  if (days !== undefined) span = `${days} hr`;
  const price = cost === "under $0.01" ? "kurang dari $0.01" : cost;
  return `memakan ${span}${price === undefined ? "" : ` · ${price}`}`;
};

/** The units of a List row's short time ("4m", "2h", "3d"). */
const SHORT_UNITS: Readonly<Record<string, string>> = { m: "mnt", h: "jam", d: "hr" };

export const RULES: readonly Rule[] = [
  [/^Put back (\d+) files?$/, (n) => `${n} berkas dikembalikan`],
  [
    /^(\d+) (changed since the turn|already as before the turn|outside the repository|inside \.git|ignored by git|left alone as links|in a linked folder|left alone as submodules|could not be written|not reached: git stopped|not reached: an agent began working|not put back yet: undo again to finish|left: a folder with other files is in the way)$/,
    (n, why) => `${n} berkas ${translatePattern(why)}`,
  ],
  [/^(\d+) more$/, (n) => `${n} lagi`],
  [/^(\d\d:\d\d) · (\d+) files?$/, (time, n) => `${time} · ${n} berkas`],
  [/^(\d+) min ago$/, (n) => `${n} mnt lalu`],
  [/^(\d+) h ago$/, (n) => `${n} jam lalu`],
  // A List row's short ages (list-text.ts): "16m ago", "2h ago", "3d ago".
  [/^(\d+)m ago$/, (n) => `${n} mnt lalu`],
  [/^(\d+)h ago$/, (n) => `${n} jam lalu`],
  [/^(\d+)d ago$/, (n) => `${n} hr lalu`],
  // The Notes tab: when a session's note was last said, and how many of its 12 are used.
  [/^Said (\d+)m ago$/, (n) => `Diucapkan ${n} mnt lalu`],
  [/^Said (\d+)h ago$/, (n) => `Diucapkan ${n} jam lalu`],
  [/^Said (\d+)d ago$/, (n) => `Diucapkan ${n} hari lalu`],
  [new RegExp(`^(\\d+) of ${SESSION_NOTES_MAX}$`), (n) => `${n} dari ${SESSION_NOTES_MAX}`],
  [/^(\d+) min$/, (n) => `${n} mnt`],
  [/^(\d+) h$/, (n) => `${n} jam`],
  [/^(\d+) h (\d+) min$/, (h, m) => `${h} jam ${m} mnt`],
  [/^(\d+) d (\d+) h$/, (d, h) => `${d} hr ${h} jam`],
  [
    /^took (under a minute|\d+ min|\d+ h(?: \d+ min)?|\d+ d(?: \d+ h)?)(?: · (\$\d+\.\d\d|under \$0\.01))?$/,
    spent,
  ],
  [/^Idle for (.+)$/, (time) => `Menganggur selama ${translatePattern(time)}`],
  // A plan's answer as Paseo labels it for Claude: "Implement with Accept Edits".
  [/^Implement with (.+)$/, (mode) => `Terapkan dengan ${mode}`],
  // An agent's step by its tool's name, as describeActivity (server/activity.ts) writes it.
  [/^Running ([A-Za-z0-9_.:-]{1,60})$/, (tool) => `Menjalankan ${tool}`],
  [/^Ran ([A-Za-z0-9_.:-]{1,60})$/, (tool) => `Sudah menjalankan ${tool}`],
  // A waiting row's time, before the longer waits below: "Waiting <1m", "Waiting 4m".
  [/^Waiting <1m$/, () => "Menunggu <1 mnt"],
  [/^Waiting (\d+)([mhd])$/, (n, unit) => `Menunggu ${n} ${SHORT_UNITS[unit]}`],
  [/^Waiting (\d.*)$/, (time) => `Menunggu ${translatePattern(time)}`],
  [/^Waiting on (\d+) sub-agents?$/, (n) => `Menunggu ${n} sub-agen`],
  [/^Sub-agent of (.+)$/, (name) => `Sub-agen dari ${name}`],
  [/^Context (\d+)%$/, (n) => `Konteks ${n}%`],
  [/^context (\d+)%$/, (n) => `konteks ${n}%`],
  [/^Fullest context (\d+)%$/, (n) => `Konteks terpenuh ${n}%`],
  [/^(\d+) contexts nearly full$/, (n) => `${n} konteks hampir penuh`],
  [/^Memory (\d+)%$/, (n) => `Memori ${n}%`],
  // The Host card's verdict: why the host is slow, and what to do about it.
  [/^Memory is (\d+)% full$/, (n) => `Memori terisi ${n}%`],
  [/^Swap in use: (.+)$/, (size) => `Swap terpakai: ${size}`],
  [/^Disk almost full: (.+) free$/, (size) => `Disk hampir penuh: sisa ${size}`],
  [/^CPU is at (\d+)%$/, (n) => `CPU di ${n}%`],
  [
    /^(\d+) idle sessions? holds? (.+): clean up$/,
    (n, size) => `${n} sesi menganggur memakai ${size}: bersihkan`,
  ],
  [/^All sessions · (\d+)$/, (n) => `Semua sesi · ${n}`],
  // A heading's name as it is read out, with its count: "To do, 3". Needs you's is its own
  // shape, below.
  [
    /^(Backlog|To do|In progress|Waiting|Done|Notes), (\d+)$/,
    (title, n) => `${translatePattern(title)}, ${n}`,
  ],
  [/^Show all (\d+)$/, (n) => `Tampilkan semua ${n}`],
  [/^(\d+)\/(\d+) tasks$/, (done, all) => `${done}/${all} tugas`],
  [/^(\d+) open$/, (n) => `${n} terbuka`],
  [/^(\d+) open · a check failed$/, (n) => `${n} terbuka · satu pemeriksaan gagal`],
  [/^(.+) · (\d+) more open$/, (line, n) => `${line} · ${n} lagi terbuka`],
  [/^(\d+) agents?$/, (n) => `${n} agen`],
  [/^(\d+) members$/, (n) => `${n} anggota`],
  [/^(\d+) lines$/, (n) => `${n} baris`],
  [/^(\d+) problems$/, (n) => `${n} masalah`],
  [/^(\d+) waiting$/, (n) => `${n} menunggu`],
  [/^(\d+) running$/, (n) => `${n} berjalan`],
  [/^(\d+) failing$/, (n) => `${n} gagal`],
  [/^(\d+) claimed$/, (n) => `${n} diambil`],
  [/^(\d+) to review$/, (n) => `${n} untuk ditinjau`],
  [/^(\d+) needs? you$/, (n) => `${n} butuh Anda`],
  [/^(\d+) stalled$/, (n) => `${n} macet`],
  [/^(\d+) merged$/, (n) => `${n} digabung`],
  [
    /^(\d+ (?:needs? you|stalled|merged)(?: · \d+ (?:stalled|merged))+)$/,
    (parts) => parts.split(" · ").map(translatePattern).join(" · "),
  ],
  [
    /^(.+)'s pull request is merged(?:: (.+))?$/,
    (name, pullRequest) =>
      `Pull request milik ${name} telah digabung${pullRequest === undefined ? "" : `: ${pullRequest}`}`,
  ],
  [/^(\d+) tool steps$/, (n) => `${n} langkah alat`],
  [/^(\d+) cores?$/, (n) => `${n} inti`],
  [/^Task · claimed by (.+)$/, (name) => `Tugas · diambil oleh ${name}`],
  [/^Task · open$/, () => "Tugas · terbuka"],
  [/^Task · claimed$/, () => "Tugas · diambil"],
  [/^Task · done$/, () => "Tugas · selesai"],
  [/^claimed by (.+)$/, (name) => `diambil oleh ${name}`],
  [/^Done by (.+)$/, (name) => `Diselesaikan oleh ${name}`],
  [/^(.+) is stuck in a loop$/, (name) => `${name} terjebak dalam perulangan`],
  [/^(.+) stopped on an error$/, (name) => `${name} berhenti karena galat`],
  [/^(.+) is idle$/, (name) => `${name} menganggur`],
  [/^(.+) is at home$/, (name) => `${name} ada di rumah`],
  [/^(.+) waits for your answer$/, (name) => `${name} menunggu jawaban Anda`],
  [/^Needs permission: (.+)$/, (what) => `Butuh izin: ${what}`],
  [/^Replay · (.+)$/, (rest) => `Putar ulang · ${rest}`],
  [/^Yesterday (.+)$/, (time) => `Kemarin ${time}`],
  [/^Today's entry written at (.+)$/, (time) => `Catatan hari ini ditulis pukul ${time}`],
  [/^Agent ([0-9a-f]{8})$/, (id) => `Agen ${id}`],
  [/^Delete (\d+) finished to-dos\?$/, (n) => `Hapus ${n} tugas yang selesai?`],
  [/^Ask (\d+) agents for an update$/, (n) => `Minta kabar dari ${n} agen`],
  [/^Clean up all (\d+)$/, (n) => `Bersihkan semua ${n}`],
  [/^Show (\d+) skills$/, (n) => `Tampilkan ${n} skill`],
  [/^(.+) is typing…$/, (name) => `${name} sedang mengetik…`],
  [/^(.+) and (.+) are typing…$/, (a, b) => `${a} dan ${b} sedang mengetik…`],
  [/^(\d+) process(?:es)? · resident memory$/, (n) => `${n} proses · memori resident`],
  [/^([\d.]+ ?[KMGT]?B) free$/, (size) => `${size} kosong`],
  [/^(\d[\d hdmin]*) at work$/, (time) => `${translatePattern(time)} bekerja`],
  [/^(\d+) calls$/, (n) => `${n} panggilan`],
  [/^(.+) does not report its context$/, (name) => `${name} tidak melaporkan konteksnya`],
  [
    /^(.+) has no mode "(.+)": the writer starts in (.+)\.$/,
    (provider, mode, used) =>
      `${provider} tidak punya mode "${mode}": penulis mulai dalam ${used}.`,
  ],
  [
    /^(.+) writes it and answers on the team's board\.$/,
    (name) => `${name} menulisnya dan menjawab di papan tim.`,
  ],
  [/^(\d+) agents? left something running$/, (n) => `${n} agen meninggalkan sesuatu yang berjalan`],
  [
    /^(\d+) skills? on this host, (\d+) in the teams' workspaces\.$/,
    (host, teams) => `${host} skill di host ini, ${teams} di workspace tim.`,
  ],
  [/^(\d+) lines, read at (.+)$/, (n, time) => `${n} baris, dibaca pukul ${time}`],
  [/^(.+); sub-agents: (.+)$/, (lead, subs) => `${lead}; sub-agen: ${subs}`],
  [/^(.+) agents are at a skill now\.$/, (who) => `${who} agen sedang memakai skill.`],
  [/^(.+) is at a skill now\.$/, (who) => `${who} sedang memakai skill.`],
  [
    /^(.+) connection from the host's environment; a saved one replaces it$/,
    (name) => `Koneksi ${name} dari environment host; koneksi tersimpan akan menggantikannya`,
  ],
  [/^(.+) connection saved on this host$/, (name) => `Koneksi ${name} tersimpan di host ini`],
  [/^No (.+) connection on this host$/, (name) => `Belum ada koneksi ${name} di host ini`],
  [
    /^(\d+) open, none waiting for a review$/,
    (n) => `${n} terbuka, tidak ada yang menunggu tinjauan`,
  ],
  [/^(\d+) open, (\d+) to review$/, (n, m) => `${n} terbuka, ${m} untuk ditinjau`],
  [/^(.+) has conflicts$/, (ref) => `${ref} memiliki konflik`],
  [
    /^(.+) is idle and gets the request on the team's board\.$/,
    (name) => `${name} sedang menganggur dan menerima permintaan di papan tim.`,
  ],
  [/^(.+): show less$/, (name) => `${name}: tampilkan lebih sedikit`],
  [/^(.+): show all of what it is for$/, (name) => `${name}: tampilkan seluruh kegunaannya`],
  [/^(.+) is still starting\.$/, (name) => `${name} masih memulai.`],
  [/^Starts in (.+)\.$/, (place) => `Mulai di ${place}.`],
  [/^(\d+) more lines? in the session$/, (n) => `${n} baris lagi di sesi`],
  [
    /^Prompt cache still warm for about (\d+) min \(estimated\)$/,
    (n) => `Cache prompt masih aktif selama sekitar ${n} menit (perkiraan)`,
  ],
  [
    /^Prompt cache gone cold: the next message re-reads about (.+) tokens \(estimated\)$/,
    (tokens) =>
      `Cache prompt sudah kedaluwarsa: pesan berikutnya membaca ulang sekitar ${tokens} token (perkiraan)`,
  ],
  [
    /^Prompt cache cold in about (\d+) min \(estimated\)$/,
    (n) => `Cache prompt kedaluwarsa sekitar ${n} menit lagi (perkiraan)`,
  ],
  // The kept settings' offer (client/kept-settings.tsx). The line with a count comes first:
  // the shape without one fits it too.
  [
    /^The office kept the settings of (.+)\. (\d+) of them (?:are back at their defaults|is back at its default) here\.$/,
    (when, n) =>
      `Kantor menyimpan pengaturan per ${when}. ${n} di antaranya kembali ke bawaan di sini.`,
  ],
  [
    /^The office kept the settings of (.+)\.$/,
    (when) => `Kantor menyimpan pengaturan per ${when}.`,
  ],
  [
    /^The settings are back, except (\d+) this version no longer accepts: (.+)\.$/,
    (n, names) =>
      `Pengaturan sudah kembali, kecuali ${n} yang tidak lagi diterima versi ini: ${names}.`,
  ],
  [
    /^(.+): (.+) in the last 30 minutes$/,
    (title, range) => `${title}: ${range} dalam 30 menit terakhir`,
  ],
  [/^(\d+) people on the floor$/, (n) => `${n} orang di lantai`],
  [/^(\d+) times the clock$/, (n) => `${n} kali kecepatan jam`],
  [
    /^1 agent has no desk on this floor\. The list shows everyone\.$/,
    () => "1 agen tidak punya meja di lantai ini. Daftar menampilkan semuanya.",
  ],
  [
    /^(\d+) agents have no desk on this floor\. The list shows everyone\.$/,
    (n) => `${n} agen tidak punya meja di lantai ini. Daftar menampilkan semuanya.`,
  ],
  [
    /^1, 5 and 15 min · (\d+) CPUs available to Paseo$/,
    (n) => `1, 5, dan 15 mnt · ${n} CPU tersedia untuk Paseo`,
  ],
  [
    /^Asked (\d+) agents?\. Each answers on its team's board, and its note shows here\.$/,
    (n) =>
      `${n} agen ditanya. Masing-masing menjawab di papan timnya, dan catatannya tampil di sini.`,
  ],
  [/^Stack: (\d+) of (\d+)$/, (n, m) => `Tumpukan: ${n} dari ${m}`],
  [/^(\d+) more lines?$/, (n) => `${n} baris lagi`],
  [/^Changes requested on (.+)$/, (ref) => `Perubahan diminta pada ${ref}`],
  [/^Checks fail on (.+)$/, (ref) => `Pemeriksaan gagal pada ${ref}`],
  [/^Context (\d+)% full, (.+)$/, (n, rest) => `Konteks ${n}% penuh, ${translatePattern(rest)}`],
  [/^(.+) of (.+) tokens$/, (used, max) => `${used} dari ${max} token`],
  [/^Details read at (.+)$/, (time) => `Detail dibaca pukul ${time}`],
  [
    /^Host resources\. Plan limit: (.+)$/,
    (plan) => `Sumber daya host. Batas paket: ${translatePattern(plan)}`,
  ],
  [
    /^Last answer (.+): (.+)\.$/,
    (age, what) => `Jawaban terakhir ${translatePattern(age)}: ${what}.`,
  ],
  [/^Log of (.+)$/, (name) => `Log ${name}`],
  [/^Needs you, (\d+)$/, (n) => `Butuh Anda, ${n}`],
  [/^Needs you: ([\s\S]+)$/, (reason) => `Butuh Anda: ${reason}`],
  // A blocked task on the Tasks card: its holder, then what it asked for.
  [/^(.+?) needs: ([\s\S]+)$/, (name, reason) => `${name} butuh: ${reason}`],
  [
    /^No idle agent, so nobody can be asked, in (.+)\.$/,
    (teams) => `Tidak ada agen yang menganggur, jadi tidak ada yang bisa diminta, di ${teams}.`,
  ],
  [/^No output yet, read at (.+)$/, (time) => `Belum ada keluaran, dibaca pukul ${time}`],
  [
    /^Out of (Account Switcher|GitHub Copilot|Kiro CLI|OpenCode Go|Z\.ai|[A-Z][A-Za-z]+)$/,
    (name) => `${name} habis`,
  ],
  [
    /^(Account Switcher|GitHub Copilot|Kiro CLI|OpenCode Go|Z\.ai|[A-Z][A-Za-z]+): (\d+) of (\d+) out$/,
    (name, out, of) => `${name}: ${out} dari ${of} habis`,
  ],
  // The closest limit, then the pace of its own window: the time alone.
  [/^(.+?) · out by (.+)$/, (note, time) => `${translatePattern(note)} · habis pada ${time}`],
  [
    /^(.+?) · (.+): out by (.+)$/,
    (note, name, time) => `${translatePattern(note)} · ${name}: habis pada ${time}`,
  ],
  [/^(.+): out by (.+)$/, (name, time) => `${name}: habis pada ${time}`],
  [/^Starting by itself: (.+)$/, (why) => `Memulai sendiri: ${translatePattern(why)}`],
  [
    /^waiting, (.+)'s (.+) is at (\d+)% \(starts under (\d+)%\)$/,
    (provider, window, used, under) =>
      `menunggu, ${window} milik ${provider} sudah ${used}% (mulai di bawah ${under}%)`,
  ],
  [
    /^waiting, a limit of the plan is too high \(starts under (\d+)%\)$/,
    (under) => `menunggu, batas paket terlalu tinggi (mulai di bawah ${under}%)`,
  ],
  [
    /^waiting, (\d+) tasks? (?:is|are) in progress or to do \(at most (\d+)\)$/,
    (n, most) =>
      `menunggu, ${n} tugas sedang dikerjakan atau akan dikerjakan (paling banyak ${most})`,
  ],
  [
    /^waiting, enough tasks are in progress or to do \(at most (\d+)\)$/,
    (most) =>
      `menunggu, terlalu banyak tugas sedang dikerjakan atau akan dikerjakan (paling banyak ${most})`,
  ],
  [
    /^done for today, (\d+) started \(at most (\d+) a day\)$/,
    (n, most) => `selesai untuk hari ini, ${n} dimulai (paling banyak ${most} sehari)`,
  ],
  [/^resets in (.+)$/, (time) => `direset dalam ${translatePattern(time)}`],
  [
    /^Owed from (.+?(?:[\u0E00-\u0E7F]\.(?= )|(?=\. )))\.? (.+)$/,
    (day, state) => `Terutang sejak ${day}. ${translatePattern(state)}`,
  ],
  [/^The conversation cannot be read: (.+)$/, (why) => `Percakapan tidak dapat dibaca: ${why}`],
  [/^The report cannot be read: (.+)$/, (why) => `Laporan tidak dapat dibaca: ${why}`],
  [/^The vault cannot be searched: (.+)$/, (why) => `Brankas tidak dapat dicari: ${why}`],
  [/^The writer could not start: (.+)$/, (why) => `Penulis tidak dapat dimulai: ${why}`],
  [
    /^The writer's modes cannot be listed: (.+)$/,
    (why) => `Mode penulis tidak dapat didaftar: ${why}`,
  ],
  [/^The host has no folder for (.+)\.$/, (teams) => `Host tidak punya folder untuk ${teams}.`],
  [
    /^The newest (\d+), read at (.+)\. The terminal has (\d+) more above\.$/,
    (n, time, more) =>
      `${n} terbaru, dibaca pukul ${time}. Terminal punya ${more} lagi di atasnya.`,
  ],
  [/^This message has (\d+) tasks\.$/, (n) => `Pesan ini berisi ${n} tugas.`],
  [
    /^Unable to clean up (\d+) of (\d+)\. The first reason: (.+)$/,
    (failed, all, why) =>
      `Tidak dapat membersihkan ${failed} dari ${all}. Alasan pertama: ${reasonOf(why)}`,
  ],
  [/^What a skill of (.+) should teach$/, (team) => `Apa yang perlu diajarkan skill untuk ${team}`],
  [/^Your answer to (.+)$/, (header) => `Jawaban Anda untuk ${header}`],
  [/^ended with an error \(exit (\d+)\)$/, (code) => `berakhir dengan galat (exit ${code})`],
  [/^from lobby task (.+)$/, (id) => `dari tugas lobi ${id}`],
  [/^on (.+)'s board$/, (name) => `di papan ${name}`],
  [/^Team (.+)$/, (name) => `Tim ${name}`],
  [/^for team (.+)$/, (name) => `untuk tim ${name}`],
  [
    /^Hand (p\d+) over to an agent of another provider\? (.+) loses it, and a note says where it was left\.$/,
    (id, name) =>
      `Serahkan ${id} ke agen dari penyedia lain? ${name} kehilangannya, dan sebuah catatan menyebutkan di mana tugas ditinggalkan.`,
  ],
  [/^not for (.+)$/, (name) => `bukan untuk ${name}`],
  [/^(\d+) teammates?$/, (n) => `${n} anggota tim`],
  [
    /^(.+) text could not be loaded; the scene is in English$/,
    (language) => `Teks ${language} tidak dapat dimuat; adegan dalam bahasa Inggris`,
  ],
  [/^The host sent no (.+) text$/, (language) => `Host tidak mengirim teks ${language}`],
  [/^Started (.+)$/, (title) => `Memulai ${title}`],
  [/^Waiting on (p\d+(?:, p\d+)*)$/, (ids) => `Menunggu ${ids}`],
  [/^After (p\d+(?:, p\d+)*)$/, (ids) => `Setelah ${ids}`],
  [/^Save the (.+) setting$/, (name) => `Simpan pengaturan ${translatePattern(name)}`],
  [/^Start an agent to analyze (.+)$/, (key) => `Mulai agen untuk menganalisis ${key}`],
  [/^Add (.+) to the lobby board$/, (key) => `Tambahkan ${key} ke papan lobi`],
  [/^Duty (\d+) time$/, (n) => `Waktu piket ${n}`],
  [
    /^For the 3D view\. Company floor has (\d+) desks, Cozy room (\d+), and Headquarters (\d+)\. Headquarters may draw more slowly on a phone\. Changing it starts the 3D view again\.$/,
    (pro, cozy, hq) =>
      `Untuk tampilan 3D. Lantai perusahaan punya ${pro} meja, Ruang nyaman ${cozy}, dan Kantor pusat ${hq}. Kantor pusat mungkin lebih lambat digambar di ponsel. Mengubahnya memulai ulang tampilan 3D.`,
  ],
  [
    /^Your notes on the 3D whiteboard, with ; between them\. Up to (\d+), (\d+) characters each\.$/,
    (most, each) =>
      `Catatan Anda di papan tulis 3D, dipisahkan dengan ;. Maksimal ${most}, masing-masing ${each} karakter.`,
  ],
  [
    /^An address that answers in open-meteo's shape, for example (\S+)\. https, or http on the host itself\. The host reads it every 15 minutes while an office is open\.$/,
    (example) =>
      `Alamat yang menjawab dalam format open-meteo, misalnya ${example}. https, atau http di host itu sendiri. Host membacanya tiap 15 menit selama kantor terbuka.`,
  ],
  // The intake's status line, and the chip that opens a task's ticket.
  [
    /^Last read (\d{2}:\d{2}): (\d+) imported$/,
    (time, n) => `Terakhir dibaca ${time}: ${n} diimpor`,
  ],
  [
    /^Last read (\d{2}:\d{2}): nothing new$/,
    (time) => `Terakhir dibaca ${time}: tidak ada yang baru`,
  ],
  [
    /^GitHub: last read (\d{2}:\d{2}): (\d+) imported$/,
    (time, n) => `GitHub: terakhir dibaca ${time}: ${n} diimpor`,
  ],
  [
    /^GitHub: last read (\d{2}:\d{2}): nothing new$/,
    (time) => `GitHub: terakhir dibaca ${time}: tidak ada yang baru`,
  ],
  [
    /^Line (\d+): "(.+)" is not owner\/repo$/,
    (n, entry) => `Baris ${n}: "${entry}" bukan owner/repo`,
  ],
  [/^Line (\d+): "(.+)" is there twice$/, (n, entry) => `Baris ${n}: "${entry}" muncul dua kali`],
  [
    /^(\S+): the first 20 matches are already imported: narrow the search$/,
    (repo) => `${repo}: 20 hasil pertama sudah diimpor: persempit pencarian`,
  ],
  [
    /^(\S+) is no longer read: not commented$/,
    (repo) => `${repo} tidak lagi dibaca: tidak dikomentari`,
  ],
  [/^Open (\S+) in Jira$/, (key) => `Buka ${key} di Jira`],
  [/^Open (\S+) on GitHub$/, (key) => `Buka ${key} di GitHub`],
  [
    /^Line (\d+): "(.+)" is not a Telegram user id$/,
    (n, entry) => `Baris ${n}: "${entry}" bukan ID pengguna Telegram`,
  ],
  [
    /^Connected as @(\S+)\. A message was sent to the chat\.$/,
    (bot) => `Terhubung sebagai @${bot}. Pesan telah dikirim ke chat.`,
  ],
  [/^Messages from others ignored: (\d+)$/, (n) => `Pesan dari orang lain diabaikan: ${n}`],
  // The refusals of the forgotten-work rows: the counts and paths are the host's, the words ours.
  [
    /^(\d+) files? (?:is|are) not committed\. Commit or discard them first\.$/,
    (n) => `${n} berkas belum di-commit. Commit atau buang dulu.`,
  ],
  [
    /^(\d+) commits? (?:is|are) on no remote\. Push them first\.$/,
    (n) => `${n} commit belum ada di remote mana pun. Push dulu.`,
  ],
  [
    /^The repository has (\d+) (?:stash|stashes)\. Apply or drop them first\.$/,
    (n) => `Repositori memiliki ${n} stash. Terapkan atau buang dulu.`,
  ],
  [
    /^(\d+) agents? (?:has|have) this folder as its working folder \(running, resting, closed or archived agents all count\)\.$/,
    (n) =>
      `${n} agen memakai folder ini sebagai folder kerjanya (agen yang berjalan, beristirahat, tertutup, atau diarsipkan semuanya dihitung).`,
  ],
  [
    /^(.+) could not be read, so what is inside it is not known\.$/,
    (p) => `${p} tidak dapat dibaca, jadi isinya tidak diketahui.`,
  ],
  [
    /^There is a repository inside this folder, at (.+)\.$/,
    (p) => `Ada repositori di dalam folder ini, di ${p}.`,
  ],
  [/^(.+) The worktree is left alone\.$/, (f) => `${translatePattern(f)} Worktree dibiarkan.`],
  [
    /^The removal was interrupted and may be partial\. (.+) Check again\.$/,
    (s) => `Penghapusan terhenti dan mungkin sebagian. ${translatePattern(s)} Periksa lagi.`,
  ],
  [
    /^Unable to branch(?:: ([\s\S]*))?$/,
    (why) => `Tidak dapat bercabang${why === undefined ? "" : `: ${reasonOf(why)}`}`,
  ],
  // A failure reads "Unable to <the button>: <why>". The why is the host's own, as it said it,
  // unless it is a line the office wrote itself.
  [
    /^Unable to ([^:]+?)(?:: ([\s\S]*))?$/,
    (what, why) => `Tidak dapat ${lower(what)}${why === undefined ? "" : `: ${reasonOf(why)}`}`,
  ],
  // A branch's refusals, with the limit as the server counts it.
  [
    /^(\d+) branches are already at work\. Wait for one to finish its first turn\.$/,
    (n) => `${n} cabang sedang bekerja. Tunggu salah satunya menyelesaikan giliran pertamanya.`,
  ],
  [
    /^(\d+) branches have started in the last hour\. Try again in (\d+) minutes?\.$/,
    (n, m) => `${n} cabang telah dimulai dalam satu jam terakhir. Coba lagi dalam ${m} menit.`,
  ],
  // A floor of the lift, as the picker reads it out and the page of every host heads it: the
  // host's name is its own.
  [
    /^Floor (\d+) · (.+?)(?:, (offline)|, (\d+) needs? you)?$/,
    (n, host, offline, waiting) =>
      `Lantai ${n} · ${host}${offline ? ", luring" : ""}${waiting ? `, ${waiting} butuh Anda` : ""}`,
  ],
  // A host's line on the page of every host: its agents, who waits, and whether it is current.
  [
    /^(No agents|\d+ agents?)((?: · \d+ needs? you)?)((?: · not updating)?)$/,
    (agents, waits, stale) => {
      const waiting = /\d+/.exec(waits)?.[0];
      return `${translatePattern(agents)}${waiting ? ` · ${waiting} butuh Anda` : ""}${stale ? " · tidak diperbarui" : ""}`;
    },
  ],
  [/^Offline: (.+)$/, (names) => `Luring: ${names}`],
  [
    /^The prompt helper was not started: this provider's extra argument "([a-z0-9_-]+)" could undo its limits\.$/,
    (flag) =>
      `Pembantu prompt tidak dimulai: argumen tambahan "${flag}" pada provider ini dapat membatalkan batasannya.`,
  ],
  [
    /^Help me write this is off: the Claude provider sets the flag "--([a-z0-9_-]+)"\.$/,
    (flag) => `Bantu saya menulis ini mati: provider Claude menyetel flag "--${flag}".`,
  ],
  [/^Checked at (\d\d:\d\d)$/, (at) => `Diperiksa pukul ${at}`],
  [/^(\d+) of (\d+) checked$/, (done, all) => `${done} dari ${all} sudah diperiksa`],
  [/^(\d+) hosts?$/, (n) => `${n} host`],
  [/^(\d+) hosts? · (\d+) needs? attention$/, (n, bad) => `${n} host · ${bad} perlu perhatian`],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the address could not be found, check the host name$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: alamat tidak ditemukan, periksa nama host`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the connection was refused$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: koneksi ditolak`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: it did not answer in time$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: tidak menjawab pada waktunya`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the connection was lost$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: koneksi terputus`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: there is no network route to it$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: tidak ada rute jaringan ke sana`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: its certificate is not trusted$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: sertifikatnya tidak dipercaya`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the address is not valid$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: alamat tidak valid`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: the request failed$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: permintaan gagal`,
  ],
  [
    /^(Jira|Sentry|Telegram|The webhook|The weather service) could not be reached: it did not answer in 10 seconds$/,
    (who) =>
      `${{ "The webhook": "Webhook", "The weather service": "Layanan cuaca" }[who] ?? who} tidak dapat dihubungi: tidak menjawab dalam 10 detik`,
  ],
  [
    /^(Jira|Sentry|Telegram) did not answer in (\d+) s$/,
    (who, s) => `${who} tidak menjawab dalam ${s} dtk`,
  ],
];

/**
 * A failure's reason: the office's own line through the rules, but not another failure or a long
 * text, which would run the rules again over the rest at every level.
 */
function reasonOf(why: string): string {
  if (why.startsWith("Unable to ") || why.length > 300) return UI_ID[why] ?? why;
  return translateWhole(why);
}

/** The line in Indonesian when a rule fits it, else the line as it is. */
export function translatePattern(text: string): string {
  const known = UI_ID[text];
  if (known !== undefined) return known;
  const meta = translateMetaLine(text, translateWhole, (name) => `untuk ${name}`);
  return meta ?? translateWhole(text);
}

/** A line as one piece: its words, else the first rule that fits it. */
function translateWhole(text: string): string {
  const known = UI_ID[text];
  if (known !== undefined) return known;
  for (const [shape, write] of RULES) {
    const match = shape.exec(text);
    if (match !== null) return write(...match.slice(1));
  }
  return text;
}
