import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { makeXlsx } from '../src/lib/xlsx';

/** Reads the stored files back out of the zip, the way Excel does. */
function unzip(b: Buffer) {
  const out: Record<string, string> = {}; let at = 0;
  while (b.readUInt32LE(at) === 0x04034b50) {
    const size = b.readUInt32LE(at + 18), n = b.readUInt16LE(at + 26), x = b.readUInt16LE(at + 28), name = b.toString('utf8', at + 30, at + 30 + n);
    out[name] = b.toString('utf8', at + 30 + n + x, at + 30 + n + x + size); at += 30 + n + x + size;
  }
  return out;
}
test('an Excel file holds the sheets, the Arabic text and the numbers, and the zip is whole', () => {
  const f = makeXlsx([{ name: 'Reports', rows: [['Kind', 'Report'], ['Week', 'التقرير <مهم> & "ok"'], ['Month', 12]] }, { name: 'a/b', rows: [['x']] }]), files = unzip(f);
  assert.deepEqual(Object.keys(files), ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
  assert.match(files['xl/worksheets/sheet1.xml'], /التقرير &lt;مهم&gt; &amp; &quot;ok&quot;/); assert.match(files['xl/worksheets/sheet1.xml'], /<c r="B3"><v>12<\/v><\/c>/);
  assert.match(files['xl/workbook.xml'], /name="a b"/);
  assert.equal(f.readUInt32LE(f.length - 22), 0x06054b50); void inflateRawSync;
});

test('a post is judged against the typical post of its own account', async () => {
  const { levelOf, median } = await import('../src/lib/post-analysis');
  assert.equal(median([1, 5, 100]), 5); assert.equal(median([2, 4]), 3); assert.equal(median([]), 0);
  assert.deepEqual([2, 1.5, 1, 0.99, 0.6, 0.59].map(levelOf), ['best', 'best', 'good', 'typical', 'typical', 'weak']);
});
