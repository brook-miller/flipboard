// node scripts/test-tasks.js — checks that toggling a checkbox changes exactly one byte.
const assert = require('node:assert');
const { parse, toggle } = require('../src/tasks');
for (const eol of ['\n', '\r\n']) {
  const src = Buffer.from(['\ufeff---', 'a: 1', '---', '## Today', '', '- [ ] one [[Link|alias]]  ', '- [x] two — ünïcode', '\t- [ ] nested', '```', '- [ ] not a task', '```', '## Projects', '* [X] three', 'trailing text no newline'].join(eol), 'utf8');
  const m = parse(src);
  assert.deepStrictEqual(m.sections.map((s) => [s.name, s.items.map((i) => [i.text, i.done])]),
    [['Today', [['one alias', false], ['two — ünïcode', true], ['nested', false]]], ['Projects', [['three', true]]]]);
  for (const it of m.sections.flatMap((s) => s.items)) {
    const out = toggle(src, it.line, it.raw);
    assert.strictEqual(out.length, src.length);
    let diff = 0; for (let i = 0; i < src.length; i++) if (src[i] !== out[i]) diff++;
    assert.strictEqual(diff, 1);
    const again = parse(out).sections.flatMap((s) => s.items).find((x) => x.line === it.line);
    assert.strictEqual(again.done, !it.done);
    // stale line number: still finds the item by its text
    const shifted = Buffer.concat([Buffer.from('new first line' + eol), src]);
    const out2 = toggle(shifted, it.line, it.raw);
    assert.ok(out2 && out2.length === shifted.length);
  }
  assert.strictEqual(toggle(src, 5, '- [ ] gone'), null);
}
console.log('tasks.js ok');
