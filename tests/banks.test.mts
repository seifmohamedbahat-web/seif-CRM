// The bank accounts a client can pay into: which details each currency needs, and that a typing mistake is caught before a client sends money. No database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bankLines, checkBank, CURRENCIES_OF_BANKS, isAbroad, payName, sortForClient, type PayMethod } from '../src/lib/payments';

const m = (x: Partial<PayMethod>): PayMethod => ({ id: 'a', type: 'bank', label: '', value: '', note: '', enabled: true, ...x });
// The example numbers of the standards themselves, nobody's account.
const EUR = { currency: 'EUR', holder: 'Test Name', bank: 'Test Bank', iban: 'DE89 3704 0044 0532 0130 00', swift: 'COBADEFFXXX' }, USD = { currency: 'USD', holder: 'Test Name', account: '123456789', routing: '021000021' }, GBP = { currency: 'GBP', holder: 'Test Name', account: '31926819', sort: '60-16-13' };

test('euros, dollars and pounds each ask for their own details', () => {
  assert.deepEqual(Object.keys(CURRENCIES_OF_BANKS), ['EUR', 'USD', 'GBP', 'EGP']);
  for (const b of [EUR, USD, GBP]) assert.equal(checkBank(b), null, b.currency);
  assert.match(checkBank({ currency: 'EUR', holder: 'A' })!, /IBAN/); assert.match(checkBank({ ...USD, routing: '' })!, /routing/i); assert.match(checkBank({ ...GBP, sort: '' })!, /sort code/i); assert.match(checkBank({ ...EUR, holder: ' ' })!, /name/i); assert.match(checkBank({ ...EUR, currency: 'XYZ' })!, /currency/i);
});
test('a wrong digit is caught', () => {
  assert.match(checkBank({ ...EUR, iban: 'DE89 3704 0044 0532 0130 01' })!, /IBAN.*digit/i); assert.match(checkBank({ ...USD, routing: '021000022' })!, /routing.*digit/i);
  assert.match(checkBank({ ...GBP, sort: '6016' })!, /six/i); assert.match(checkBank({ ...EUR, swift: 'COB' })!, /SWIFT/);
});
test('a card number is never saved as an account', () => { for (const x of [{ ...USD, account: '4111 1111 1111 1111' }, { ...GBP, account: '4111111111111111' }]) assert.match(checkBank(x)!, /card/i); });
test('the client reads every line with its name, and nothing empty', () => {
  assert.deepEqual(bankLines(GBP), [['Account holder', 'Test Name'], ['Sort code', '60-16-13'], ['Account number', '31926819']]);
  assert.deepEqual(bankLines(EUR).map((l) => l[0]), ['Account holder', 'Bank', 'IBAN', 'SWIFT or BIC']); assert.equal(payName(m({ bank: USD })), 'Bank account (USD)'); assert.equal(payName(m({ type: 'telda' })), 'Telda');
});
test('banks abroad and crypto are for clients outside Egypt, the account in the right currency first', () => {
  const l = [m({ id: 'i', type: 'instapay' }), m({ id: 'c', type: 'crypto' }), m({ id: 'e', bank: EUR }), m({ id: 'u', bank: USD }), m({ id: 'p', bank: { ...EUR, currency: 'EGP' } })];
  assert.deepEqual(l.filter(isAbroad).map((x) => x.id), ['c', 'e', 'u']);
  assert.equal(sortForClient(l, 'USD')[0].id, 'u'); assert.equal(sortForClient(l, 'EUR')[0].id, 'e'); assert.equal(sortForClient(l, 'EGP')[0].id, 'i'); assert.equal(sortForClient(l, 'GBP').length, 5);
});
