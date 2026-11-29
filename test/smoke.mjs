// Smoke test for lib/redactor.js — run with: node test/smoke.mjs
// IMPORTANT: this test must never print a raw secret. Only lengths, rule ids and
// PASS/FAIL lines go to stdout, because the harness host has its own secret
// scanner that vetoes tool output containing credential-shaped literals.

import assert from 'node:assert/strict';
import { DEFAULT_ENABLED, RULES, redactDerived, redactMessages, redactText } from '../lib/redactor.js';

// --- fixtures (synthetic, generated from fixed alphabets, not real keys) -------
const F = {
  aws: 'AKIA' + 'EXAMPLEIDXXXXXXX'.padEnd(16, 'X').slice(0, 16),
  github: 'ghp_' + 'A'.repeat(36),
  openai: 'sk-' + 'Ab3dEf6hIj9kLm2nOp5qR8sT1uV4wX7yZ0'.slice(0, 35),
  jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstuvwxyz',
  slack: 'xoxb-' + '123456789012-abcdefghijklmnop',
  pem: '-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJBAKj34G\n-----END RSA PRIVATE KEY-----',
  url: 'postgres://svc_acct:S3cr3tPassw0rd@db.internal:5432/app',
  header: 'Authorization: Bearer ' + 'z'.repeat(40),
  assign: 'DEEPSEEK_API_KEY="' + 'k'.repeat(32) + '"',
  idcard: '110101199003074791',
  mobile: '13812345678',
  email: 'someone@example.com',
  winpath: 'C:\\Users\\zhangsan\\project\\main.ts',
  clean: 'function add(a, b) { return a + b; } // plain code, nothing secret here',
};

