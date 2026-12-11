// Voice entry of a payment: turns what a person said ("Paid fifty thousand to Awan Steel for cement, bank transfer, yesterday")
// into the fields of the Add payment form. Plain rules, no network and no AI service: it works on the text the browser's speech
// recognition returns, in English, Urdu script or Roman Urdu, and it only fills what it is fairly sure about. The person always
// checks the form before saving.

import type { Category, MaterialType, MaterialUnit, PayMode } from '../db/types'

export interface VoiceContext {
  vendors: { id: string; name: string }[]
  phases: { id: string; name: string }[]
  /** Today as YYYY-MM-DD. */
  today: string
}

export interface VoiceParsed {
  amount?: number
  date?: string
  mode?: PayMode
  category?: Category
  materialType?: MaterialType
  quantity?: number
  unit?: MaterialUnit
  vendorId?: string
  vendorName?: string
  phaseId?: string
  phaseName?: string
  purpose?: string
}

// ---------- words ----------

const URDU_DIGITS: Record<string, string> = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' }

const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  // Roman Urdu
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, cheh: 6, chay: 6, saat: 7, aath: 8, nau: 9, das: 10, bees: 20, tees: 30, chalis: 40, pachas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90,
  // Urdu script
  ایک: 1, دو: 2, تین: 3, چار: 4, پانچ: 5, چھ: 6, سات: 7, آٹھ: 8, نو: 9, دس: 10, بیس: 20, تیس: 30, چالیس: 40, پچاس: 50, ساٹھ: 60, ستر: 70, اسی: 80, نوے: 90,
}
// Urdu numbers up to 99 are all irregular words, so every one is listed (Urdu script, then the common Roman spellings).
const URDU_NUMBERS: Record<number, string> = {
  1: 'ایک ek', 2: 'دو do', 3: 'تین teen', 4: 'چار char chaar', 5: 'پانچ panch paanch', 6: 'چھ chhe chhay chay', 7: 'سات saat', 8: 'آٹھ aath', 9: 'نو nau', 10: 'دس das',
  11: 'گیارہ gyarah gyara', 12: 'بارہ barah bara', 13: 'تیرہ terah tera', 14: 'چودہ chaudah chauda', 15: 'پندرہ pandrah pandra', 16: 'سولہ solah sola', 17: 'سترہ satrah satra', 18: 'اٹھارہ atharah athara', 19: 'انیس unnees unnis unees', 20: 'بیس bees',
  21: 'اکیس ikkees ikees', 22: 'بائیس baees baaees', 23: 'تئیس teyees teis', 24: 'چوبیس chaubees chobees', 25: 'پچیس pachees pachis', 26: 'چھبیس chhabbees chabbees', 27: 'ستائیس sattaees sataees', 28: 'اٹھائیس athaaees athaees', 29: 'انتیس untees unatees', 30: 'تیس tees',
  31: 'اکتیس ikattees ikatees iktees', 32: 'بتیس battees batees', 33: 'تینتیس taintees tentees', 34: 'چونتیس chauntees', 35: 'پینتیس paintees', 36: 'چھتیس chhattees chattees', 37: 'سینتیس saintees', 38: 'اڑتیس artees', 39: 'انتالیس untalees unchalees', 40: 'چالیس chalis chalees',
  41: 'اکتالیس iktalees', 42: 'بیالیس bayalees byalees', 43: 'تینتالیس taintalees', 44: 'چوالیس chawalees chaualees', 45: 'پینتالیس paintalees', 46: 'چھیالیس chhiyalees', 47: 'سینتالیس saintalees', 48: 'اڑتالیس artalees', 49: 'انچاس unchaas', 50: 'پچاس pachas',
  51: 'اکیاون ikyawan ikyaavan', 52: 'باون bawan baawan', 53: 'ترپن tirpan', 54: 'چون chauwan chauvan', 55: 'پچپن pachpan', 56: 'چھپن chhappan chappan', 57: 'ستاون sattawan', 58: 'اٹھاون athawan', 59: 'انسٹھ unsath', 60: 'ساٹھ saath sath',
  61: 'اکسٹھ iksath', 62: 'باسٹھ basath baasath', 63: 'ترسٹھ tirsath', 64: 'چونسٹھ chausath', 65: 'پینسٹھ painsath', 66: 'چھیاسٹھ chhiyasath', 67: 'سڑسٹھ sarsath', 68: 'اڑسٹھ arsath', 69: 'انہتر unhattar', 70: 'ستر sattar',
  71: 'اکہتر ikhattar', 72: 'بہتر bahattar', 73: 'تہتر tihattar', 74: 'چوہتر chauhattar', 75: 'پچھتر pachattar', 76: 'چھہتر chhihattar', 77: 'ستتر satattar', 78: 'اٹھہتر athattar', 79: 'انیاسی unyasi', 80: 'اسی assi',
  81: 'اکیاسی ikyasi', 82: 'بیاسی bayasi', 83: 'تراسی tirasi', 84: 'چوراسی chaurasi', 85: 'پچاسی pachasi', 86: 'چھیاسی chhiyasi', 87: 'ستاسی sattasi', 88: 'اٹھاسی athasi', 89: 'نواسی nawasi', 90: 'نوے nabbe',
  91: 'اکانوے ikyanve ikyanwe', 92: 'بانوے baanve banwe', 93: 'ترانوے tiranve', 94: 'چورانوے chauranve', 95: 'پچانوے pachanve', 96: 'چھیانوے chhiyanve', 97: 'ستانوے sattanve', 98: 'اٹھانوے athanve', 99: 'ننانوے ninyanve ninnanve',
}
for (const [n, words] of Object.entries(URDU_NUMBERS)) for (const w of words.split(' ')) SMALL[w] = Number(n)

