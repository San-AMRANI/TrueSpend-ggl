import {
  gemini,
  PRIMARY_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  isGeminiConfigured,
  isModelQuotaExhausted,
  markModelQuotaExhausted,
  MODEL_FLASH_LATEST,
} from './GeminiClient.js';
import {
  isNvidiaConfigured,
  callNvidiaChatCompletion,
  stripNvidiaThinkingTags,
} from './NvidiaClient.js';
import { expenseCategories, normalizeCategory } from '../../src/lib/categories.js';
import { formatCleanBankNotificationNotes } from '../../src/lib/transactionNotes.js';

export interface BankNotificationProposal {
  amount: number | null;
  currency: string;
  type: 'Income' | 'Expense';
  transactionDate: string;
  merchant: string | null;
  category: string;
  confidence: number;
  notes: string;
}

const AI_PARSE_TIMEOUT_MS = 9_000;

const CURRENCY_TOKEN_REGEX =
  '(?:MAD|DH|Dhs?|Dirhams?|EUR|€|USD|\\$|GBP|£|AED|SAR|CAD|CHF|د\\.م\\.?|درهم)';
const NUMBER_PATTERN =
  '([0-9]{1,3}(?:[\\s\\u00A0\\u202F.,][0-9]{3})+(?:[.,][0-9]{1,2})?(?!\\d)|[0-9]+(?:[.,][0-9]{1,2})?)';

const BALANCE_CONTEXT_RE =
  /\b(?:nouveau\s+solde|ancien\s+solde|solde(?:\s+disponible|\s+actuel)?|available\s+balance|current\s+balance|balance|disponible|encours|plafond|limit|رصيد)\b\s*(?:est\s+(?:de|à))?\s*[:\-]?\s*$/i;

const ACTION_CONTEXT_RE =
  /\b(?:paiement|achat|payment|purchase|d[eé]bit|debit|cr[eé]dit|credit|retrait|withdrawal|virement|transfert|transfer|pr[eé]l[eè]vement|prelevement|facture|montant|amount|total|spent|charged|paid|received|re[cç]u|remboursement|refund|cashback|op[eé]ration)\b[^.\n]{0,36}$/i;

const OTP_PROMPT_RE =
  /\b(?:otp|code\s+de\s+(?:validation|confirmation|v[eé]rification|s[eé]curit[eé])|verification\s+code|security\s+code|one[- ]time\s+(?:password|code)|passcode|pin\s+code|cvv|ne\s+(?:le\s+)?partagez\s+(?:jamais|pas)|do\s+not\s+share\s+(?:this|your)\s+code)\b/i;

const COMPLETED_TX_RE =
  /\b(?:effectu[eé]|r[eé]alis[eé]|approuv[eé]|valid[eé]|enregistr[eé]|debited|credited|charged|spent|paid|completed|approved|received|re[cç]u)\b/i;

export function parseNumber(value: string): number | null {
  let clean = value.replace(/[\s\u00A0\u202F]/g, '').replace(/[^\d.,-]/g, '');
  clean = clean.replace(/^-+/, '');
  if (!clean) return null;
  const lastComma = clean.lastIndexOf(',');
  const lastDot = clean.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastDot > lastComma) {
      // US/UK format: 1,250.50
      clean = clean.replace(/,/g, '');
    } else {
      // EU/FR format: 1.250,50
      clean = clean.replace(/\./g, '').replace(',', '.');
    }
  } else if (lastComma !== -1) {
    const decimals = clean.length - lastComma - 1;
    if (decimals === 3 && clean.indexOf(',') === lastComma && clean.slice(0, lastComma).length >= 1) {
      // Thousands separator: 1,250
      clean = clean.replace(/,/g, '');
    } else {
      clean = clean.replace(/,/g, '.');
    }
  } else if (lastDot !== -1) {
    const decimals = clean.length - lastDot - 1;
    if (decimals === 3 && clean.indexOf('.') === lastDot && clean.slice(0, lastDot).length >= 1 && Number(clean.slice(0, lastDot)) >= 1) {
      // Ambiguous 1.250 vs 1.250; keep standard decimal parse unless multiple dots
    }
  }
  const amount = Number(clean);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

