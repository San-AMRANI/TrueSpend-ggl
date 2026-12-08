export interface ListenerAppOption {
  packageName: string;
  appName: string;
}

export interface ResolveListenerRuleDraftInput {
  selectedAppPackage?: string;
  manualPackage?: string;
  installedApps?: ListenerAppOption[];
  keywordsInput: string;
  captureAll: boolean;
  keywordMode: 'ANY' | 'ALL';
}

export interface ResolvedListenerRuleDraft {
  packageName: string;
  appLabel: string;
  keywords: string[];
  keywordMode: 'ANY' | 'ALL';
  captureAll: boolean;
}

export type ResolveListenerRuleDraftResult =
  | { ok: true; draft: ResolvedListenerRuleDraft }
  | { ok: false; error: string };

export function isValidAndroidPackageName(packageName: string): boolean {
  const trimmed = String(packageName || '').trim();
  if (!trimmed || trimmed.length > 255) return false;
  const segments = trimmed.split('.');
  if (segments.length < 2) return false;
  return segments.every((segment) => /^[A-Za-z][A-Za-z0-9_]*$/.test(segment));
}

export function parseNotificationKeywords(raw: string): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const part of String(raw || '').split(/[,;\n]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(trimmed);
  }
  return output;
}

export function resolveListenerRuleDraft(
  input: ResolveListenerRuleDraftInput
): ResolveListenerRuleDraftResult {
  const selectedPkg = String(input.selectedAppPackage || '').trim();
  const manualPkg = String(input.manualPackage || '').trim();
  const apps = Array.isArray(input.installedApps) ? input.installedApps : [];

  // Manual package edits override any stale dropdown selection if they differ.
  const packageName =
    manualPkg && (!selectedPkg || manualPkg !== selectedPkg)
      ? manualPkg
      : selectedPkg || manualPkg;

  if (!packageName) {
    return {
      ok: false,
      error: 'Select a bank app or enter its Android package name (e.g. com.attijariwafabank.lbankalik).',
    };
  }

  if (!isValidAndroidPackageName(packageName)) {
    return {
      ok: false,
      error: 'Enter a valid Android package name, such as com.attijariwafabank.lbankalik.',
    };
  }

  const matchedApp = apps.find(
    (item) => item.packageName.toLowerCase() === packageName.toLowerCase()
  );
  const appLabel = matchedApp?.appName?.trim() || packageName;

  const keywords = input.captureAll ? ['*'] : parseNotificationKeywords(input.keywordsInput);
  if (keywords.length === 0) {
    return {
      ok: false,
      error: 'Enter at least one trigger keyword (e.g. Paiement, Virement, MAD) or enable Capture All Alerts.',
    };
  }

  return {
    ok: true,
    draft: {
      packageName: matchedApp?.packageName || packageName,
      appLabel,
      keywords,
      keywordMode: input.captureAll ? 'ANY' : input.keywordMode,
      captureAll: Boolean(input.captureAll),
    },
  };
}

export function shouldClearNativeSessionOnSync(options?: {
  ownerUserId?: string;
  clear?: boolean;
}): boolean {
  return options?.clear === true;
}
