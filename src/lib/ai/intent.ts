/**
 * v171 — PROMPT INTELLIGENCE LAYER (owner order: "ai agent prompt bujhte
 * parenа, ki dhoroner app banate hobe setao bujhe na, weird reply dey").
 *
 * Every /api/agent prompt now passes through THIS layer BEFORE any model:
 *   1. LANGUAGE — Bengali (স্ক্রিপ্ট), Banglish (transliteration), Hindi,
 *      English detected by script + keyword scoring.
 *   2. INTENT — build / fix / question / chat (multi-language keyword map).
 *   3. APP SPEC — the app TYPE is extracted (ecommerce, school, chat, todo,
 *      delivery, dashboard…) even when the prompt is Bengali or vague.
 *   4. NORMALIZED SPEC — a crisp English engineering spec is prepended to
 *      the run so even a mid-size model cannot drift: app type, platform,
 *      the mandatory 4 parts, and the reply-language rule.
 *   5. CLARIFY-ONCE — only when the message is a greeting/noise with no
 *      action verb, the agent answers with a short capability menu IN THE
 *      USER'S LANGUAGE instead of a weird model reply (5ms, zero tokens).
 *
 * Everything is RAM-cached by prompt hash → repeat calls answer in <5ms.
 */
import { ramGetOr } from '../ram-cache'

export type PromptLang = 'bengali' | 'banglish' | 'hindi' | 'english'
export type PromptIntent = 'build' | 'fix' | 'question' | 'chat'

export interface AppSpec {
  appType: string
  platform: 'web' | 'flutter' | 'react-native' | 'desktop' | 'auto'
  features: string[]
}

export interface PromptIntentResult {
  lang: PromptLang
  intent: PromptIntent
  spec: AppSpec
  /** English spec block prepended to the agent system context. */
  specBlock: string
  /** TRUE → the route answers with `clarifyReply` itself (no model call). */
  needClarify: boolean
  /** Clarification/menu text in the USER'S language. */
  clarifyReply: string
  /** Possibly-augmented prompt (original + normalized intent line). */
  promptForRun: string
  cached: boolean
}

/* ── language detection ─────────────────────────────────────────────────── */

const BENGALI_RE = /[\u0980-\u09FF]/
const DEVANAGARI_RE = /[\u0900-\u097F]/

const BANGLISH_MARKERS = [
  'amar', 'amr', 'banaw', 'banao', 'bana', 'banan', 'banao', 'banccho', 'banaben',
  'koro', 'kore', 'koren', 'koro', 'dao', 'dibe', 'dawa', 'chai', 'chay', 'chahiye',
  'ekta', 'akta', 'kori', 'korbo', 'korbe', 'hobe', 'hobena', 'kaj', 'korce',
  'app', 'site', 'web', 'thik', 'thik-koro', 'bug', 'problem', 'sob', 'shob',
  'dorkar', 'lagbe', 'chao', 'paro', 'parse', 'keno', 'ki', 'kivabe', 'kemon',
  'bhalo', 'valo', 'kotha', 'bole', 'likho', 'dekho', 'dekhaw', 'ami', 'tumi',
]

function detectLang(text: string): PromptLang {
  if (BENGALI_RE.test(text)) return 'bengali'
  if (DEVANAGARI_RE.test(text)) return 'hindi'
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean)
  if (!words.length) return 'english'
  let hits = 0
  for (const w of words) if (BANGLISH_MARKERS.includes(w)) hits++
  return hits / Math.max(3, words.length) > 0.18 ? 'banglish' : 'english'
}

/* ── intent classification ──────────────────────────────────────────────── */

const BUILD_WORDS = [
  // english
  'build', 'create', 'make', 'develop', 'generate', 'design', 'implement', 'start a new',
  // banglish / bengali transliteration
  'bana', 'banaw', 'banao', 'banan', 'banaben', 'toiri', 'create koro', 'banai',
  // bengali script
  'বানাও', 'বানান', 'বানাবে', 'তৈরি', 'তৈরী', 'বানাই', 'চাই', 'লাগবে', 'দাও', 'দিবে',
]
const FIX_WORDS = [
  'fix', 'repair', 'debug', 'error', 'bug', 'broken', 'not working', 'crash', 'fails',
  'thik koro', 'thik korun', 'kaj kore na', 'kaj korche na', 'problem',
  'ঠিক', 'কাজ করে না', 'সমস্যা', 'সমাধান', 'এরর', 'ভুল',
]
const QUESTION_WORDS = [
  'what', 'how', 'why', 'explain', 'tell me', 'can you', 'kivabe', 'keno', 'ki bhabe',
  'কিভাবে', 'কেন', 'কী', 'কি', 'বুঝতে', 'explain koro', 'bujhao',
]

function containsAny(text: string, words: string[]): boolean {
  const low = text.toLowerCase()
  return words.some((w) => low.includes(w))
}