interface AmountCandidate {
  amount: number;
  currency: string;
  score: number;
  index: number;
}

function detectCurrencyCode(token?: string | null): string {
  const raw = (token || '').trim();
  if (!raw) return 'MAD';
  if (/€|\bEUR\b/i.test(raw)) return 'EUR';
  if (/\$|\bUSD\b/i.test(raw)) return 'USD';
  if (/£|\bGBP\b/i.test(raw)) return 'GBP';
  if (/\bAED\b/i.test(raw)) return 'AED';
  if (/\bSAR\b/i.test(raw)) return 'SAR';
  if (/\bCAD\b/i.test(raw)) return 'CAD';
  if (/\bCHF\b/i.test(raw)) return 'CHF';
  return 'MAD';
}

function extractBestAmountCandidate(text: string): AmountCandidate | null {
  const candidates: AmountCandidate[] = [];

  const prefixRe = new RegExp(`(${CURRENCY_TOKEN_REGEX})\\s*[+-]?\\s*${NUMBER_PATTERN}`, 'gi');
  for (const match of text.matchAll(prefixRe)) {
    const amount = parseNumber(match[2]);
    if (!amount) continue;
    const idx = match.index ?? 0;
    const before = text.slice(Math.max(0, idx - 48), idx);
    let score = 100;
    if (BALANCE_CONTEXT_RE.test(before)) score -= 120;
    if (ACTION_CONTEXT_RE.test(before)) score += 35;
    candidates.push({ amount, currency: detectCurrencyCode(match[1]), score, index: idx });
  }

  const suffixRe = new RegExp(`[+-]?\\s*${NUMBER_PATTERN}\\s*(${CURRENCY_TOKEN_REGEX})(?!\\w)`, 'gi');
  for (const match of text.matchAll(suffixRe)) {
    const amount = parseNumber(match[1]);
    if (!amount) continue;
    const idx = match.index ?? 0;
    const before = text.slice(Math.max(0, idx - 48), idx);
    let score = 100;
    if (BALANCE_CONTEXT_RE.test(before)) score -= 120;
    if (ACTION_CONTEXT_RE.test(before)) score += 35;
    candidates.push({ amount, currency: detectCurrencyCode(match[2]), score, index: idx });
  }

  if (candidates.length === 0) {
    const keywordRe = new RegExp(
      `(?:amount|montant|total|purchase|achat|paiement|payment|d[eé]bit|debit|retrait|withdrawal|virement|pr[eé]l[eè]vement|op[eé]ration)\\s*(?:par\\s+carte|bancaire|tpe|gab|en\\s+ligne|emis|[eé]mis|de|pour|:)?\\s*(?:de|:)?\\s*[+-]?\\s*${NUMBER_PATTERN}(?!\\s*(?:\\*|x|X){2})`,
      'gi'
    );
    for (const match of text.matchAll(keywordRe)) {
      const amount = parseNumber(match[1]);
      if (!amount) continue;
      const idx = match.index ?? 0;
      const before = text.slice(Math.max(0, idx - 32), idx);
      if (/(?:\b(?:otp|code|pin|ref|r[eé]f|carte|card|compte|iban)\b|\*{2,}|x{3,})/i.test(before.slice(-18))) {
        continue;
      }
      let score = 65;
      if (BALANCE_CONTEXT_RE.test(before)) score -= 50;
      candidates.push({ amount, currency: 'MAD', score, index: idx });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  return candidates[0].score > 0 ? candidates[0] : null;
}

export function fallbackParse(text: string): BankNotificationProposal {
  const cleanText = (text || '').replace(/[\u00A0\u202F]/g, ' ').trim();
  const lower = cleanText.toLowerCase();

  // Reject pure OTP / verification code alerts that don't confirm a completed transaction
  const isPureOtpAlert = OTP_PROMPT_RE.test(cleanText) && !COMPLETED_TX_RE.test(cleanText);
  const candidate = isPureOtpAlert ? null : extractBestAmountCandidate(cleanText);
  const amount = candidate?.amount ?? null;

  const isExplicitRefundOrCredit =
    /\b(remboursement|refund|cashback|retour|annulation|virement\s+re[cç]u|paiement\s+re[cç]u|received|deposit|credited|cr[eé]dit[eé]|salary|salaire|encaissement|versement)\b/i.test(
      lower
    );
  const isOutgoingTransferOrSpend =
    /\b(paiement|achat|purchase|spent|charged|debited|d[eé]bit[eé]?|retrait|withdrawal|pr[eé]l[eè]vement|prelevement|virement\s+[eé]mis|sent|envoy[eé]|pay[eé]|retir[eé]|facture)\b/i.test(
      lower
    );

  const isIncome = isExplicitRefundOrCredit && (!isOutgoingTransferOrSpend || /\b(remboursement|refund|cashback|virement\s+re[cç]u|cr[eé]dit[eé]|credited|salaire|salary)\b/i.test(lower));

  const category = normalizeCategory(
    /restaurant|cafe|café|coffee|meal|food|glovo|deliveroo|mcdo|kfc|burger|pizza|tacos/i.test(lower)
      ? '🍔 Dining & Takeaway'
      : /carrefour|marjane|grocery|supermarket|bim|acima|aswak|kazyon|epicerie/i.test(lower)
      ? '🛒 Groceries'
      : /taxi|uber|indrive|careem|fuel|station|tram|train|oncf|parking|peage|autoroute|afriquia|shell|totalenergies/i.test(lower)
      ? '🚗 Transportation'
      : /netflix|spotify|internet|phone|telecom|inwi|orange|iam|maroc\s+telecom|icloud|apple\.com\/bill|google/i.test(lower)
      ? '📱 Telecom & Subscriptions'
      : /lydec|redal|amend|eau|electricit|facture|utility/i.test(lower)
      ? '🏠 Housing & Utilities'
      : /pharmacy|pharmacie|medical|doctor|hospital|clinique|laboratoire/i.test(lower)
      ? '🩺 Health & Medical'
      : '⚠️ Unexpected'
  );

  const merchantMatch = cleanText.match(
    /\b(?:at|chez(?:\s+le)?|merchant|commercant|commerçant|vers|to)\b\s+([^,\n.;(]+)/i
  );
  let merchant = merchantMatch?.[1]?.trim() || null;
  if (merchant) {
    merchant = merchant.replace(/\b(?:le\s+\d{1,2}\/\d{1,2}.*|solde.*)$/i, '').trim() || null;
  }

  const currency =
    candidate?.currency ||
    (/(?:€|\bEUR\b)/i.test(cleanText)
      ? 'EUR'
      : /(?:\$|\bUSD\b)/i.test(cleanText)
      ? 'USD'
      : /(?:£|\bGBP\b)/i.test(cleanText)
      ? 'GBP'
      : 'MAD');

  return {
    amount,
    currency,
    type: isIncome ? 'Income' : 'Expense',
    transactionDate: new Date().toISOString().slice(0, 10),
    merchant,
    category: isIncome ? '📥 Income' : category,
    confidence: amount ? (candidate && candidate.score >= 100 ? 78 : 65) : 20,
    notes: formatCleanBankNotificationNotes({ merchant, notes: cleanText }),
  };
}

function extractJsonObject(raw: string): Record<string, any> | null {
  const cleaned = stripNvidiaThinkingTags(raw)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AI_PARSE_TIMEOUT')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function mergeParsedWithFallback(
  parsed: Record<string, any>,
  fallback: BankNotificationProposal
): BankNotificationProposal {
  const parsedAmount =
    typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) && parsed.amount > 0
      ? parsed.amount
      : typeof parsed.amount === 'string'
      ? parseNumber(parsed.amount)
      : null;
  const amount = parsedAmount ?? fallback.amount;
  const type = parsed.type === 'Income' ? 'Income' : parsed.type === 'Expense' ? 'Expense' : fallback.type;
  const merchant =
    typeof parsed.merchant === 'string' && parsed.merchant.trim() && parsed.merchant.trim().toLowerCase() !== 'null'
      ? parsed.merchant.trim()
      : fallback.merchant;
  const rawNotes =
    typeof parsed.notes === 'string' && parsed.notes.trim() ? parsed.notes.trim() : fallback.notes;
  const parsedCurrency =
    typeof parsed.currency === 'string' && parsed.currency.trim()
      ? parsed.currency.trim().toUpperCase().slice(0, 8)
      : fallback.currency;

  return {
    amount,
    currency: parsedCurrency,
    type,
    transactionDate:
      typeof parsed.transactionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.transactionDate)
        ? parsed.transactionDate
        : fallback.transactionDate,
    merchant,
    category: normalizeCategory(type === 'Income' ? '📥 Income' : parsed.category || fallback.category),
    confidence:
      typeof parsed.confidence === 'number'
        ? Math.max(0, Math.min(100, parsed.confidence))
        : fallback.confidence,
    notes: formatCleanBankNotificationNotes({ merchant, notes: rawNotes }),
  };
}

export async function parseBankNotification(text: string): Promise<BankNotificationProposal> {
  const raw = text.trim().slice(0, 5_000);
  const fallback = fallbackParse(raw);

  // If this is clearly an uncompleted OTP/verification code prompt, don't ask AI to hallucinate a transaction.
  if (OTP_PROMPT_RE.test(raw) && !COMPLETED_TX_RE.test(raw) && fallback.amount === null) {
    return fallback;
  }

  const prompt = `Analyze this bank or wallet notification and extract one completed transaction (ignore account balances like "Solde" and ignore OTP verification codes unless a completed charge is stated).
Text: ${JSON.stringify(raw)}
Respond ONLY with valid JSON:
{
 "amount": number or null,
 "currency": "MAD",
 "type": "Expense" or "Income",
 "transactionDate": "YYYY-MM-DD",
 "merchant": "merchant or counterparty or null",
 "category": "one of: ${expenseCategories.join(', ')}, 📥 Income",
 "confidence": 0 to 100,
 "notes": "short clean merchant or description (e.g. 'Marjane') without amount, currency, or app package name"
}`;

  // 1. Prefer fast free NVIDIA NIM endpoints first when configured.
  if (isNvidiaConfigured()) {
    const nvidiaCandidates = [
      'z-ai/glm-5.3-flash',
      'nvidia/nemotron-3.5-bolt-e4b',
      'nvidia/nemotron-3.5-lightning-30b-a3b',
    ];
    for (const model of nvidiaCandidates) {
      try {
        const rawResponse = await callNvidiaChatCompletion({
          model,
          systemInstruction:
            'You extract structured transaction data from bank notifications. Reply strictly with one JSON object and no extra text.',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.1,
          maxTokens: 320,
          jsonMode: true,
          enableThinking: false,
          timeoutMs: AI_PARSE_TIMEOUT_MS,
        });
        const parsed = extractJsonObject(rawResponse);
        if (parsed) {
          return mergeParsedWithFallback(parsed, fallback);
        }
      } catch {
        // Try next NVIDIA model or fall through cleanly.
      }
    }
  }

  // 2. Gemini fallback when configured.
  if (isGeminiConfigured()) {
    const models = isModelQuotaExhausted(PRIMARY_GEMINI_MODEL)
      ? [FALLBACK_GEMINI_MODEL, MODEL_FLASH_LATEST]
      : [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL, MODEL_FLASH_LATEST];

    for (const model of models.slice(0, 2)) {
      try {
        const response = await withTimeout(
          gemini.models.generateContent({
            model,
            contents: { text: prompt },
            config: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
          AI_PARSE_TIMEOUT_MS
        );
        const parsed = extractJsonObject(response.text || '{}');
        if (parsed) {
          return mergeParsedWithFallback(parsed, fallback);
        }
      } catch (error: any) {
        if (error?.status === 429 || String(error?.message || '').includes('429')) {
          markModelQuotaExhausted(model, 1000 * 60 * 30);
        }
      }
    }
  }

  return fallback;
}
