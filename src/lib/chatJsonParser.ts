export interface ParsedStructuredAiContent {
  reply: string;
  actions: any[];
  suggestions: string[];
}

const REPLY_FIELD_KEYS = [
  'reply',
  '',
  'response',
  'message',
  'text',
  'answer',
  'content',
  'summary',
  'output',
] as const;

/**
 * Strips `<think>...</think>` reasoning blocks emitted by reasoning models
 * before their JSON or markdown answer.
 */
export function stripAiThinkingTags(raw: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

function stripOuterCodeFences(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export function unescapeJsonSlice(rawSlice: string): string {
  return rawSlice
    .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\');
}

function extractBalancedJsonArray(source: string, keyName: string): any[] | null {
  const keyRegex = new RegExp(`"${keyName}"\\s*:\\s*\\[`);
  const match = keyRegex.exec(source);
  if (!match || match.index === undefined) return null;

  const arrayStart = source.indexOf('[', match.index);
  if (arrayStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = arrayStart; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        const candidate = source.slice(arrayStart, i + 1);
        try {
          const parsed = JSON.parse(candidate);
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function pickReplyStringFromObject(obj: Record<string, unknown>): string | null {
  for (const key of REPLY_FIELD_KEYS) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && typeof obj[key] === 'string') {
      return obj[key] as string;
    }
  }

  // Fallback for unexpected single-key or action-carrying payloads where the model renamed "reply"
  const keys = Object.keys(obj);
  const looksStructured =
    Array.isArray(obj.actions) ||
    Array.isArray(obj.suggestions) ||
    keys.length === 1;

  if (looksStructured) {
    for (const key of keys) {
      if (key === 'actions' || key === 'suggestions' || key === 'metadata') continue;
      if (typeof obj[key] === 'string' && (obj[key] as string).trim().length > 0) {
        return obj[key] as string;
      }
    }
  }

  return null;
}

function extractTailActionsAndSuggestions(
  tailRaw: string,
  baseActions: any[],
  baseSuggestions: string[],
): { actions: any[]; suggestions: string[] } {
  let extractedActions = baseActions;
  let extractedSuggestions = baseSuggestions;

  const cleanedTail = tailRaw.replace(/^\s*,\s*/, '').trim();
  if (!cleanedTail) {
    return { actions: extractedActions, suggestions: extractedSuggestions };
  }

  try {
    const parsedTail = JSON.parse(`{ ${cleanedTail}`);
    if (!extractedActions.length && Array.isArray(parsedTail.actions)) {
      extractedActions = parsedTail.actions;
    }
    if (Array.isArray(parsedTail.suggestions) && parsedTail.suggestions.length > 0) {
      extractedSuggestions = parsedTail.suggestions.map(String);
    }
    return { actions: extractedActions, suggestions: extractedSuggestions };
  } catch {}

  if (!extractedActions.length) {
    const actionsArr = extractBalancedJsonArray(cleanedTail, 'actions');
    if (actionsArr) extractedActions = actionsArr;
  }

  const sugArr = extractBalancedJsonArray(cleanedTail, 'suggestions');
  if (sugArr && sugArr.length > 0) {
    extractedSuggestions = sugArr.map(String);
  }

  return { actions: extractedActions, suggestions: extractedSuggestions };
}

export function looksLikeStructuredAiJson(raw: string): boolean {
  const cleaned = stripOuterCodeFences(stripAiThinkingTags(raw));
  if (!cleaned.startsWith('{')) return false;
  return /"(?:reply|response|message|text|answer|content|summary|output|actions|suggestions|)"\s*:/.test(
    cleaned,
  );
}

/**
 * Extracts user-facing prose, actions, and follow-up suggestions from structured AI JSON
 * responses — including malformed, double-wrapped, empty-key (`""`), or truncated payloads.
 */
export function parseStructuredAiContent(
  rawText: string,
  existingActions: any[] = [],
  existingSuggestions: string[] = [],
  defaultFallbackSuggestions: string[] = [],
  depth = 0,
): ParsedStructuredAiContent {
  const safeExistingActions = Array.isArray(existingActions) ? existingActions : [];
  const safeExistingSuggestions = Array.isArray(existingSuggestions) ? existingSuggestions : [];
  const fallbackSuggestions =
    safeExistingSuggestions.length > 0 ? safeExistingSuggestions : defaultFallbackSuggestions;

  const cleaned = stripOuterCodeFences(stripAiThinkingTags(String(rawText || '')));
  if (!cleaned) {
    return { reply: '', actions: safeExistingActions, suggestions: fallbackSuggestions };
  }

  const resolveSuggestions = (candidate: unknown): string[] => {
    if (Array.isArray(candidate) && candidate.length > 0) {
      return candidate.map(String);
    }
    return fallbackSuggestions;
  };

  // 1. Direct JSON.parse
  try {
    const direct = JSON.parse(cleaned);
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      const rec = direct as Record<string, unknown>;
      const extractedReply = pickReplyStringFromObject(rec);
      const mergedActions =
        safeExistingActions.length > 0
          ? safeExistingActions
          : Array.isArray(rec.actions)
            ? rec.actions
            : [];
      const mergedSuggestions =
        safeExistingSuggestions.length > 0 && safeExistingSuggestions !== defaultFallbackSuggestions
          ? safeExistingSuggestions
          : resolveSuggestions(rec.suggestions);

      if (extractedReply !== null) {
        const innerTrimmed = extractedReply.trim();
        if (depth < 3 && looksLikeStructuredAiJson(innerTrimmed)) {
          return parseStructuredAiContent(
            innerTrimmed,
            mergedActions,
            mergedSuggestions,
            defaultFallbackSuggestions,
            depth + 1,
          );
        }
        return {
          reply: extractedReply,
          actions: mergedActions,
          suggestions: mergedSuggestions,
        };
      }

      // JSON parsed cleanly and has actions/suggestions with no prose string at all
      if (Array.isArray(rec.actions) || Array.isArray(rec.suggestions)) {
        return {
          reply: '',
          actions: mergedActions,
          suggestions: mergedSuggestions,
        };
      }
    }
  } catch {}

  // 2. Outer braces substring JSON.parse
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const boundedCandidate =
    firstBrace !== -1 && lastBrace > firstBrace
      ? cleaned.substring(firstBrace, lastBrace + 1)
      : cleaned;

  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const sub = JSON.parse(boundedCandidate);
      if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
        const rec = sub as Record<string, unknown>;
        const extractedReply = pickReplyStringFromObject(rec);
        if (extractedReply !== null) {
          const mergedActions =
            safeExistingActions.length > 0
              ? safeExistingActions
              : Array.isArray(rec.actions)
                ? rec.actions
                : [];
          const mergedSuggestions = resolveSuggestions(rec.suggestions);
          const innerTrimmed = extractedReply.trim();
          if (depth < 3 && looksLikeStructuredAiJson(innerTrimmed)) {
            return parseStructuredAiContent(
              innerTrimmed,
              mergedActions,
              mergedSuggestions,
              defaultFallbackSuggestions,
              depth + 1,
            );
          }
          return {
            reply: extractedReply,
            actions: mergedActions,
            suggestions: mergedSuggestions,
          };
        }
      }
    } catch {}
  }

  // Use full slice from firstBrace onward so truncated trailing arrays after nested braces aren't chopped
  const jsonCandidate = firstBrace !== -1 ? cleaned.slice(firstBrace) : cleaned;

  // 3. Structural extraction when model emits unescaped inner quotes, empty key `""`,
  //    or gets truncated before closing the JSON object cleanly.
  const leadingKeyMatch = jsonCandidate.match(
    /^\{\s*"(?:reply|response|message|text|answer|content|summary|output|)"\s*:\s*"/,
  );
  const namedKeyMatch =
    leadingKeyMatch ||
    jsonCandidate.match(/"(?:reply|response|message|text|answer|content|summary|output)"\s*:\s*"/);

  if (namedKeyMatch && namedKeyMatch.index !== undefined) {
    const replyContentStart = namedKeyMatch.index + namedKeyMatch[0].length;
    const afterReplyStart = jsonCandidate.slice(replyContentStart);

    const actionsBoundaryMatch = afterReplyStart.match(/"\s*,\s*"actions"\s*:\s*\[/);
    const suggestionsBoundaryMatch = afterReplyStart.match(/"\s*,\s*"suggestions"\s*:\s*\[/);
    const endBraceMatch = afterReplyStart.match(/"\s*\}\s*$/);

    let replyEndOffset = -1;
    let tailStartOffset = -1;

    if (actionsBoundaryMatch && actionsBoundaryMatch.index !== undefined) {
      replyEndOffset = actionsBoundaryMatch.index;
      tailStartOffset = actionsBoundaryMatch.index + 1;
    } else if (suggestionsBoundaryMatch && suggestionsBoundaryMatch.index !== undefined) {
      replyEndOffset = suggestionsBoundaryMatch.index;
      tailStartOffset = suggestionsBoundaryMatch.index + 1;
    } else if (endBraceMatch && endBraceMatch.index !== undefined) {
      replyEndOffset = endBraceMatch.index;
    } else if (leadingKeyMatch) {
      // Truncated mid-response before closing quote/brace — still never dump raw `{"": "` to users
      const strippedPartialEscape = afterReplyStart.replace(/\\+$/, '').replace(/"\s*$/, '');
      return {
        reply: unescapeJsonSlice(strippedPartialEscape).trim(),
        actions: safeExistingActions,
        suggestions: fallbackSuggestions,
      };
    }

    if (replyEndOffset !== -1) {
      const rawReplySlice = afterReplyStart.slice(0, replyEndOffset);
      const extractedReply = unescapeJsonSlice(rawReplySlice).trim();

      const { actions, suggestions } =
        tailStartOffset !== -1
          ? extractTailActionsAndSuggestions(
              afterReplyStart.slice(tailStartOffset),
              safeExistingActions,
              fallbackSuggestions,
            )
          : { actions: safeExistingActions, suggestions: fallbackSuggestions };

      return {
        reply: extractedReply,
        actions,
        suggestions,
      };
    }
  }

  return {
    reply: stripAiThinkingTags(String(rawText || '')).trim(),
    actions: safeExistingActions,
    suggestions: fallbackSuggestions,
  };
}
