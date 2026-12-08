// PASEO: stand-in for my-office's i18n/index.js. Same calls as upstream: t(key, vars, as), num(n, digits), lang(),
// locale(), createT(). What differs, each on purpose:
// - Upstream imports every language and reads the page's <html lang>. Here English is bundled and one more language is
//   set once, by setLanguage(), from the words the host sent for it (JSON text), so a device carries only its own.
// - Upstream's lines end in emoji; Paseo's labels are text and the speech bubbles have line icons, so a line is given
//   without them (a line that is nothing but emoji is kept as it is). The rule holds in every language.
// - OURS is Paseo's wording where upstream's line needs a file name, a command or a repository's state. A language's own
//   `ours` wins over it: Indonesian has every line, Vietnamese and Thai the recap card's, and a line they lack is English.
// - {mac} is "host": the office runs on a host, upstream's names the machine from <html data-os>.
// A line is looked up in: the language's `ours`, OURS, the language's dictionary, English.
import en from './locales/en/index.js';

export const DEFAULT_LANG = 'en';
const LOCALES = { en: 'en-US', vi: 'vi-VN', th: 'th-TH', id: 'id-ID' };
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
export const pickLang = (l) => (typeof l === 'string' && own(LOCALES, l) ? l : DEFAULT_LANG);

// Paseo's wording, where upstream's line needs something Paseo does not send (a file's name, a
// prompt, a repository's state) or counts a day when the office counts since it was opened.
export const OURS = {
  // the courier is any courier (people/staff.js; upstream names a shop)
  'people.staff.shipper': 'Courier',
  'people.staff.shipperHi': ['Delivery!', 'A parcel, I will leave it at the desk!'],
  'people.staff.call': ['{name}, a parcel for you!', '{name}, your parcel is here!'],
  'people.staff.callDoor': ['{name}, parcel!', 'Delivery! {name}?'],
  // the lift's sticker (life/lift-service.js): the build is the office plugin's, not upstream's
  'life.liftService.stickerWhat': 'Office {version}',

  'people.handOver': 'A new task for you',
  'events.generic.grep': 'the code',
  'events.generic.web': 'the web',
  'events.generic.fail': 'the agent stopped',
  'events.verb.prompt': '{label}',
  'events.verb.grep': 'search {label}',
  'events.verb.web': 'search {label}',
  'events.verb.plan': 'update the to-do list',
  'events.verb.test': 'run {label}',
  'events.verb.testok': 'tests pass',
  'events.verb.testfail': 'tests fail',
  'events.bubble.deploy': 'Shipped {label}',
  'events.verb.push': 'push the code',
  'events.verb.agent': 'start a subagent',
  'events.bubble.agent': 'Handing off to a subagent',
  // (a context empties by a compaction or by a new conversation, and Paseo does not say which)
  'events.verb.compact': 'tidy the conversation',
  'events.bubble.compact': 'Tidying the conversation',
  'people.shred.go': 'Off to shred the paper',
  // (the bell is rung by Paseo's stand-up card)
  'people.meet.standup': 'Stand-up, everyone: what are you on?',
  'world.dev.lost': { one: '{n} agent left something running', other: '{n} agents left something running' },
  'places.library.today': { one: '{n} read since the office opened', other: '{n} reads since the office opened' },
  'places.window.empty': 'Nobody has searched the web since the office opened.',
  'places.window.today': { one: '{n} web search since the office opened', other: '{n} web searches since the office opened' },
  'places.deploy.sub': 'A commit makes the printer print. A deploy that succeeds launches the rocket.',
  'paseo.deploy.failed': 'The deploy failed',
  // (the same words as the whiteboard's row: shared/model.ts waitingOnText)
  'paseo.subwait': { one: 'Waiting on {n} sub-agent', other: 'Waiting on {n} sub-agents' },
  // (the wall screen's tooltip while it opens Paseo's Resources: paseo-entry.js)
  'paseo.tv.resources': 'Open Resources',
  // (the wall clock: it changes nothing, see paseo-entry.js)
  'paseo.clock.hint': "The lights follow the app's theme",
  // (the tour's card for a person: the card Paseo opens has no prompt, file or command in it)
  'tips.person.title': 'Each person is an agent',
  'tips.person.text': 'Click someone to open their card: what they are doing now, and a way into their session.',
  // (the label over the meeting room's screen: it opens Paseo's stand-up notes)
  'props.season.hint': '{season} decorations',
  'paseo.notes': 'Stand-up notes',
  'places.deploy.today': { one: '{n} deploy since the office opened', other: '{n} deploys since the office opened' },
  'places.live.deployToday': '{n} so far',
  // (first-person play is not taken: nobody walks in to pick up a cue; and the box asks no price)
  'props.billiards.hint': 'Call two free people over for a frame',
  'props.gametv.hint': 'Call two free people over for a match',
  'props.karaoke.hint': 'Send someone free in to sing a song',
  'props.karaoke.idle': 'The box is free',
  // the lively floor (paseo-leisure.js): what someone says on the way to a rest of their own
  'paseo.leisure.nap': 'Quick nap',
  'paseo.coffee.waiting': 'Coffee is ready for the next resting agent.',
  'paseo.coffee.coming': '{name} is coming for the coffee',
  'paseo.coffee.collected': '{name} picked up the coffee',
  'paseo.lounge.assigned': '{name} is on the way · {action}',
  'paseo.lounge.noAgent': 'No idle agent is available on the floor.',
  'paseo.lounge.inProgress': 'An agent is already doing that.',
  'paseo.lounge.unreachable': 'No agent can reach that spot.',
  'paseo.leisure.fish': 'Feeding the fish',
  'paseo.leisure.arcade': 'One round at the arcade',
  'paseo.leisure.cup': 'Making a coffee',
  'paseo.leisure.wc': 'Back in a minute',
  // (an incident is one Paseo's office found in a tracker, not three failures in five minutes: the newest on the banner)
  'incident.banner': 'Incident: {key} {title}',
  'incident.more': '+{n} more',
  // (the pantry's board with the host's duties, people/duty.js: whom a duty has nobody for yet, and a day with none due)
  'paseo.duty.open': 'open',
  'paseo.duty.none': 'No duty is due today',
  // (the board's tooltip rows, interact/props.js: one left from an earlier day, and one done that nobody is named for)
  'paseo.duty.owed': 'owed',
  'paseo.duty.done': 'done',
  // (the week's picture card, paseo-recap-card.js and paseo-recap.js; Save and Copy are ui.wrapped.save and ui.wrapped.copy)
  'paseo.recap.label': 'Recap picture',
  'paseo.recap.title': 'My week in the office',
  'paseo.recap.hours': { one: '{h} hour at work', other: '{h} hours at work' },
  'paseo.recap.turns': 'turns',
  'paseo.recap.edits': 'file edits',
  'paseo.recap.commands': 'commands run',
  'paseo.recap.cost': 'cost',
  'paseo.recap.notReported': 'Not reported',
  'paseo.recap.busiestDay': 'Busiest day: {day} {date}',
  'paseo.recap.busiestTeam': 'Busiest team: {name}',
  'paseo.recap.post': 'Post to team chat',
  'paseo.recap.close': 'Close',
  'paseo.recap.copied': 'Image copied. Paste it into your post.',
  'paseo.recap.copyFailed': 'Your browser would not copy the image: use "{button}" instead.',
  'paseo.recap.sending': 'Sending to team chat…',
  'paseo.recap.postFailed': 'The picture is too large to send. Save it instead.',
  'paseo.recap.drawFailed': 'Could not draw the picture.',
  // (a replay recorded as a video, paseo-replay-record.js; Save is ui.wrapped.save and the saved line ui.clip.saved)
  'paseo.record.label': 'Replay recording',
  'paseo.record.ready': 'Replay recorded ({size}).',
  'paseo.record.kb': '{n} KB',
  'paseo.record.mb': '{n} MB',
  'paseo.record.close': 'Close',
  'paseo.record.notSaved': 'The recording was not saved.',
  'paseo.record.failed': 'The recording failed and was not saved.',
  'paseo.record.cap': 'The recording ran past three minutes and was not saved.',
  'paseo.record.floor': 'The floor changed, so the recording was not saved.',
  'paseo.record.hidden': 'The tab was hidden, so the recording was not saved.',
};

