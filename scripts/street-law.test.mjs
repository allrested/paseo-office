// The checkpoint's law follows the office's language (vendor/my-office/src/office/world/backdrops/paseo-street-law.js).
// A law with words of its own must answer every line the checkpoint asks for, or the card would show a key.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "vendor/my-office/src");
const { LAWS, lawOf, lawT } = await import(
  path.join(SRC, "office/world/backdrops/paseo-street-law.js")
);
const { default: world } = await import(path.join(SRC, "i18n/locales/en/world.js"));
const { setLanguage } = await import(path.join(SRC, "i18n/index.js"));
const scene = readFileSync(path.join(SRC, "office/world/backdrops/street-csgt.js"), "utf8");

/** { a: { b: "x" } } as { "a.b": "x" }. */
function flat(tree, prefix = "", out = {}) {
  for (const [key, value] of Object.entries(tree)) {
    if (value !== null && typeof value === "object") flat(value, `${prefix}${key}.`, out);
    else out[`${prefix}${key}`] = value;
  }
  return out;
}

const ENGLISH = flat(world.csgt);
const slots = (line) => [...String(line).matchAll(/\{(\w+)\}/g)].map((found) => found[1]).sort();

// What upstream's card lists and a law with rows of its own replaces.
const UPSTREAM_ROWS = [
  "law.basisText",
  "law.fineText",
  "law.points",
  "law.pts",
  "law.noPts",
  "law.strip",
  "law.held",
  "law.heldText",
  "law.pay",
  "law.payText",
];
// The lines the officer says with the rider's form of address passed in (street-csgt.js's `say` calls).
const SAID_TO = {
  "say.greet": ["who"],
  "say.reason.helmet": ["who", "Who"],
  "say.reason.three": ["who", "Who"],
  "say.reason.phone": ["who", "Who"],
  "say.reason.red": ["who", "Who"],
  "say.reason.alc": ["who", "Who"],
  "say.papers": ["who"],
  "say.blow": ["who"],
  "say.clear": ["who", "mg"],
  "say.positive": ["who", "mg"],
  "say.sign": ["who"],
  "say.pay": ["who"],
  "say.held": ["who"],
  "say.bye": ["who"],
};
const WORDED = Object.entries(LAWS).filter(([, law]) => law.text);
/** A language of each law, to read its lines through `lawT` as the office would. */
const SPOKEN = { indonesia: "id", international: "en" };
/** Runs with the office speaking the law's language, as the scene does from start to end. */
function speaking(name, run) {
  setLanguage(SPOKEN[name], JSON.stringify({ dict: {} }));
  try {
    run();
  } finally {
    setLanguage("en");
  }
}
const KINDS = ["helmet", "three", "phone", "red", "alc1", "alc2", "alc3", "clear"];

test("the law follows the language: Indonesia's for Indonesian, the conventions for English", () => {
  assert.equal(lawOf("id"), "indonesia");
  assert.equal(lawOf("en"), "international");
  assert.equal(lawOf("vi"), "vietnam");
  // Nothing else was asked for Thai: it keeps upstream's.
  assert.equal(lawOf("th"), "vietnam");
  assert.equal(lawOf("xx"), "international");
  assert.deepEqual(LAWS.vietnam, {});
});

