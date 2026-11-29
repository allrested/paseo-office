// PASEO: whose law the checkpoint enforces (street-csgt.js). Upstream's checkpoint is Vietnam's: its fines, its record,
// its officers' ranks, in whatever language the office speaks. Here the law follows the language: Vietnamese and Thai
// keep upstream's Vietnam (Thai because nothing else was asked for it), Indonesian has Indonesia's, and English has what
// international road traffic law says, which is rules and no fines.
//
// A law with words of its own (`text`) answers for the checkpoint's `world.csgt.*` lines in the law's own language, so
// the dictionaries stay upstream's. Everything a law leaves out is upstream's, in street-csgt.js.
//
// Sources, read November 2026. Nothing here is advice; the card says the document is a pretend one.
// Indonesia:
// - UU No. 22 Tahun 2009 tentang Lalu Lintas dan Angkutan Jalan: Pasal 106 (the duties), 283, 287 ayat (2), 291, 292
//   (the penalties), 267 and 268 (the deposit of the fine).
// - UU No. 1 Tahun 2026 tentang Penyesuaian Pidana, Pasal II and Lampiran I: since 2 January 2026 these articles carry
//   a fine only (the detention is gone) and the amounts of 2009 stand. A fine is a ceiling ("paling banyak"): the
//   judge sets the amount.
// - PP No. 80 Tahun 2012: the sign 50 m ahead (Pasal 22), the SIM and STNK asked for, the Surat Tilang on its blangko,
//   signed by both (Pasal 24 to 27), and what is taken as evidence (Pasal 32: the SIM at every offence, the STNK when
//   no SIM is carried, the vehicle only without valid papers).
// - No alcohol limit: the law has no figure. Drinking is named in the elucidation of Pasal 106 ayat (1) as a loss of
//   concentration, so a positive test is Pasal 283 at any reading, and the reading is evidence only.
// - Licence points (Perpol No. 5 Tahun 2021) are left out: in November 2026 the police said they were not in force.
// International:
// - Convention on Road Traffic (Vienna, 8 November 1968): Article 3 (no penalties required), 5(1) (signs and
//   signals), 8(3) (fit to drive), 8(6) (hand-held phone), 27(3) (passengers on a motorcycle).
// - Convention on Road Signs and Signals (Vienna, 1968): Article 23 (a red light).
// - European Agreement supplementing the Convention on Road Traffic (Geneva, 1971), for its parties: ad Article 8
//   (0.50 g of alcohol per litre of blood, 0.25 mg per litre of breath) and ad Article 27 (helmets).
import { lang, t } from '../../../i18n/index.js';

const pickOf = (a) => a[Math.floor(Math.random() * a.length)];
const digits = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
const letters = (n, from) => Array.from({ length: n }, () => pickOf(from.split(''))).join('');

/* ---------- Indonesia ---------- */
const UU = 'UU No. 22 Tahun 2009';
const ID_DRINK = { law: 'Pasal 283 jo. Pasal 106 ayat (1)', fine: [null, 750], pts: 0 };
const ID_GIVEN = {
  m: ['Agus', 'Budi', 'Dimas', 'Eko', 'Fajar', 'Hendra', 'Joko', 'Rizky', 'Wahyu', 'Yoga', 'Andi', 'Bayu'],
  f: ['Ayu', 'Dewi', 'Fitri', 'Indah', 'Maya', 'Putri', 'Rina', 'Sari', 'Siti', 'Wulan', 'Nur', 'Rini'],
};
const ID_LAST = {
  m: ['Santoso', 'Setiawan', 'Pratama', 'Saputra', 'Wijaya', 'Nugroho', 'Permana', 'Gunawan', 'Hidayat', 'Kurniawan', 'Siregar', 'Susanto'],
  f: ['Rahmawati', 'Lestari', 'Anggraini', 'Wulandari', 'Handayani', 'Permatasari', 'Kusumawati', 'Puspitasari', 'Hasanah', 'Maharani', 'Nasution', 'Utami'],
};