const get = (dict, key) => { let o = dict; for (const k of key.split('.')) { if (o == null || typeof o !== 'object' || !own(o, k)) return undefined; o = o[k]; } return o; };
const EMOJI = /\s*(?![©®™])\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}]*/gu;
const plain = (s) => { if (typeof s !== 'string') return s; const out = s.replace(EMOJI, '').trim(); return out === '' ? s : out; };
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? m : String(vars[k]))) : s);

const ENGLISH = { lang: DEFAULT_LANG, locale: LOCALES.en, dict: null, ours: null, plural: new Intl.PluralRules(LOCALES.en) };
let now = ENGLISH;
const object = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : null);

/**
 * Sets the language the office speaks. `words` is the JSON text the host sent for it: { dict, ours? }, `dict` one entry per
 * area. Anything else (no text, text that does not parse, a language the office has no words for) leaves English.
 */
export function setLanguage(language, words) {
  const lang = pickLang(language);
  let parsed = null;
  if (lang !== DEFAULT_LANG && typeof words === 'string') { try { parsed = object(JSON.parse(words)); } catch { parsed = null; } }
  const dict = object(parsed?.dict);
  now = dict ? { lang, locale: LOCALES[lang], dict, ours: object(parsed.ours), plural: new Intl.PluralRules(LOCALES[lang]) } : ENGLISH;
  t.lang = now.lang;
  t.locale = now.locale;
}

/** @type {(key: string, vars?: object|null, as?: 'list') => any} */
export const t = (key, vars, as) => {
  let rules = now.plural;
  let v = now.ours && own(now.ours, key) ? now.ours[key] : undefined;
  if (v === undefined && own(OURS, key)) {
    v = OURS[key];
    rules = ENGLISH.plural;
  }
  if (v === undefined) v = get(now.dict, key);
  if (v === undefined) {
    v = get(en, key);
    rules = ENGLISH.plural;
  }
  if (v === undefined) return as === 'list' ? [] : key;
  if (as === 'list') return (Array.isArray(v) ? v : [v]).map(plain);
  if (typeof v === 'function') return plain(v(vars || {}, t));
  if (Array.isArray(v)) v = v[Math.floor(Math.random() * v.length)];
  else if (v && typeof v === 'object') {
    v = v[rules.select(Number(vars?.n ?? 0))] ?? v.other;
  }
  v = String(v);
  // upstream names the machine it runs on; Paseo's office runs on a host
  if (v.includes('{mac}') || v.includes('{Mac}')) vars = { mac: 'host', Mac: 'Host', ...vars };
  return fill(plain(v), vars);
};
t.lang = DEFAULT_LANG;
t.locale = LOCALES.en;
export const num = (n, digits = 0) => Number(n || 0).toLocaleString(now.locale, { maximumFractionDigits: digits });
export const lang = () => now.lang;
export const locale = () => now.locale;
export const createT = () => t;
