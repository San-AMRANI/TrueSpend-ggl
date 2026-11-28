const BANK_NOTIFICATION_PREFIX_RE = /^\[Bank notification:[^\]]*\]\s*/i;
const CURRENCY_TOKEN = '(?:MAD|DH|Dhs|EUR|€|USD|\\$|GBP|£)';
const NUMBER_TOKEN = '(?:[0-9]{1,3}(?:[\\s.,][0-9]{3})+(?:[.,][0-9]{1,2})?|[0-9]+(?:[.,][0-9]{1,2})?)';

const AMOUNT_WITH_CURRENCY_RE = new RegExp(
  `(?:\\b(?:de|d'|of|for|montant|amount|pour)\\s+)?(?:${CURRENCY_TOKEN}\\s*${NUMBER_TOKEN}|${NUMBER_TOKEN}\\s*${CURRENCY_TOKEN})(?!\\w)`,
  'gi'
);

const LEADING_PAYMENT_BOILERPLATE_RE =
  /^(?:(?:paiement|achat|payment|purchase|card\s+payment|debit|d[eé]bit|transaction|op[eé]ration|retrait)\s*(?:par\s+carte|bancaire|carte|tpe|en\s+ligne|online|contactless|sans\s+contact)?\s*(?:de|d'|of|for)?\s*)?(?:chez(?:\s+le)?|at|to|vers|aupr[eè]s\s+de)\s+/i;

function normalizeWhitespace(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-:|.,;–—]+/, '')
    .replace(/[\s\-:|.,;–—]+$/, '')
    .trim();
}

export function stripBankNotificationNoise(raw: string): string {
  let cleaned = (raw || '').replace(BANK_NOTIFICATION_PREFIX_RE, '').trim();
  if (!cleaned) return '';

  // Legacy server format appended " | <merchant>" at the end.
  const pipeIndex = cleaned.lastIndexOf('|');
  if (pipeIndex !== -1) {
    const trailing = normalizeWhitespace(cleaned.slice(pipeIndex + 1));
    if (trailing.length >= 2) {
      cleaned = trailing;
    } else {
      cleaned = cleaned.slice(0, pipeIndex).trim();
    }
  }

  // Strip currency + amount fragments (e.g., "de 12 MAD", "$1,250.50", "€48,90").
  cleaned = cleaned.replace(AMOUNT_WITH_CURRENCY_RE, ' ');
  cleaned = normalizeWhitespace(cleaned);

  // Strip boilerplate prefixes like "Paiement chez " / "Payment at " when merchant follows.
  const withoutBoilerplate = normalizeWhitespace(cleaned.replace(LEADING_PAYMENT_BOILERPLATE_RE, ''));
  if (withoutBoilerplate.length >= 2) {
    cleaned = withoutBoilerplate;
  }

  return normalizeWhitespace(cleaned).slice(0, 120);
}

export function formatCleanBankNotificationNotes(input: {
  merchant?: string | null;
  notes?: string | null;
  fallbackLabel?: string | null;
}): string {
  const merchantClean = input.merchant ? stripBankNotificationNoise(input.merchant) : '';
  if (merchantClean) {
    return merchantClean;
  }

  const notesClean = input.notes ? stripBankNotificationNoise(input.notes) : '';
  if (notesClean) {
    return notesClean;
  }

  const fallbackClean = input.fallbackLabel ? normalizeWhitespace(input.fallbackLabel) : '';
  return fallbackClean || 'Bank transaction';
}

export function cleanDisplayTransactionNote(rawNotes?: string | null): string {
  if (!rawNotes) return '';
  if (!BANK_NOTIFICATION_PREFIX_RE.test(rawNotes)) {
    return rawNotes;
  }
  const cleaned = stripBankNotificationNoise(rawNotes);
  return cleaned || 'Bank transaction';
}
