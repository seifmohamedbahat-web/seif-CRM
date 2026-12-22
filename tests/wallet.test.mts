// The Trust Wallet box: only a public address goes in, and never a secret.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { walletMethods, chainOf } = await import('../src/lib/payments');

const EVM = '0x52908400098527886E0F7030069857D2E4169EE7', TRON = 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8', BTC = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

test('the network is known from the address alone', () => {
  assert.deepEqual([EVM, TRON, BTC, '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', 'hello'].map(chainOf), ['ethereum', 'tron', 'bitcoin', 'bitcoin', null]);
  const m = walletMethods(`${EVM}\n${TRON}, ${BTC}`);
  assert.deepEqual(m.map((x) => [x.type, x.value, x.enabled]), [['crypto', EVM, true], ['crypto', TRON, true], ['crypto', BTC, true]]);
  assert.match(m[0].label, /USDT or USDC on BNB Smart Chain \(BEP20\) or Ethereum \(ERC20\)/); assert.match(m[1].label, /TRON \(TRC20\)/); assert.match(m[2].label, /Bitcoin/);
  assert.equal(walletMethods(`${EVM} ${EVM}`).length, 1);
});

test('a seed phrase or a private key is refused, and is not repeated in the message', () => {
  const phrase = 'legal winner thank year wave sausage worth useful legal winner thank yellow', key = 'a'.repeat(64);
  for (const secret of [phrase, key, `0x${key}`]) assert.throws(() => walletMethods(secret), (e: Error) => /never|private/i.test(e.message) && !secret.split(' ').some((w) => w.length > 5 && e.message.includes(w)));
  assert.throws(() => walletMethods(''), /Paste/); assert.throws(() => walletMethods('DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK'), /0x/); // a network the CRM cannot read
  assert.throws(() => walletMethods(`${EVM} nonsense`), /0x/);
});