let pass = 0;
const fails = [];
const check = (name, fn) => {
  try {
    fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (e) {
    fails.push(`${name}: ${e.message}`);
    console.log(`FAIL ${name}`);
  }
};

check('rules all compile', () => {
  const bad = [];
  for (const r of RULES) {
    try {
      new RegExp(r.pattern, 'g');
    } catch (e) {
      bad.push(`${r.id}: ${e.message}`);
    }
  }
  assert.deepEqual(bad, [], `uncompilable patterns: ${bad.join(' | ')}`);
});

check('aws access key masked', () => {
  const { text, hits } = redactText(`key id ${F.aws} found`);
  assert.ok(hits.some((h) => h.rule === 'aws-access-key'), 'no hit');
  assert.ok(!text.includes(F.aws), 'secret survived');
  assert.ok(text.includes('[REDACTED:aws-access-key]'), 'placeholder missing');
});

check('github token masked', () => {
  const { text, hits } = redactText(`export GITHUB_TOKEN=${F.github}`);
  assert.ok(hits.some((h) => h.rule === 'github-token'));
  assert.ok(!text.includes(F.github));
});

check('openai-style key masked', () => {
  const { text, hits } = redactText(`use ${F.openai} for chat`);
  assert.ok(hits.length > 0 && !text.includes(F.openai));
});

check('jwt masked', () => {
  const { text, hits } = redactText(`cookie=${F.jwt}`);
  assert.ok(hits.some((h) => h.rule === 'jwt'), 'no jwt hit');
  assert.ok(!text.includes(F.jwt));
});

check('pem block masked whole', () => {
  const { text, hits } = redactText(F.pem);
  assert.ok(hits.some((h) => h.rule === 'private-key-block'));
  assert.equal(text, '[REDACTED:private-key]');
});

check('url userinfo keeps scheme+user, drops password', () => {
  const { text } = redactText(F.url);
  assert.ok(!text.includes('S3cr3tPassw0rd'), 'password survived');
  assert.ok(text.includes('svc_acct:***@db.internal:5432/app'), `unexpected render: ${text}`);
});

check('authorization header masked, key kept', () => {
  const { text } = redactText(F.header);
  assert.ok(!text.includes('z'.repeat(40)));
  // contract: header name AND the auth scheme word survive, only the value goes
  assert.ok(/^Authorization:\s*Bearer\s+\[REDACTED:bearer-token\]$/i.test(text), `got: ${text}`);
});

check('generic assignment masked, var name kept', () => {
  const { text } = redactText(F.assign);
  assert.ok(!text.includes('k'.repeat(32)));
  assert.ok(text.includes('DEEPSEEK_API_KEY'), 'variable name lost');
});

check('cn id card masked', () => {
  const { text, hits } = redactText(`身份证号 ${F.idcard} 登记`);
  assert.ok(hits.some((h) => h.rule === 'cn-id-card'));
  assert.ok(!text.includes(F.idcard));
});

check('cn mobile masked', () => {
  const { text, hits } = redactText(`联系 13812345678 谢谢`);
  assert.ok(hits.some((h) => h.rule === 'cn-mobile'), `no mobile hit: ${JSON.stringify(hits.map((h) => h.rule))}`);
  assert.ok(!text.includes(F.mobile));
});

check('user home path masked', () => {
  const { text, hits } = redactText(F.winpath, { enabled: [...DEFAULT_ENABLED, 'user-home-path'] });
  assert.ok(hits.some((h) => h.rule === 'user-home-path'));
  assert.ok(!text.includes('zhangsan'), `username survived: ${text}`);
});

check('clean code untouched', () => {
  const { text, hits } = redactText(F.clean);
  assert.equal(hits.length, 0, `false positives: ${JSON.stringify(hits.map((h) => h.rule))}`);
  assert.equal(text, F.clean);
});

check('bank card off by default (false-positive guard)', () => {
  const { hits } = redactText('order id 4111111111111111 shipped');
  assert.ok(!hits.some((h) => h.rule === 'bank-card'), 'bank-card fired without context');
});

check('bank card on with context when enabled', () => {
  const { hits } = redactText('银行卡号 6222021234567890123', { enabled: [...DEFAULT_ENABLED, 'bank-card'] });
  assert.ok(hits.some((h) => h.rule === 'bank-card'));
});

check('email off by default', () => {
  const { hits } = redactText(`mail ${F.email} now`);
  assert.ok(!hits.some((h) => h.rule === 'email'), 'email masked although disabled by default');
});

check('empty/non-string input safe', () => {
  assert.deepEqual(redactText('').hits, []);
  assert.deepEqual(redactText(undefined).hits, []);
  assert.deepEqual(redactText(null).hits, []);
  assert.equal(redactText(undefined).text, '');
});

check('redactMessages keeps identity of untouched messages', () => {
  const msgs = [
    { role: 'user', content: [{ type: 'text', text: 'hello there' }] },
    { role: 'user', content: [{ type: 'text', text: `token ${F.github}` }] },
    { role: 'user', content: [{ type: 'image', url: 'x' }] },
  ];
  const res = redactMessages(msgs);
  assert.equal(res.changed, true);
  assert.equal(res.messages[0], msgs[0], 'untouched message must be same reference');
  assert.equal(res.messages[2], msgs[2], 'non-text block must be same reference');
  assert.ok(!JSON.stringify(res.messages[1]).includes(F.github), 'secret survived in messages');
});

check('redactMessages on garbage input is safe', () => {
  assert.equal(redactMessages(undefined).changed, false);
  assert.equal(redactMessages([]).changed, false);
  const r = redactMessages([null, {}, { content: 'not-an-array' }, { content: [null, 7] }]);
  assert.equal(r.changed, false);
});

check('redactDerived applies recorded hits', () => {
  const src = redactText(`key ${F.aws} and ${F.github}`);
  const derived = redactDerived(`summary mentions ${F.aws} plus ${F.github}`, src.hits);
  assert.ok(derived.changed);
  assert.ok(!derived.text.includes(F.aws) && !derived.text.includes(F.github));
});

check('idempotent: double redaction is stable', () => {
  const once = redactText(`a ${F.aws} b ${F.jwt} c`);
  const twice = redactText(once.text);
  assert.equal(twice.hits.length, 0, `second pass found ${twice.hits.length} hits`);
  assert.equal(twice.text, once.text);
});

check('ledger samples never contain the raw secret', () => {
  // mirrors the preview() contract in lib/index.js without importing it
  const preview = (s) => (s.length <= 8 ? '*'.repeat(s.length) + `(${s.length})` : `${s.slice(0, 4)}…${'*'.repeat(Math.min(s.length - 4, 24))}(${s.length})`);
  const { hits } = redactText(F.pem);
  for (const h of hits) {
    const p = preview(h.match);
    assert.ok(!p.includes(h.match.slice(6, -6)), `preview leaks body: ${p}`);
    assert.ok(p.length < h.match.length);
  }
});

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) {
  console.log(fails.join('\n'));
  process.exitCode = 1;
}
