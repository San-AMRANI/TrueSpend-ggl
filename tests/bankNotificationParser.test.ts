import test from 'node:test';
import assert from 'node:assert/strict';
import { fallbackParse, parseNumber } from '../server/services/BankNotificationParser.js';
import {
  cleanDisplayTransactionNote,
  formatCleanBankNotificationNotes,
} from '../src/lib/transactionNotes.js';

test('parseNumber parses US, EU, and spaced numeric amounts accurately', () => {
  assert.equal(parseNumber('1,250.50'), 1250.5);
  assert.equal(parseNumber('1.250,50'), 1250.5);
  assert.equal(parseNumber('8 500,00'), 8500);
  assert.equal(parseNumber('1,250'), 1250);
  assert.equal(parseNumber('48,90'), 48.9);
  assert.equal(parseNumber('1250.50'), 1250.5);
  assert.equal(parseNumber(''), null);
});

test('fallbackParse extracts MAD, EUR, USD, and GBP amounts without partial truncation', () => {
  const mad = fallbackParse('CIH Bank\nPaiement par carte de 345,00 MAD chez Marjane');
  assert.equal(mad.amount, 345);
  assert.equal(mad.currency, 'MAD');
  assert.equal(mad.type, 'Expense');
  assert.equal(mad.merchant, 'Marjane');
  assert.equal(mad.notes, 'Marjane');

  const usd = fallbackParse('Credit card purchase of $1,250.50 at Apple Store');
  assert.equal(usd.amount, 1250.5);
  assert.equal(usd.currency, 'USD');
  assert.equal(usd.type, 'Expense');
  assert.equal(usd.notes, 'Apple Store');

  const usdPlain = fallbackParse('Purchase $1250.50 at Best Buy');
  assert.equal(usdPlain.amount, 1250.5);
  assert.equal(usdPlain.currency, 'USD');

  const eur = fallbackParse('Carte de crédit: achat €48,90 chez Carrefour');
  assert.equal(eur.amount, 48.9);
  assert.equal(eur.currency, 'EUR');
  assert.equal(eur.type, 'Expense');
  assert.equal(eur.notes, 'Carrefour');

  const gbp = fallbackParse('Card payment of £79.99 at Sainsburys');
  assert.equal(gbp.amount, 79.99);
  assert.equal(gbp.currency, 'GBP');
  assert.equal(gbp.type, 'Expense');
});

test('fallbackParse distinguishes salary/incoming transfer from credit card spend', () => {
  const income = fallbackParse('Virement reçu de 8 500,00 MAD - Salaire');
  assert.equal(income.amount, 8500);
  assert.equal(income.type, 'Income');
  assert.equal(income.category, '📥 Income');
  assert.equal(income.notes, 'Virement reçu - Salaire');

  const cardSpend = fallbackParse('Your credit card was charged 150.00 MAD at Glovo');
  assert.equal(cardSpend.amount, 150);
  assert.equal(cardSpend.type, 'Expense');
  assert.equal(cardSpend.notes, 'Glovo');
});

test('cleanDisplayTransactionNote strips package names, amounts, and duplicate merchant suffixes', () => {
  assert.equal(
    cleanDisplayTransactionNote(
      '[Bank notification: com.attijariwafabank.lbankalik] Paiement de 12 MAD chez BOCA ORACLE | BOCA ORACLE'
    ),
    'BOCA ORACLE'
  );
  assert.equal(
    cleanDisplayTransactionNote(
      '[Bank notification: com.attijariwafabank.lbankalik] Paiement de 12 MAD chez BOCA ORACLE'
    ),
    'BOCA ORACLE'
  );
  assert.equal(
    cleanDisplayTransactionNote(
      '[Bank notification: com.cih.app] Virement reçu de 8 500,00 MAD - Salaire'
    ),
    'Virement reçu - Salaire'
  );
  // Regular user-written notes must remain untouched
  assert.equal(
    cleanDisplayTransactionNote('Lunch with team - 120 MAD'),
    'Lunch with team - 120 MAD'
  );
});

test('formatCleanBankNotificationNotes produces concise notes without package or amount noise', () => {
  assert.equal(
    formatCleanBankNotificationNotes({
      merchant: 'BOCA ORACLE',
      notes: 'Paiement de 12 MAD chez BOCA ORACLE',
    }),
    'BOCA ORACLE'
  );
  assert.equal(
    formatCleanBankNotificationNotes({
      merchant: null,
      notes: 'Paiement par carte de 45,50 MAD chez Starbucks',
    }),
    'Starbucks'
  );
});

test('fallbackParse ignores account balance (Solde) when transaction amount is also present', () => {
  const after = fallbackParse('Paiement par carte de 85,00 MAD chez Marjane. Nouveau solde: 12 450,00 MAD');
  assert.equal(after.amount, 85);
  assert.equal(after.currency, 'MAD');
  assert.equal(after.type, 'Expense');
  assert.equal(after.merchant, 'Marjane');

  const before = fallbackParse('Solde: 12 450,00 MAD\nAchat par carte de -140,50 DH chez Carrefour');
  assert.equal(before.amount, 140.5);
  assert.equal(before.currency, 'MAD');
  assert.equal(before.type, 'Expense');
  assert.equal(before.merchant, 'Carrefour');
});

test('fallbackParse rejects uncompleted OTP verification code alerts', () => {
  const otp = fallbackParse('CIH Bank: Votre code OTP de validation est 482910. Ne partagez pas ce code.');
  assert.equal(otp.amount, null);
});

test('fallbackParse parses card refunds as Income and supports currency-less transaction phrases', () => {
  const refund = fallbackParse('Carte bancaire ****4512: Remboursement de 150,00 MAD chez Amazon');
  assert.equal(refund.amount, 150);
  assert.equal(refund.type, 'Income');
  assert.equal(refund.category, '📥 Income');

  const noCurr = fallbackParse('Paiement par carte de 220,50 chez Acima');
  assert.equal(noCurr.amount, 220.5);
  assert.equal(noCurr.currency, 'MAD');
  assert.equal(noCurr.type, 'Expense');
});