// Spoken fractions: "dedh lakh" is 1.5 lakh, "dhai hazar" 2.5 thousand, "sawa lakh" 1.25 lakh, "sade teen hazar" 3.5 thousand, "pone char" 3.75.
const WHOLE_AND_PART: Record<string, number> = { dedh: 1.5, derh: 1.5, ڈیڑھ: 1.5, dhai: 2.5, dhaai: 2.5, ڈھائی: 2.5 }
const PLUS_HALF = new Set(['sade', 'saadhe', 'sarhe', 'ساڑھے'])
const MINUS_QUARTER = new Set(['pone', 'paune', 'poune', 'پونے'])
const QUARTER_MORE = new Set(['sawa', 'sava', 'سوا'])
const isFractionWord = (s: string): boolean => s in WHOLE_AND_PART || PLUS_HALF.has(s) || MINUS_QUARTER.has(s) || QUARTER_MORE.has(s)

const HUNDRED = new Set(['hundred', 'sau', 'سو'])
const SCALE: Record<string, number> = {
  thousand: 1e3, hazar: 1e3, hazaar: 1e3, hajar: 1e3, ہزار: 1e3,
  lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, لاکھ: 1e5,
  million: 1e6, ملین: 1e6,
  crore: 1e7, karor: 1e7, کروڑ: 1e7,
}
const CONNECT = new Set(['and', 'aur', 'اور'])
const CURRENCY = new Set(['rs', 'rupees', 'rupee', 'pkr', 'rupay', 'rupaye', 'rupya', 'rupe', 'روپے', 'روپیہ', 'روپیے'])

const UNIT_WORDS: Record<string, MaterialUnit> = {
  bag: 'bag', bags: 'bag', bori: 'bag', boriyan: 'bag', بوری: 'bag', بوریاں: 'bag',
  kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', کلو: 'kg',
  ton: 'ton', tons: 'ton', tonne: 'ton', ٹن: 'ton',
  piece: 'piece', pieces: 'piece', pcs: 'piece', pc: 'piece', عدد: 'piece',
  trip: 'trip', trips: 'trip', چکر: 'trip',
  box: 'box', boxes: 'box', ڈبہ: 'box',
  litre: 'litre', liter: 'litre', litres: 'litre', liters: 'litre', لیٹر: 'litre',
  cft: 'cft', sqft: 'sqft', rft: 'rft',
}

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
  // Urdu and Roman Urdu
  جنوری: 1, janwari: 1, فروری: 2, farwari: 2, مارچ: 3, اپریل: 4, مئی: 5, جون: 6, جولائی: 7, julai: 7, اگست: 8, agast: 8, ستمبر: 9, sitambar: 9, اکتوبر: 10, aktubar: 10, نومبر: 11, navambar: 11, دسمبر: 12, disambar: 12,
}

