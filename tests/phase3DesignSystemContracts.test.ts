import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CHART_SEMANTIC_TOKENS,
  STATUS_DOT_CLASSES,
  STATUS_SEMANTIC_CLASSES,
  filterNavItemsByQuery,
  type SemanticStatus,
} from '../src/shared/design/tokens';

const ROOT = process.cwd();

test('Phase 3 design tokens: status classes and chart semantic tokens cover all canonical keys', () => {
  const statuses: SemanticStatus[] = ['positive', 'negative', 'warning', 'info', 'neutral'];
  for (const status of statuses) {
    assert.ok(STATUS_SEMANTIC_CLASSES[status].includes('dark:'), `Status "${status}" must include dark mode styling`);
    assert.ok(STATUS_DOT_CLASSES[status].includes('bg-'), `Status dot "${status}" must define background class`);
  }

  for (const [key, value] of Object.entries(CHART_SEMANTIC_TOKENS)) {
    assert.match(value, /^var\(--ts-chart-/, `Chart token "${key}" must reference --ts-chart-* CSS variable`);
  }

  // Ensure pure design tokens module remains framework-free
  const tokenSrc = fs.readFileSync(path.join(ROOT, 'src/shared/design/tokens.ts'), 'utf8');
  assert.doesNotMatch(tokenSrc, /from\s+['"](react|react-dom|express)['"]/);
  assert.doesNotMatch(tokenSrc, /\b(window|document)\./);
});

test('Phase 3 navigation search: multi-token filtering matches labels, groups, keywords, and IDs', () => {
  const sampleItems = [
    {
      id: 'overview',
      label: 'Overview',
      shortLabel: 'Overview',
      groupLabel: 'Home',
      description: 'Safe-to-spend, daily allowance & radar',
      keywords: 'home dashboard kpi',
    },
    {
      id: 'investments',
      label: 'Stocks & Equities',
      shortLabel: 'Stocks',
      groupLabel: 'Money & Accounts',
      description: 'US/BVC equities, Binance multi-wallet, dividends',
      keywords: 'stocks equities portfolio binance bvc',
    },
    {
      id: 'calendar',
      label: 'Calendar & Cash Flow',
      shortLabel: 'Calendar',
      groupLabel: 'Commitments & Budgets',
      description: 'Payday confirmation and scheduled commitments',
      keywords: 'calendar cash flow payday payroll',
    },
  ];

  assert.equal(filterNavItemsByQuery(sampleItems, '').length, 3);
  assert.equal(filterNavItemsByQuery(sampleItems, '   ').length, 3);

  const byKeyword = filterNavItemsByQuery(sampleItems, 'binance');
  assert.deepEqual(
    byKeyword.map((i) => i.id),
    ['investments']
  );

  const multiToken = filterNavItemsByQuery(sampleItems, 'payday commitments');
  assert.deepEqual(
    multiToken.map((i) => i.id),
    ['calendar']
  );

  assert.deepEqual(filterNavItemsByQuery(sampleItems, 'nonexistent-xyz'), []);
});

test('Phase 3 CSS token layer: light/dark semantic tokens, skip link, and reduced-motion guard exist', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
  const requiredTokens = [
    '--ts-surface-canvas:',
    '--ts-surface-card:',
    '--ts-surface-subtle:',
    '--ts-border-subtle:',
    '--ts-text-primary:',
    '--ts-accent:',
    '--ts-focus-ring:',
    '--ts-status-positive:',
    '--ts-status-negative:',
    '--ts-status-warning:',
    '--ts-chart-income:',
    '--ts-chart-expense:',
    '--ts-chart-savings:',
    '--ts-chart-forecast:',
    '.ts-skip-link',
    'prefers-reduced-motion: reduce',
  ];

  for (const token of requiredTokens) {
    assert.ok(css.includes(token), `src/index.css must define "${token}"`);
  }

  // Verify all 12 themes remain declared in ThemeContext
  const themeSrc = fs.readFileSync(path.join(ROOT, 'src/context/ThemeContext.tsx'), 'utf8');
  const themeMatches = themeSrc.match(/mode:\s*'(light|dark)',/g) || [];
  assert.equal(themeMatches.length, 12, 'All 12 curated themes must remain available');
});

test('Phase 3 accessibility & form UX guards are wired in shared primitives and shell', () => {
  const motionSrc = fs.readFileSync(path.join(ROOT, 'src/components/ui/MotionPrimitives.tsx'), 'utf8');
  assert.ok(motionSrc.includes('role="dialog"'), 'MotionModal must expose role="dialog"');
  assert.ok(motionSrc.includes('aria-modal="true"'), 'MotionModal must expose aria-modal="true"');
  assert.ok(motionSrc.includes("e.key === 'Escape'"), 'MotionModal must close on Escape');
  assert.ok(
    motionSrc.includes('Amount hidden in privacy mode'),
    'AnimatedMetricValue must preserve screen-reader label when masked'
  );

  const shellSrc = fs.readFileSync(path.join(ROOT, 'src/app/AppShell.tsx'), 'utf8');
  assert.ok(shellSrc.includes('href="#main-content"'), 'AppShell must include skip-to-main-content link');
  assert.ok(shellSrc.includes('id="main-content"'), 'AppShell main landmark must define #main-content');

  const drawerSrc = fs.readFileSync(path.join(ROOT, 'src/app/navigation/MobileNavDrawer.tsx'), 'utf8');
  assert.ok(drawerSrc.includes('filterNavItemsByQuery'), 'MobileNavDrawer must support instant search');
  assert.ok(drawerSrc.includes('role="dialog"'), 'MobileNavDrawer must expose role="dialog"');
  assert.ok(drawerSrc.includes('aria-current='), 'MobileNavDrawer must mark active tab with aria-current');

  const formSrc = fs.readFileSync(path.join(ROOT, 'src/components/TransactionForm.tsx'), 'utf8');
  assert.ok(formSrc.includes('isSubmittingRef'), 'TransactionForm must guard against double submission');
  assert.ok(formSrc.includes('role="dialog"'), 'TransactionForm modal must expose role="dialog"');
  assert.ok(formSrc.includes('role="alert"'), 'TransactionForm errors must expose role="alert"');
});