function classifyIntent(text: string): PromptIntent {
  const low = text.toLowerCase()
  const isQuestiony = containsAny(text, QUESTION_WORDS)
  if (containsAny(text, BUILD_WORDS) && !(isQuestiony && low.length > 120 && !containsAny(text, BUILD_WORDS.slice(0, 8)))) return 'build'
  if (containsAny(text, FIX_WORDS)) return 'fix'
  if (isQuestiony) return 'question'
  // trailing "？" / "?" without action verbs → question
  if (/\?|？|\?$/.test(text.trim()) && text.trim().length < 200) return 'question'
  // default: short social/greeting → chat; longer structured text → treat as build
  if (text.trim().length < 40 && !containsAny(text, BUILD_WORDS)) return 'chat'
  return 'build'
}

/* ── app-spec extraction ────────────────────────────────────────────────── */

interface TypeDef { type: string; en: string; keys: string[] }

const APP_TYPES: TypeDef[] = [
  { type: 'ecommerce', en: 'e-commerce store (products, cart, checkout, orders, admin order management)', keys: ['ecommerce', 'e-commerce', 'ই-কমার্স', 'ইকমার্স', 'shop', 'store', 'স্টোর', 'দোকান', 'বিক্রি', 'cart', 'কার্ট', 'grocery', 'super', 'অনলাইন দোকান', 'ব্যবসা'] },
  { type: 'restaurant', en: 'restaurant / food ordering app (menu, cart, order tracking)', keys: ['restaurant', 'food', 'খাবার', 'রেস্টুরেন্ট', 'রেস্টোরেন্ট', 'cafe', 'menu', 'মেনু', 'delivery food', 'খাবার অর্ডার'] },
  { type: 'school', en: 'school / education management (students, classes, attendance, results, fees, admin)', keys: ['school', 'স্কুল', 'student', 'ছাত্র', 'education', 'শিক্ষা', 'attendance', 'হাজিরা', 'result', 'রেজাল্ট', 'college', 'madrasa'] },
  { type: 'chat', en: 'real-time chat / messaging app (auth, contacts, conversations, presence)', keys: ['chat', 'messaging', 'মেসেজ', 'চ্যাট', 'whatsapp', 'messenger'] },
  { type: 'todo', en: 'task / to-do productivity app (tasks, categories, due dates, progress)', keys: ['todo', 'to-do', 'task', 'কাজের তালিকা', 'reminder', 'productivity', 'নোট', 'note'] },
  { type: 'dashboard', en: 'analytics dashboard (charts, KPIs, filters, reports)', keys: ['dashboard', 'ড্যাশবোর্ড', 'analytics', 'chart', 'admin panel', 'report'] },
  { type: 'portfolio', en: 'portfolio / personal brand website (hero, projects, contact)', keys: ['portfolio', 'personal site', 'cv', 'resume', 'পোর্টফোলিও'] },
  { type: 'blog', en: 'blog / content site (posts, categories, comments, admin editor)', keys: ['blog', 'ব্লগ', 'news', 'খবর', 'magazine', 'article'] },
  { type: 'booking', en: 'booking / appointment app (slots, calendar, confirmation, admin schedule)', keys: ['booking', 'appointment', 'বুকিং', 'hotel', 'হোটেল', 'doctor', 'ডাক্তার', 'appointment app', 'ticket', 'টিকিট', 'রুম বুকিং'] },
  { type: 'delivery', en: 'delivery / courier app (parcels, riders, tracking, admin dispatch)', keys: ['delivery', 'courier', 'ডেলিভারি', 'shipping', 'parcel', 'পার্সেল', 'ট্র্যাকিং'] },
  { type: 'game', en: 'browser game (score, levels, restart, leaderboard)', keys: ['game', 'খেলা', 'puzzle', 'quiz', 'কুইজ'] },
  { type: 'finance', en: 'personal finance / expense tracker (accounts, transactions, charts, budgets)', keys: ['finance', 'expense', 'খরচ', 'budget', 'wallet', 'ব্যাংক', 'bank', 'money', 'টাকা', 'হিসাব', 'লেনদেন'] },
  { type: 'social', en: 'social network (profiles, posts, likes, follows, feed)', keys: ['social', 'facebook', 'instagram', 'feed', 'follow'] },
  { type: 'landing', en: 'marketing landing page (hero, features, pricing, contact form)', keys: ['landing', 'marketing site', 'business site', 'company site', 'ওয়েবসাইট'] },
  { type: 'inventory', en: 'inventory / POS management (stock, sales, suppliers, barcode-ish entry, admin)', keys: ['inventory', 'stock', 'pos', 'মাল়ামাল', 'warehouse'] },
  { type: 'crm', en: 'CRM (leads, customers, follow-ups, admin pipeline)', keys: ['crm', 'lead', 'customer management'] },
  { type: 'video', en: 'video / media streaming app (catalog, player, playlists)', keys: ['video', 'youtube', 'movie', 'সিনেমা', 'stream'] },
  { type: 'marketplace', en: 'two-sided marketplace (sellers, buyers, listings, reviews, admin)', keys: ['marketplace', 'classified', 'olx', 'bikri'] },
]