// Whole spoken words that name a material (the ledger's own classifier looks inside words, which is wrong for loose speech such as "thousand").
const MATERIAL_WORDS: Record<string, MaterialType> = {
  cement: 'cement', سیمنٹ: 'cement',
  brick: 'bricks', bricks: 'bricks', eent: 'bricks', khinger: 'bricks', اینٹ: 'bricks', اینٹیں: 'bricks',
  steel: 'steel', sariya: 'steel', saria: 'steel', rebar: 'steel', سریا: 'steel',
  sand: 'sand', rait: 'sand', reti: 'sand', ریت: 'sand',
  gravel: 'gravel', bajri: 'gravel', crush: 'gravel', geera: 'gravel', بجری: 'gravel',
  tile: 'tiles', tiles: 'tiles', marble: 'tiles', ٹائل: 'tiles',
  pipe: 'plumbing', pipes: 'plumbing', plumbing: 'plumbing', sanitary: 'plumbing', پائپ: 'plumbing',
  chowkhat: 'doorFrame', chaukat: 'doorFrame', doorframe: 'doorFrame', چوکھٹ: 'doorFrame',
}

const BANK_WORDS = new Set(['bank', 'transfer', 'online', 'cheque', 'check', 'easypaisa', 'jazzcash', 'jazz', 'raast', 'account', 'بینک', 'ٹرانسفر', 'آن', 'لائن', 'چیک', 'جاز', 'ایزی', 'پیسہ', 'اکاؤنٹ'])
const CASH_WORDS = new Set(['cash', 'naqd', 'naqdi', 'nakad', 'نقد', 'نقدی', 'کیش'])

const CATEGORY_RULES: { category: Category; re: RegExp }[] = [
  { category: 'labour', re: /\b(labou?r|mazdoor|mazdur|mistri|mason|wages?|dihari|daily wage|carpenter|electrician|plumber|painter)\b|مزدور|مستری|دیہاڑی|مزدوری/i },
  { category: 'machinery', re: /\b(excavator|mixer|crane|truck|trolley|loader|machine|machinery|jcb|tractor|rent)\b|مشین|ٹرک|ٹرالی|کرایہ/i },
  { category: 'fees', re: /\b(fees?|permit|approval|noc|tax|lda|cda|registry|stamp|mutation)\b|فیس|ٹیکس|منظوری/i },
]

// Words that carry no meaning for the purpose line.
const FILLER = new Set([
  'paid', 'pay', 'payment', 'gave', 'give', 'given', 'spent', 'spend', 'add', 'new', 'record', 'to', 'for', 'of', 'the', 'a', 'an', 'in', 'on', 'via', 'by', 'through', 'from', 'my', 'with', 'and', 'at', 'was', 'is', 'ago', 'days', 'day',
  'today', 'yesterday', 'ko', 'ka', 'ki', 'ke', 'ne', 'kiya', 'diya', 'di', 'diye', 'ada', 'aur', 'aaj', 'kal', 'liye', 'se', 'mein', 'main', 'rs', 'rupees', 'rupee', 'pkr',
  'din', 'pehle', 'pehlay', 'دن', 'پہلے', 'ہوئے', 'huye', 'hue', 'ادا', 'کیے', 'کیا', 'دیے', 'دیئے', 'دیا', 'کو', 'کا', 'کی', 'کے', 'نے', 'کے', 'لیے', 'کیلئے', 'سے', 'میں', 'اور', 'آج', 'کل', 'روپے',
])

