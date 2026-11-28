import {
  gemini,
  PRIMARY_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  isModelQuotaExhausted,
  markModelQuotaExhausted,
  MODEL_FLASH_LATEST,
} from './GeminiClient.js';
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

export function parseNumber(value: string): number | null {
  let clean = value.replace(/\s/g, '').replace(/[^\d.,-]/g, '');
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
  }
  const amount = Number(clean);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

export function fallbackParse(text: string): BankNotificationProposal {
  const numPattern =
    '([0-9]{1,3}(?:[\\s.,][0-9]{3})+(?:[.,][0-9]{1,2})?(?!\\d)|[0-9]+(?:[.,][0-9]{1,2})?)';
  const amountMatch =
    text.match(new RegExp(`(?:MAD|DH|Dhs|EUR|€|USD|\\$|GBP|£)\\s*${numPattern}`, 'i')) ||
    text.match(new RegExp(`${numPattern}\\s*(?:MAD|DH|Dhs|EUR|€|USD|\\$|GBP|£)`, 'i')) ||
    text.match(
      new RegExp(
        `(?:amount|montant|total|purchase|achat|paiement|payment|d[eé]bit|debit|virement)\\s*(?:de|:)?\\s*${numPattern}`,
        'i'
      )
    );
  const amount = amountMatch ? parseNumber(amountMatch[1]) : null;
  const lower = text.toLowerCase();
  const isCardSpend = /\b(credit\s*card|carte\s*(?:de\s*)?cr[eé]dit|debit\s*card|carte\s*bancaire|paiement|achat|purchase|spent|d[eé]bit[eé]?)\b/i.test(
    lower
  );
  const isIncome =
    !isCardSpend &&
    /\b(received|deposit|credited|cr[eé]dit[eé]|salary|salaire|recu|reçu|virement\s+re[cç]u|remboursement|refund)\b/i.test(
      lower
    );
  const category = normalizeCategory(
    /restaurant|cafe|coffee|meal|food|glovo|delivery/i.test(lower)
      ? '🍔 Dining & Takeaway'
      : /carrefour|marjane|grocery|supermarket|bim/i.test(lower)
      ? '🛒 Groceries'
      : /taxi|uber|fuel|station|tram|train|parking/i.test(lower)
      ? '🚗 Transportation'
      : /netflix|spotify|internet|phone|telecom|inwi|orange|iam/i.test(lower)
      ? '📱 Telecom & Subscriptions'
      : /pharmacy|medical|doctor|hospital/i.test(lower)
      ? '🩺 Health & Medical'
      : '⚠️ Unexpected'
  );
  const merchantMatch = text.match(
    /\b(?:at|chez(?:\s+le)?|merchant|commercant|commerçant)\b\s+([^,\n.;]+)/i
  );
  const merchant = merchantMatch?.[1]?.trim() || null;
  const currency = /(?:€|\bEUR\b)/i.test(text)
    ? 'EUR'
    : /(?:\$|\bUSD\b)/i.test(text)
    ? 'USD'
    : /(?:£|\bGBP\b)/i.test(text)
    ? 'GBP'
    : 'MAD';
  return {
    amount,
    currency,
    type: isIncome ? 'Income' : 'Expense',
    transactionDate: new Date().toISOString().slice(0, 10),
    merchant,
    category: isIncome ? '📥 Income' : category,
    confidence: amount ? 70 : 20,
    notes: formatCleanBankNotificationNotes({ merchant, notes: text }),
  };
}

export async function parseBankNotification(text: string): Promise<BankNotificationProposal> {
  const raw = text.trim().slice(0, 5_000);
  const fallback = fallbackParse(raw);
  const prompt = `Analyze this bank or wallet notification and extract one transaction.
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
 "notes": "short clean merchant or description (e.g. 'Boca Oracle') without amount, currency, or app package name"
}`;

  const models = isModelQuotaExhausted(PRIMARY_GEMINI_MODEL)
    ? [FALLBACK_GEMINI_MODEL, MODEL_FLASH_LATEST]
    : [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL, MODEL_FLASH_LATEST];

  for (const model of models) {
    try {
      const response = await gemini.models.generateContent({
        model,
        contents: { text: prompt },
        config: { responseMimeType: 'application/json', temperature: 0.1 },
      });
      const parsed = JSON.parse((response.text || '{}').trim());
      const amount =
        typeof parsed.amount === 'number' && parsed.amount > 0 ? parsed.amount : fallback.amount;
      const type = parsed.type === 'Income' ? 'Income' : 'Expense';
      const merchant =
        typeof parsed.merchant === 'string' && parsed.merchant.trim()
          ? parsed.merchant.trim()
          : fallback.merchant;
      const rawNotes =
        typeof parsed.notes === 'string' && parsed.notes.trim() ? parsed.notes.trim() : fallback.notes;
      return {
        amount,
        currency: typeof parsed.currency === 'string' ? parsed.currency.toUpperCase().slice(0, 8) : fallback.currency,
        type,
        transactionDate:
          typeof parsed.transactionDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.transactionDate)
            ? parsed.transactionDate
            : fallback.transactionDate,
        merchant,
        category: normalizeCategory(type === 'Income' ? '📥 Income' : (parsed.category || fallback.category)),
        confidence: typeof parsed.confidence === 'number'
          ? Math.max(0, Math.min(100, parsed.confidence))
          : fallback.confidence,
        notes: formatCleanBankNotificationNotes({ merchant, notes: rawNotes }),
      };
    } catch (error: any) {
      if (error?.status === 429 || String(error?.message || '').includes('429')) {
        markModelQuotaExhausted(model, 1000 * 60 * 30);
      }
    }
  }
  return fallback;
}