test("the checkpoint takes its words, table, names, plates and uniform from the law", () => {
  // Under a name of its own: the card's function has a local `law` (its list of rows).
  assert.match(scene, /import \{ law as lawNow, lawT as tr \} from '\.\/paseo-street-law\.js';/);
  assert.doesNotMatch(scene, /\b(?:const|let|var|function)\s+lawNow\b/);
  assert.doesNotMatch(scene, /OFFENCES\[/);
  for (const part of ["offences", "rows", "ranks", "nameOf", "plate", "bike", "uniform"]) {
    assert.ok(scene.includes(`lawNow().${part}`), part);
  }
});

for (const [name, law] of WORDED) {
  test(`${name}: every line the checkpoint asks for has the law's own words`, () => {
    const own = new Set(UPSTREAM_ROWS.filter((key) => !(key in law.text)));
    const missing = Object.keys(ENGLISH).filter((key) => !(key in law.text) && !own.has(key));
    assert.deepEqual(missing, []);
    // A line upstream has not got is a row of the law's own card, label or text.
    const extra = Object.keys(law.text).filter((key) => !(key in ENGLISH));
    for (const key of extra) assert.match(key, /^law\.\w+$/, key);
  });

  test(`${name}: a line asks for nothing the checkpoint does not pass`, () => {
    for (const [key, line] of Object.entries(law.text)) {
      if (!(key in ENGLISH) || UPSTREAM_ROWS.includes(key)) continue;
      const passed = new Set([...slots(ENGLISH[key]), ...(SAID_TO[key] ?? [])]);
      for (const slot of slots(line)) assert.ok(passed.has(slot), `${key} asks for {${slot}}`);
    }
  });

  test(`${name}: the words carry no em dash and no emoji, which the scene strips from its own`, () => {
    for (const [key, line] of Object.entries(law.text)) {
      assert.doesNotMatch(line, /—|\p{Extended_Pictographic}/u, key);
    }
  });

  test(`${name}: every kind of stop has its rule, and the card's rows are whole sentences`, () => {
    assert.deepEqual(Object.keys(law.offences), KINDS);
    const T = (key, vars) => lawT(`world.csgt.${key}`, vars);
    speaking(name, () => {
      for (const kind of KINDS) {
        const offence = law.offences[kind];
        assert.ok(`short.${kind}` in law.text && `act.${kind}` in law.text, kind);
        if (kind === "clear") {
          assert.equal(offence.fine, null);
          continue;
        }
        assert.ok(offence.fine, `${kind} gets a record`);
        assert.notEqual(offence.law, "");
        assert.notEqual(offence.held, true);
        for (const [label, text] of law.rows(offence, T)) {
          assert.ok(`law.${label}` in law.text, `law.${label}`);
          assert.ok(
            text.length > 0 && !/[{}]/.test(text) && !text.startsWith("world."),
            `${kind} ${label}: ${text}`,
          );
        }
      }
    });
  });

  test(`${name}: an officer, a rider and a plate are made up in the law's shape`, () => {
    assert.ok(law.ranks.length > 0);
    for (const g of ["m", "f"]) assert.match(law.nameOf(g), /^\p{Lu}\p{L}+ \p{Lu}\p{L}+$/u);
    assert.equal(law.bike.length, 2);
    for (const part of ["shirt", "pants", "cap", "band"])
      assert.match(law.uniform[part], /^#[0-9A-F]{6}$/);
  });
}

test("Indonesia: the ceilings of UU 22/2009 as UU 1/2026 left them, in thousands of rupiah, and no floor", () => {
  const { offences, plate, rows } = LAWS.indonesia;
  const ceiling = Object.fromEntries(
    KINDS.filter((kind) => kind !== "clear").map((kind) => [kind, offences[kind].fine]),
  );
  assert.deepEqual(ceiling, {
    helmet: [null, 250],
    three: [null, 250],
    phone: [null, 750],
    red: [null, 500],
    alc1: [null, 750],
    alc2: [null, 750],
    alc3: [null, 750],
  });
  assert.equal(offences.helmet.law, "Pasal 291 ayat (1) jo. Pasal 106 ayat (8)");
  assert.equal(offences.three.law, "Pasal 292 jo. Pasal 106 ayat (9)");
  assert.equal(offences.red.law, "Pasal 287 ayat (2) jo. Pasal 106 ayat (4) huruf c");
  // No alcohol limit in the law: one rule at every reading.
  assert.equal(
    new Set(["alc1", "alc2", "alc3", "phone"].map((kind) => offences[kind].law)).size,
    1,
  );
  setLanguage("id", JSON.stringify({ dict: {} }));
  try {
    const T = (key, vars) => lawT(`world.csgt.${key}`, vars);
    assert.deepEqual(rows(offences.red, T).slice(0, 2), [
      ["basis", "Pasal 287 ayat (2) jo. Pasal 106 ayat (4) huruf c, UU No. 22 Tahun 2009 (LLAJ)"],
      ["fine", "paling banyak Rp500.000"],
    ]);
  } finally {
    setLanguage("en");
  }
  assert.match(plate(), /^[A-Z]{1,2} [1-9]\d{3} [A-Z]{3}$/);
});

test("international: a rule and no amount, and the limit only where alcohol is the offence", () => {
  const { offences, plate, rows } = LAWS.international;
  const T = (key, vars) => lawT(`world.csgt.${key}`, vars);
  assert.deepEqual(
    rows(offences.phone, T).map(([label]) => label),
    ["basis", "fine"],
  );
  assert.deepEqual(
    rows(offences.alc2, T).map(([label]) => label),
    ["basis", "limit", "fine"],
  );
  assert.match(
    rows(offences.phone, T)[0][1],
    /^Article 8\(6\), Convention on Road Traffic \(Vienna, 1968\)$/,
  );
  assert.match(rows(offences.phone, T)[1][1], /^set by each country/);
  // Every staged reading is over the 0.25 mg per litre the words name.
  for (const kind of ["alc1", "alc2", "alc3"]) assert.ok(offences[kind].mg[0] > 0.25, kind);
  assert.match(plate(), /^[A-Z]{2} [1-9]\d{3}$/);
});

test("the words: the law's own for the checkpoint, the dictionary's for the rest and for Vietnam", () => {
  // English, the language the office starts in: the conventions.
  assert.equal(lawT("world.csgt.sign2"), "CHECKPOINT");
  assert.equal(
    lawT("world.csgt.paper.mg", { mg: "0,320" }),
    " (reading: 0.320 mg per litre of breath)",
  );
  assert.equal(lawT("common.close"), "Close");
  setLanguage(
    "id",
    JSON.stringify({
      dict: { world: { csgt: { sign2: "dari kamus" } }, common: { close: "Tutup" } },
    }),
  );
  try {
    assert.equal(lawT("world.csgt.sign2"), "PEMERIKSAAN KENDARAAN");
    assert.equal(
      lawT("world.csgt.paper.mg", { mg: "0,320" }),
      " (hasil tes napas: 0,320 mg per liter)",
    );
    assert.equal(lawT("common.close"), "Tutup");
  } finally {
    setLanguage("en");
  }
  setLanguage("vi", JSON.stringify({ dict: { world: { csgt: { sign2: "ĐANG LÀM NHIỆM VỤ" } } } }));
  try {
    assert.equal(lawT("world.csgt.sign2"), "ĐANG LÀM NHIỆM VỤ");
    // What the Vietnamese dictionary lacks is upstream's English, Vietnam's law still.
    assert.equal(lawT("world.csgt.sign1"), ENGLISH.sign1);
  } finally {
    setLanguage("en");
  }
});

// The card itself, run as the scene runs it: its two functions and the table they read are cut out of street-csgt.js
// (the rest of that file needs the whole street) and given a stand-in for the page's elements.
function cut(from, to) {
  const start = scene.indexOf(from);
  const end = scene.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `${from} ... ${to}`);
  return scene.slice(start, end);
}

function node(tag, cls, text) {
  const self = {
    tag,
    cls,
    text: text ?? "",
    children: [],
    dataset: {},
    hidden: false,
    textContent: "",
    append: (...more) => void self.children.push(...more),
    replaceChildren: () => void (self.children = []),
    setAttribute() {},
    querySelector: (selector) => self.parts?.[selector] ?? null,
  };
  return self;
}

/** Every word a node shows, its own and its children's. */
const words = (shown) =>
  typeof shown === "string"
    ? shown
    : [shown.text, shown.textContent, ...shown.children.map(words)].join("\n");

const { law: lawNow } = await import(path.join(SRC, "office/world/backdrops/paseo-street-law.js"));
const card = Function(
  "lawNow",
  "tr",
  "el",
  "pickOf",
  `${cut("export const OFFENCES = {", "/* ---------- people:").replace("export const", "const")}
   ${cut("let card = null, cardFor = null;", "function openCard(api) {")}
   return { renderCard, show: (made) => { card = made; } };`,
)(lawNow, lawT, node, (list) => list[0]);

/** The card of a finished stop of this kind, as its words. */
function cardOf(kind) {
  const body = node("div", "csgt-body");
  const made = node("section", "csgt-card");
  made.parts = { ".csgt-body": body, ".csgt-sub": node("p", "csgt-sub") };
  card.show(made);
  const alc = kind.startsWith("alc") || kind === "clear";
  // An alcohol check reads 0 when it finds nothing; a daytime stop has no reading.
  let mg = null;
  if (alc) mg = kind === "clear" ? 0 : 0.32;
  const stop = {
    kind,
    alc,
    mg,
    g: "f",
    step: "go",
    at: new Date(2026, 10, 29, 17, 5).getTime(),
    name: "A Rider",
    born: 1990,
    plate: "X 1",
    officer: { rank: "Rank", name: "An Officer" },
    no: "123456",
    written: kind !== "clear",
    signed: true,
    done: true,
  };
  card.renderCard({ current: () => stop, last: () => stop, where: () => "where" });
  return words(body);
}

const { default: vietnamese } = await import(path.join(SRC, "i18n/locales/vi/world.js"));

for (const [language, dict, shows] of [
  [
    "en",
    {},
    {
      red: [
        "Article 5(1), Convention on Road Traffic (Vienna, 1968)",
        "set by each country",
        "RECORD OF A TRAFFIC OFFENCE",
      ],
      alc2: ["Limit", "0.320 mg per litre of breath"],
    },
  ],
  [
    "id",
    {},
    {
      red: [
        "Pasal 287 ayat (2) jo. Pasal 106 ayat (4) huruf c, UU No. 22 Tahun 2009 (LLAJ)",
        "paling banyak Rp500.000",
        "SURAT TILANG",
        "Sdri. A Rider",
      ],
      alc2: ["paling banyak Rp750.000", "0,320 mg per liter"],
    },
  ],
  [
    "vi",
    { world: vietnamese },
    { red: ["168/2024/NĐ-CP", "4.000.000 – 6.000.000"], alc2: ["6.000.000 – 8.000.000"] },
  ],
]) {
  test(`the card in ${language}: every kind of stop renders whole, in its law`, () => {
    setLanguage(language, JSON.stringify({ dict }));
    try {
      for (const kind of KINDS) {
        const shown = cardOf(kind);
        assert.doesNotMatch(shown, /world\.csgt|[{}]|undefined|NaN/, `${kind}: ${shown}`);
        for (const part of shows[kind] ?? [])
          assert.ok(shown.includes(part), `${kind} lacks "${part}": ${shown}`);
      }
      // Nothing of another country's law on the card.
      const all = KINDS.map(cardOf).join("\n");
      if (language !== "vi") assert.doesNotMatch(all, /đồng|NĐ-CP|VNeID|Decree 168/);
      if (language !== "id") assert.doesNotMatch(all, /Pasal|Rp\d|tilang/i);
    } finally {
      setLanguage("en");
    }
  });
}