// The browser's Urdu recognition mixes look-alike letters ("ي"/"ی", "ك"/"ک"), and may add marks; bring them to one spelling.
const ARABIC_VARIANTS: Record<string, string> = { ي: 'ی', ى: 'ی', ك: 'ک', ۃ: 'ہ', ە: 'ہ', ۓ: 'ے' }
const norm = (s: string): string =>
  s
    .replace(/[\u064B-\u065F\u0670\u200c\u200d]/g, '')
    .replace(/[يىكۃەۓ]/g, (c) => ARABIC_VARIANTS[c])
    .replace(/[۰-۹٠-٩]/g, (d) => URDU_DIGITS[d])
    .toLowerCase()

type Token = { text: string; used: boolean }

function tokenize(text: string): Token[] {
  const t = norm(text).replace(/(\d)\s*k\b/g, '$1 k')
  return (t.match(/\d[\d,]*(?:\.\d+)?|[\p{L}\p{M}]+/gu) ?? []).map((w) => ({ text: w.replace(/,/g, ''), used: false }))
}

const isDigits = (s: string): boolean => /^\d/.test(s)
const isNumberWord = (s: string): boolean => isDigits(s) || s in SMALL || HUNDRED.has(s) || s in SCALE || isFractionWord(s)

interface Run {
  start: number
  end: number // exclusive
  value: number
}

/** The runs of number words in the text ("fifty thousand", "1.5 lakh", "2 lakh 50 thousand"), each with its value. */
function numberRuns(tokens: Token[]): Run[] {
  const runs: Run[] = []
  let i = 0
  while (i < tokens.length) {
    const w = tokens[i].text
    if (!isNumberWord(w)) {
      i++
      continue
    }
    const start = i
    let total = 0
    let cur = 0
    let sawNumber = false
    let bonus = 0 // "sade" (+½) or "pone" (-¼) waits for the number it belongs to
    while (i < tokens.length) {
      const x = tokens[i].text
      if (isDigits(x)) {
        cur += parseFloat(x) + bonus
        bonus = 0
        sawNumber = true
      } else if (x in SMALL) {
        cur += SMALL[x] + bonus
        bonus = 0
        sawNumber = true
      } else if (x in WHOLE_AND_PART) {
        cur += WHOLE_AND_PART[x]
        sawNumber = true
      } else if (PLUS_HALF.has(x)) bonus = 0.5
      else if (MINUS_QUARTER.has(x)) bonus = -0.25
      else if (QUARTER_MORE.has(x)) {
        const next = tokens[i + 1]?.text
        if (next && (next in SCALE || HUNDRED.has(next))) cur += 1.25
        else bonus = 0.25
        sawNumber = true
      } else if (HUNDRED.has(x)) {
        cur = (cur || 1) * 100
        sawNumber = true
      } else if (x === 'k' && sawNumber) {
        total += (cur || 1) * 1e3
        cur = 0
      } else if (x in SCALE) {
        total += (cur || 1) * SCALE[x]
        cur = 0
        sawNumber = true
      } else if (CONNECT.has(x) && i + 1 < tokens.length && isNumberWord(tokens[i + 1].text) && sawNumber) {
        // "two lakh and fifty thousand"
      } else break
      i++
    }
    // A trailing connector that was not followed by a number is not part of the run.
    runs.push({ start, end: i, value: Math.round(total + cur) })
  }
  return runs
}