const INDONESIA = {
  // fine: [no floor, the ceiling] in thousands of rupiah; nothing here holds the vehicle
  offences: {
    helmet: { law: 'Pasal 291 ayat (1) jo. Pasal 106 ayat (8)', fine: [null, 250], pts: 0 },
    three: { law: 'Pasal 292 jo. Pasal 106 ayat (9)', fine: [null, 250], pts: 0 },
    phone: { law: 'Pasal 283 jo. Pasal 106 ayat (1)', fine: [null, 750], pts: 0 },
    red: { law: 'Pasal 287 ayat (2) jo. Pasal 106 ayat (4) huruf c', fine: [null, 500], pts: 0 },
    // one rule at every reading: the three are upstream's levels, which the stop still draws from
    alc1: { ...ID_DRINK, mg: [0.06, 0.25] },
    alc2: { ...ID_DRINK, mg: [0.26, 0.4] },
    alc3: { ...ID_DRINK, mg: [0.41, 0.62] },
    clear: { law: '', fine: null, pts: 0 },
  },
  rows: (O, T) => [
    ['basis', T('law.basisText', { law: O.law })],
    ['fine', T('law.fineText', { b: (O.fine[1] * 1000).toLocaleString('id-ID') })],
    ['seized', T('law.seizedText')],
    ['pay', T('law.payText')],
  ],
  ranks: ['Bripda', 'Briptu', 'Brigadir', 'Bripka', 'Aipda'],
  nameOf: (g) => `${pickOf(ID_GIVEN[g])} ${pickOf(ID_LAST[g])}`,
  // a made-up plate in the usual shape: the region's letters, four digits, the series (B 4821 SKT)
  plate: () => `${pickOf(['B', 'B', 'D', 'L', 'H', 'AB', 'F', 'N'])} ${1 + Math.floor(Math.random() * 9)}${digits(3)} ${letters(3, 'ABCDEFGHJKLMNPRSTUVWXYZ')}`,
  bike: ['POLISI', 'LALU LINTAS'],
  // the brown of the police, and the traffic unit's white cap
  uniform: { shirt: '#A58E6F', pants: '#5A4634', cap: '#F6F6F2', band: '#23262B' },
  text: {
    name: 'Polisi lalu lintas',
    chip: 'Polantas',
    chipIdle: 'bertugas',
    chipStop: 'menghentikan pengendara',
    chipCheck: 'tes alkohol',
    sign1: 'POLISI LALU LINTAS',
    sign2: 'PEMERIKSAAN KENDARAAN',
    chat: 'Ada razia polisi lalu lintas di depan kantor, teman-teman. Pakai helm kalau keluar.',
    chatAlc: 'Malam ini ada razia alkohol di depan kantor. Habis minum? Pulang naik Ridely saja.',
    fp: 'Lihat polisi lalu lintas',
    whereOn: 'Pos pemeriksaan di depan kantor · {from}–{to}',
    whereOff: 'Patroli di sekitar kantor',
    noStop: 'Belum ada yang dihentikan. Petugas sedang mengawasi lalu lintas.',
    done: 'selesai',
    now: 'berlangsung',
    mr: 'Sdr.',
    mrs: 'Sdri.',
    // said to the rider and of the rider: "Bapak berkendara tanpa helm", "Boleh lihat SIM-nya, Bapak?"
    anh: 'Bapak',
    chi: 'Ibu',
    lastPaper: 'Surat tilang terakhir:',
    paperSoon: 'Surat tilang tampil di sini setelah petugas selesai mengisinya.',
    clearText: 'Tidak ada alkohol: tidak ditilang, pengendara melanjutkan perjalanan.',
    foot: `Menurut ${UU} tentang Lalu Lintas dan Angkutan Jalan (pidananya disesuaikan UU No. 1 Tahun 2026: denda saja, tanpa kurungan) dan PP No. 80 Tahun 2012. Denda di atas adalah batas tertinggi; besarnya ditetapkan hakim.`,
    mock: 'Dokumen pura-pura di My Office: nama, pelat nomor, dan nomor registernya karangan. Bukan dokumen asli.',
    'short.helmet': 'Tidak memakai helm',
    'short.three': 'Berboncengan tiga',
    'short.phone': 'Memakai ponsel saat berkendara',
    'short.red': 'Menerobos lampu merah',
    'short.alc1': 'Berkendara setelah minum alkohol',
    'short.alc2': 'Berkendara setelah minum alkohol',
    'short.alc3': 'Berkendara setelah minum alkohol',
    'short.clear': 'Tes alkohol: tidak ada pelanggaran',
    'act.helmet': 'mengemudikan sepeda motor tanpa mengenakan helm standar nasional Indonesia',
    'act.three': 'mengemudikan sepeda motor tanpa kereta samping dengan penumpang lebih dari satu orang',
    'act.phone': 'mengemudikan sepeda motor sambil memakai ponsel sehingga mengganggu konsentrasi',
    'act.red': 'melanggar alat pemberi isyarat lalu lintas (lampu merah)',
    'act.alc1': 'mengemudikan sepeda motor setelah meminum minuman beralkohol sehingga mengganggu konsentrasi',
    'act.alc2': 'mengemudikan sepeda motor setelah meminum minuman beralkohol sehingga mengganggu konsentrasi',
    'act.alc3': 'mengemudikan sepeda motor setelah meminum minuman beralkohol sehingga mengganggu konsentrasi',
    'act.clear': 'tidak ada pelanggaran',
    'step.signal': 'Isyarat berhenti (peluit, tongkat)',
    'step.salute': 'Memberi salam dan memperkenalkan diri',
    'step.reason': 'Menjelaskan pelanggarannya',
    'step.papers': 'Memeriksa SIM dan STNK',
    'step.blow': 'Tes napas',
    'step.write': 'Mengisi blangko tilang',
    'step.sign': 'Pelanggar menandatangani surat tilang',
    'step.go': 'Pemeriksaan selesai',
    'law.basis': 'Dasar hukum',
    'law.basisText': `{law}, ${UU} (LLAJ)`,
    'law.fine': 'Denda',
    'law.fineText': 'paling banyak Rp{b}',
    'law.seized': 'Disita',
    'law.seizedText': 'SIM (atau STNK bila SIM tidak dibawa), sebagai barang bukti',
    'law.pay': 'Pembayaran',
    'law.payText': 'titip denda sebesar denda tertinggi lewat kode pembayaran di surat tilang (ATM, mobile banking, atau teller bank); kelebihannya dikembalikan setelah putusan. Barang bukti dikembalikan dengan menunjukkan bukti bayar',
    'say.stop': 'Silakan menepi sebentar!',
    'say.greet': 'Mohon maaf mengganggu perjalanannya, {who}.',
    'say.reason.helmet': '{Who} berkendara tanpa helm.',
    'say.reason.three': '{Who} berboncengan tiga. Sepeda motor hanya boleh membawa satu penumpang.',
    'say.reason.phone': '{Who} memakai ponsel sambil berkendara.',
    'say.reason.red': '{Who} menerobos lampu merah di persimpangan tadi.',
    'say.reason.alc': 'Ini pemeriksaan alkohol. Terima kasih atas kerja samanya.',
    'say.papers': 'Boleh lihat SIM dan STNK-nya, {who}?',
    'say.show': 'Ini, Pak.',
    'say.blow': 'Silakan tiup alat ini, {who}.',
    'say.clear': 'Nol. Terima kasih atas kerja samanya, hati-hati di jalan.',
    'say.positive': 'Hasilnya {mg} mg per liter napas.',
    'say.write': 'Kami buatkan surat tilangnya.',
    'say.sign': 'Silakan dibaca dan ditandatangani di sini, {who}.',
    'say.ok': 'Baik, saya mengaku salah.',
    'say.pay': 'SIM kami sita sebagai barang bukti. Titip dendanya lewat kode pembayaran di surat tilang ini.',
    'say.held': 'Kendaraannya kami tahan sebagai barang bukti.',
    'say.bye': 'Terima kasih atas kerja samanya.',
    'paper.unit': 'KEPOLISIAN NEGARA REPUBLIK INDONESIA',
    'paper.team': 'SATUAN LALU LINTAS',
    'paper.no': 'No. Reg. Tilang: {no}',
    'paper.nation': 'LEMBAR BIRU',
    'paper.motto': 'untuk pelanggar',
    'paper.placeDate': '{d}/{m}/{y}',
    'paper.title': 'SURAT TILANG',
    'paper.sub': 'Bukti pelanggaran lalu lintas dan angkutan jalan',
    'paper.when': 'Pada hari ini, pukul {h}.{m}, tanggal {d}/{mo}/{y}, {place}.',
    'paper.place': 'di depan gedung My Office',
    'paper.by': 'Petugas penindak: {rank} {name}, Satuan Lalu Lintas.',
    'paper.to': 'Pelanggar: {title} {name}, lahir tahun {born}.',
    'paper.vehicle': 'Kendaraan: sepeda motor, nomor polisi {plate}.',
    'paper.did': 'Pelanggaran: {act}.',
    'paper.mg': ' (hasil tes napas: {mg} mg per liter)',
    'paper.law': `Melanggar {law} ${UU} tentang Lalu Lintas dan Angkutan Jalan.`,
    'paper.measure': 'Barang bukti yang disita: {measure}.',
    'paper.held': 'SIM dan kendaraan',
    'paper.none': 'SIM',
    'paper.says': 'Pernyataan pelanggar: {says}.',
    'paper.accept': 'mengakui pelanggaran dan menitipkan denda',
    'paper.copies': 'Surat tilang selesai diisi pukul {h}.{m} dan ditandatangani kedua pihak; lembar biru beserta kode pembayarannya diserahkan kepada pelanggar.',
    'paper.signer': 'PELANGGAR',
    'paper.writer': 'PETUGAS PENINDAK',
    'paper.signNote': '(tanda tangan dan nama terang)',
  },
};