function detectAppType(text: string): TypeDef {
  const low = text.toLowerCase()
  let best: TypeDef = { type: 'general', en: 'full product web app', keys: [] }
  let bestScore = 0
  for (const t of APP_TYPES) {
    let score = 0
    for (const k of t.keys) if (low.includes(k)) score += k.length > 5 ? 2 : 1
    if (score > bestScore) { bestScore = score; best = t }
  }
  return best
}

function detectPlatform(text: string): AppSpec['platform'] {
  const low = text.toLowerCase()
  if (/flutter|android|apk|অ্যান্ড্রয়েড|মোবাইল অ্যাপ|mobile app/.test(low)) return 'flutter'
  if (/react native|ios app/.test(low)) return 'react-native'
  if (/electron|desktop|exe/.test(low)) return 'desktop'
  if (/web|website|site|ওয়েব|ওয়েবসাইট|browser/.test(low)) return 'web'
  return 'auto'
}

/* ── clarify-once (kills weird replies on greetings/noise) ─────────────── */

const CLARIFY_MENU: Record<PromptLang, string> = {
  bengali: 'আমি Cloud Agent — আপনার অ্যাপ বিল্ডার। বলুন কী বানাতে চান, আমি সম্পূর্ণ অ্যাপ বানিয়ে দেব (ফ্রন্টএন্ড + ব্যাকএন্ড + ডাটাবেস + অ্যাডমিন প্যানেল একসাথে)। যেমন:\n• "একটা ই-কমার্স স্টোর বানাও"\n• "স্কুল ম্যানেজমেন্ট অ্যাপ বানাও"\n• "রেস্টুরেন্ট অর্ডারিং অ্যাপ বানাও"\n\nআপনার কী ধরনের অ্যাপ দরকার?',
  banglish: 'Ami Cloud Agent — apnar app builder. Bolen ki banate chan, ami shompurno app baniye debo (frontend + backend + database + admin panel ekbonge). Jemon: "ekta ecommerce store banaw", "school management app banaw", "restaurant ordering app banaw". Apnar ki dhoroner app dorkar?',
  hindi: 'मैं Cloud Agent हूँ — आपका ऐप बिल्डर। बताइए क्या बनाना है, मैं पूरा ऐप बना दूँगा (frontend + backend + database + admin panel एक साथ)। जैसे: "एक ई-कॉमर्स स्टोर बनाओ", "स्कूल मैनेजमेंट ऐप बनाओ"। आपको कैसा ऐप चाहिए?',
  english: 'I am Cloud Agent — your app builder. Tell me WHAT to build and I ship the complete product (frontend + backend + database + admin panel in one pass). For example: "build an e-commerce store", "build a school management app", "build a restaurant ordering app". What kind of app do you need?',
}

/* ── main entry ─────────────────────────────────────────────────────────── */

export async function analyzePrompt(prompt: string): Promise<PromptIntentResult> {
  const key = `intent:v1:${Buffer.from(prompt).toString('base64').slice(0, 220)}`
  const cached = await ramGetOr<PromptIntentResult>(key, 10 * 60_000, async () => computeIntent(prompt), 60_000)
  return { ...(cached as PromptIntentResult), cached: true }
}

function computeIntent(prompt: string): PromptIntentResult {
  const trimmed = prompt.trim()
  const lang = detectLang(trimmed)
  const intent = classifyIntent(trimmed)
  const type = detectAppType(trimmed)
  const platform = detectPlatform(trimmed)

  const spec: AppSpec = {
    appType: type.type,
    platform,
    features: [],
  }

  const isGreetingNoise =
    (intent === 'chat') &&
    (trimmed.length < 40) &&
    !containsAny(trimmed, BUILD_WORDS) &&
    !containsAny(trimmed, FIX_WORDS)

  const needClarify = isGreetingNoise || (intent === 'chat' && trimmed.length < 12)
  const clarifyReply = CLARIFY_MENU[lang]

  const specLines: string[] = []
  if (intent === 'build' || intent === 'fix') {
    specLines.push(`RUN MODE: ${intent.toUpperCase()}`)
    specLines.push(`APP TYPE (detected): ${type.en}`)
    if (platform !== 'auto') specLines.push(`PLATFORM: ${platform}`)
    specLines.push(`REPLY LANGUAGE: the user writes in ${lang.toUpperCase()} — progress notes, summaries and explanations MUST be in the user's language (keep code, file names, commands and technical terms in English).`)
    if (intent === 'build') {
      specLines.push('DELIVERY CONTRACT: complete product in ONE run — user frontend + backend server + database + admin panel + README, all four parts, no placeholders.')
    }
  }
  const specBlock = specLines.length ? `[CLOUD AGENT PROMPT-INTELLIGENCE v171]\n${specLines.join('\n')}` : ''

  const promptForRun = specBlock ? `${trimmed}\n\n${specBlock}` : trimmed

  return { lang, intent, spec, specBlock, needClarify, clarifyReply, promptForRun, cached: false }
}

/** 5ms-visible stats for /api/lanes + admin channel. */
export function intentStats() {
  return { version: 'v171', cache: 'ram' }
}