function dateParts(y: number, m: number, d: number): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${y}-${p(m)}-${p(d)}`
}

function addDaysTo(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

/** Whole-word / whole-name matching of the project's vendors and phases against the spoken words. */
const GENERIC = new Set(['structure', 'phase', 'work', 'works', 'and', 'the', 'store', 'supplier', 'company', 'contractor', 'services', 'service', 'godown'])

const URDU_LETTER = /[\u0600-\u06FF]/
const URDU_SOUND: Record<string, string> = {
  ب: 'b', پ: 'p', ت: 't', ٹ: 't', ط: 't', ث: 's', س: 's', ص: 's', ز: 's', ذ: 's', ض: 's', ظ: 's', ژ: 's', ش: 's', ج: 'j', چ: 'c', خ: 'k', ک: 'k', ق: 'k',
  د: 'd', ڈ: 'd', ر: 'r', ڑ: 'r', غ: 'g', گ: 'g', ف: 'f', ل: 'l', م: 'm', ن: 'n', ں: 'n', و: 'v',
}

/** The consonant skeleton of a word, so a name said in Urdu script ("اعوان اسٹیل") meets the same name written in English ("Awan Steel"). */
function sound(word: string): string {
  let out = ''
  if (URDU_LETTER.test(word)) {
    for (const ch of word) out += URDU_SOUND[ch] ?? ''
  } else {
    const w = word
      .replace(/tion|sion/g, 'sn')
      .replace(/ph/g, 'f')
      .replace(/sh|ch(?!$)/g, (m) => (m === 'sh' ? 's' : 'c'))
    for (const ch of w) {
      if ('aeiouyh'.includes(ch)) continue
      out += ch === 'w' ? 'v' : ch === 'q' || ch === 'x' ? 'k' : ch === 'z' ? 's' : ch === 'c' ? 'k' : ch
    }
  }
  return out.replace(/(.)\1+/g, '$1')
}

function bestByWords<T extends { name: string }>(tokens: Token[], items: T[]): { item: T; words: Set<string> } | undefined {
  const said = new Set(tokens.map((t) => t.text))
  const bySound = new Map<string, string[]>() // sound of a spoken word -> the spoken words, when script differs from the name's
  for (const t of tokens) {
    const k = sound(t.text)
    if (k.length >= 2) bySound.set(k, [...(bySound.get(k) ?? []), t.text])
  }
  let best: { item: T; words: Set<string>; score: number; weight: number } | undefined
  for (const item of items) {
    const words = norm(item.name).match(/[\p{L}\p{M}\p{N}]+/gu)?.filter((w) => w.length >= 3) ?? []
    if (words.length === 0) continue
    const heard = new Set<string>() // the spoken words that stand for this item's words
    const hit = words.filter((w) => {
      if (said.has(w)) {
        heard.add(w)
        return true
      }
      const spoken = w.length >= 4 ? bySound.get(sound(w))?.filter((x) => URDU_LETTER.test(x) !== URDU_LETTER.test(w)) : undefined
      spoken?.forEach((x) => heard.add(x))
      return !!spoken?.length
    })
    const strong = hit.filter((w) => !GENERIC.has(w) && w.length >= 4)
    if (strong.length === 0) continue
    const score = hit.length / words.length
    if (score < 0.5) continue
    const weight = hit.join('').length
    if (!best || score > best.score || (score === best.score && weight > best.weight)) best = { item, words: heard, score, weight }
  }
  return best && { item: best.item, words: best.words }
}

export function parseVoicePayment(text: string, ctx: VoiceContext): VoiceParsed {
  const out: VoiceParsed = {}
  const tokens = tokenize(text)
  if (tokens.length === 0) return out
  const use = (from: number, to: number) => {
    for (let i = from; i < to; i++) tokens[i].used = true
  }

  // ----- numbers: quantity (followed by a unit), date parts, and the amount -----
  const runs = numberRuns(tokens)
  const spare: Run[] = []
  for (const r of runs) {
    const next = tokens[r.end]?.text
    const prev = tokens[r.start - 1]?.text
    if (next && next in UNIT_WORDS && r.value > 0 && !out.quantity) {
      out.quantity = r.value
      out.unit = UNIT_WORDS[next]
      use(r.start, r.end + 1)
    } else if (next && next in MONTHS && r.value >= 1 && r.value <= 31) {
      const [y, mm] = ctx.today.split('-').map(Number)
      const month = MONTHS[next]
      const d = dateParts(month > mm ? y - 1 : y, month, r.value)
      out.date = d
      use(r.start, r.end + 1)
    } else if ((next === 'days' && tokens[r.end + 1]?.text === 'ago') || ((next === 'din' || next === 'دن') && ['pehle', 'pehlay', 'پہلے'].includes(tokens[r.end + 1]?.text ?? ''))) {
      out.date = addDaysTo(ctx.today, -r.value)
      use(r.start, r.end + 2)
    } else if (r.value > 0 && !(prev === 'phase')) spare.push(r)
  }
  const withCurrency = spare.find((r) => CURRENCY.has(tokens[r.start - 1]?.text ?? '') || CURRENCY.has(tokens[r.end]?.text ?? ''))
  const amountRun = withCurrency ?? [...spare].sort((a, b) => b.value - a.value)[0]
  if (amountRun) {
    out.amount = amountRun.value
    use(amountRun.start, amountRun.end)
    if (CURRENCY.has(tokens[amountRun.end]?.text ?? '')) tokens[amountRun.end].used = true
    if (CURRENCY.has(tokens[amountRun.start - 1]?.text ?? '')) tokens[amountRun.start - 1].used = true
  }

  // ----- date words -----
  tokens.forEach((t, i) => {
    if (t.text === 'today' || t.text === 'aaj' || t.text === 'آج') {
      out.date ??= ctx.today
      t.used = true
    } else if (t.text === 'yesterday' || t.text === 'kal' || t.text === 'کل') {
      out.date ??= addDaysTo(ctx.today, -1)
      t.used = true
    } else if (t.text === 'parson' || t.text === 'پرسوں') {
      out.date ??= addDaysTo(ctx.today, -2)
      t.used = true
    } else if (t.text === 'before' && tokens[i + 1]?.text === 'yesterday') {
      out.date = addDaysTo(ctx.today, -2)
      use(i, i + 2)
    }
  })

  // ----- how it was paid -----
  const bank = tokens.some((t) => BANK_WORDS.has(t.text))
  const cash = tokens.some((t) => CASH_WORDS.has(t.text))
  if (bank !== cash) out.mode = bank ? 'bank' : 'cash'
  else if (bank && cash) out.mode = tokens.findIndex((t) => BANK_WORDS.has(t.text)) < tokens.findIndex((t) => CASH_WORDS.has(t.text)) ? 'bank' : 'cash'
  tokens.forEach((t) => {
    if (BANK_WORDS.has(t.text) || CASH_WORDS.has(t.text)) t.used = true
  })

  // ----- who and what -----
  const vendor = bestByWords(tokens, ctx.vendors)
  if (vendor) {
    out.vendorId = vendor.item.id
    out.vendorName = vendor.item.name
    tokens.forEach((t) => vendor.words.has(t.text) && (t.used = true))
  }
  const phase = bestByWords(tokens, ctx.phases)
  if (phase) {
    out.phaseId = phase.item.id
    out.phaseName = phase.item.name
    tokens.forEach((t) => phase.words.has(t.text) && (t.used = true))
  }

  // ----- category -----
  const material: MaterialType | undefined = tokens.map((t) => MATERIAL_WORDS[t.text]).find(Boolean)
  const unitSaysMaterial = out.unit === 'bag' || out.unit === 'cft' || out.unit === 'ton'
  if (material || /\bmaterial\b|میٹیریل/i.test(text)) {
    out.category = 'material'
    if (material) out.materialType = material
  } else {
    const rule = CATEGORY_RULES.find((c) => c.re.test(text))
    if (rule) out.category = rule.category
    else if (unitSaysMaterial) out.category = 'material'
  }

  // ----- purpose: what is left once the known parts are taken out -----
  const left = tokens.filter((t) => !t.used && !FILLER.has(t.text) && !isNumberWord(t.text)).map((t) => t.text)
  const purpose = left.join(' ').trim()
  // A vendor's name can contain the item ("Awan Steel Sariya"): the item is still what was bought.
  const item = purpose || tokens.find((t) => MATERIAL_WORDS[t.text])?.text || ''
  if (item) out.purpose = item.charAt(0).toUpperCase() + item.slice(1)

  return out
}

/** True when the text gave at least an amount or a vendor, so there is something worth filling in. */
export const hasVoiceFields = (v: VoiceParsed): boolean => v.amount !== undefined || v.vendorId !== undefined || v.purpose !== undefined || v.quantity !== undefined