/* ---------- international ---------- */
const VIENNA = 'Convention on Road Traffic (Vienna, 1968)';
const INTL_DRINK = { law: `Article 8(3), ${VIENNA}; the limit: ad Article 8, European Agreement of 1971 supplementing it`, fine: true, pts: 0 };
const INTL_GIVEN = {
  m: ['Daniel', 'Omar', 'Kenji', 'Lucas', 'Arjun', 'Mateo', 'Samuel', 'Noah', 'Ivan', 'Kofi', 'Tomas', 'Felix'],
  f: ['Sofia', 'Amara', 'Mei', 'Elena', 'Priya', 'Hana', 'Laura', 'Zoe', 'Nadia', 'Ines', 'Clara', 'Leila'],
};
const INTL_LAST = ['Meyer', 'Silva', 'Tanaka', 'Okafor', 'Novak', 'Haddad', 'Larsen', 'Costa', 'Kim', 'Rossi', 'Dubois', 'Mensah', 'Petrov', 'Garcia'];

const INTERNATIONAL = {
  // fine: true, since an offence gets its record, and no amount: the conventions leave every penalty to each country
  offences: {
    helmet: { law: `ad Article 27, European Agreement of 1971 supplementing the ${VIENNA}`, fine: true, pts: 0 },
    three: { law: `Article 27(3), ${VIENNA}`, fine: true, pts: 0 },
    phone: { law: `Article 8(6), ${VIENNA}`, fine: true, pts: 0 },
    red: { law: `Article 5(1), ${VIENNA}, and Article 23, Convention on Road Signs and Signals (Vienna, 1968)`, fine: true, pts: 0 },
    // one rule over the limit of 0.25 mg per litre of breath: upstream's three levels all sit over it here
    alc1: { ...INTL_DRINK, mg: [0.26, 0.35] },
    alc2: { ...INTL_DRINK, mg: [0.36, 0.5] },
    alc3: { ...INTL_DRINK, mg: [0.51, 0.7] },
    clear: { law: '', fine: null, pts: 0 },
  },
  rows: (O, T) => [
    ['basis', O.law],
    ...(O.mg ? [['limit', T('law.limitText')]] : []),
    ['fine', T('law.fineText')],
  ],
  ranks: ['Constable', 'Sergeant', 'Inspector'],
  nameOf: (g) => `${pickOf(INTL_GIVEN[g])} ${pickOf(INTL_LAST)}`,
  // a made-up plate of no country: two letters and four digits (RK 4821)
  plate: () => `${letters(2, 'BCDFGHJKLMNPRSTVWXZ')} ${1 + Math.floor(Math.random() * 9)}${digits(3)}`,
  bike: ['POLICE', 'TRAFFIC'],
  uniform: { shirt: '#2B3A55', pants: '#1F2937', cap: '#2B3A55', band: '#DDE2E8' },
  // a reading is written with a point here, where upstream's Vietnamese has a comma
  point: true,
  text: {
    name: 'Traffic police',
    chip: 'Police',
    chipIdle: 'on duty',
    chipStop: 'stopping a rider',
    chipCheck: 'alcohol check',
    sign1: 'TRAFFIC POLICE',
    sign2: 'CHECKPOINT',
    chat: 'Traffic police checkpoint outside the door, everyone. Helmets on when you leave.',
    chatAlc: 'Alcohol checkpoint outside the door tonight. Had a drink? Take a Ridely home.',
    fp: 'Watch the traffic police',
    whereOn: 'Checkpoint in front of the office · {from}–{to}',
    whereOff: 'On patrol round the office',
    noStop: 'No one stopped yet. The officers are watching the traffic.',
    done: 'done',
    now: 'in progress',
    mr: 'Mr',
    mrs: 'Ms',
    anh: 'sir',
    chi: 'madam',
    lastPaper: 'The last record written:',
    paperSoon: 'The record shows here once the officer has written it.',
    clearText: 'No alcohol found: no record written, the rider goes on.',
    foot: 'International road traffic law is the Vienna Conventions of 1968 on Road Traffic and on Road Signs and Signals, with the European Agreement of 1971 for the countries party to it. They say what a rider must do and leave every penalty to each country (Convention on Road Traffic, Article 3), so no fine is shown.',
    mock: 'A pretend document in My Office: the names, the plate and the record number are made up. Not a real document.',
    'short.helmet': 'No helmet',
    'short.three': 'Two passengers (three on a bike)',
    'short.phone': 'Hand-held phone while riding',
    'short.red': 'Ran a red light',
    'short.alc1': 'Alcohol over the limit',
    'short.alc2': 'Alcohol over the limit',
    'short.alc3': 'Alcohol over the limit',
    'short.clear': 'Alcohol check: no offence',
    'act.helmet': 'riding a motorcycle without a protective helmet',
    'act.three': 'carrying two passengers on a motorcycle, where only the pillion may carry one',
    'act.phone': 'using a hand-held phone while the motorcycle was in motion',
    'act.red': 'not complying with a red traffic light',
    'act.alc1': 'riding with more than 0.25 mg of alcohol per litre of breath',
    'act.alc2': 'riding with more than 0.25 mg of alcohol per litre of breath',
    'act.alc3': 'riding with more than 0.25 mg of alcohol per litre of breath',
    'act.clear': 'no offence',
    'step.signal': 'Signal to stop (whistle, baton)',
    'step.salute': 'Greet the rider',
    'step.reason': 'Say why they were stopped',
    'step.papers': 'Check the papers (driving permit, registration certificate)',
    'step.blow': 'Breath test',
    'step.write': 'Write the record of the offence',
    'step.sign': 'The rider signs the record',
    'step.go': 'End of the check',
    'law.basis': 'Legal basis',
    'law.limit': 'Limit',
    'law.limitText': '0.25 mg of alcohol per litre of breath, or 0.50 g per litre of blood (European Agreement of 1971). The Convention itself names no figure',
    'law.fine': 'Penalty',
    'law.fineText': 'set by each country. The conventions fix none (Convention on Road Traffic, Article 3)',
    'say.stop': 'Pull over to the kerb, please!',
    'say.greet': 'Good day.',
    'say.reason.helmet': 'You were riding without a helmet.',
    'say.reason.three': 'You are carrying two passengers. A motorcycle may carry one, on the pillion.',
    'say.reason.phone': 'You were holding your phone while riding.',
    'say.reason.red': 'You went through the red light at the crossing.',
    'say.reason.alc': 'This is an alcohol check. Thank you for your cooperation.',
    'say.papers': 'Your driving permit and registration certificate, please.',
    'say.show': 'Here they are.',
    'say.blow': 'Please blow into the tester.',
    'say.clear': 'Zero alcohol. Thank you for your cooperation, ride safely.',
    'say.positive': 'The reading is {mg} mg per litre of breath, over the limit.',
    'say.write': 'I am writing a record of the offence.',
    'say.sign': 'Please read it and sign here.',
    'say.ok': 'Understood, I accept.',
    'say.pay': 'The penalty is for the national authority to set. You will hear from it.',
    'say.held': 'The vehicle is held as national law requires.',
    'say.bye': 'Thank you for your cooperation.',
    'paper.unit': 'TRAFFIC POLICE',
    'paper.team': 'ROAD CHECKPOINT',
    'paper.no': 'No.: {no}',
    'paper.nation': 'RECORD',
    'paper.motto': "the rider's copy",
    'paper.placeDate': '{d}/{m}/{y}',
    'paper.title': 'RECORD OF A TRAFFIC OFFENCE',
    'paper.sub': 'Rules of the road',
    'paper.when': 'At {h}:{m} on {d}/{mo}/{y}, {place}.',
    'paper.place': 'in front of the My Office building',
    'paper.by': 'Recorded by: {rank} {name}, traffic police.',
    'paper.to': 'Rider: {title} {name}, born {born}.',
    'paper.vehicle': 'Vehicle: motorcycle, plate {plate}.',
    'paper.did': 'Offence: {act}.',
    'paper.mg': ' (reading: {mg} mg per litre of breath)',
    'paper.law': 'Rule: {law}.',
    'paper.measure': 'Measure taken: {measure}.',
    'paper.held': 'vehicle held',
    'paper.none': 'none',
    'paper.says': 'Statement of the rider: {says}.',
    'paper.accept': 'accepts',
    'paper.copies': 'Completed at {h}:{m} the same day in 2 copies; read back to the rider, who received one. The penalty is for the national authority to set.',
    'paper.signer': 'THE RIDER',
    'paper.writer': 'RECORDED BY',
    'paper.signNote': '(Signature and full name)',
  },
};

/** The laws by name. Vietnam's is empty: every part of it is upstream's, in street-csgt.js. */
export const LAWS = { vietnam: {}, indonesia: INDONESIA, international: INTERNATIONAL };

const BY_LANGUAGE = { vi: 'vietnam', th: 'vietnam', id: 'indonesia', en: 'international' };

/** The law's name for a language of the office. */
export const lawOf = (language) => BY_LANGUAGE[language] || 'international';

/** The law the checkpoint enforces now. The language is set before the scene starts and stays until it is rebuilt. */
export const law = () => LAWS[lawOf(lang())];

const NS = 'world.csgt.';
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? m : String(vars[k]))) : s);

/**
 * The scene's `t` for the checkpoint: a line of `world.csgt.*` is the law's own where the law has words, and the
 * dictionary's otherwise, as every other key is.
 */
export const lawT = (key, vars, as) => {
  const now = law();
  const own = now.text && key.startsWith(NS) ? now.text[key.slice(NS.length)] : undefined;
  if (own === undefined) return t(key, vars, as);
  if (now.point && vars && typeof vars.mg === 'string') vars = { ...vars, mg: vars.mg.replace(',', '.') };
  return fill(own, vars);
};
