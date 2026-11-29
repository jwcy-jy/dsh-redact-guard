// Proves the plugin's integration layer, not just the regex engine:
//  - `inject` exports the service names the host expects
//  - apply(ctx) registers exactly the two listeners we claim
//  - the returned dispose functions work
//  - tools/post-execute actually rewrites a ToolExecution shape and appends ledger rows
//  - agent/pre-step actually rewrites the user message bodies
//  - a 'block' decision from an earlier waterfall member is passed through untouched
// Runs completely offline with a stub ctx; no host restart needed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { apply, describe, inject, name } from '../lib/index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-redactor-hook-'));

/**
 * Minimal Cordis-shaped stub: records every ctx.on registration.
 * ctx.effect(fn, label) — the host runs fn inside a reactive effect and uses the
 * returned value as the teardown. Our plugin returns a dispose closure, and it
 * registers its listener from inside fn, so we attach label/teardown afterwards.
 */
function makeCtx() {
  const registered = [];
  const disposed = [];
  const ctx = {
    registered,
    disposed,
    on(event, handler) {
      registered.push({ event, handler });
      return () => disposed.push(event);
    },
    effect(fn, label) {
      const teardown = fn();
      const last = registered.at(-1);
      if (last) {
        last.label = label;
        last.teardown = teardown;
      }
      return teardown;
    },
  };
  return { ctx };
}

const results = [];
const check = (label, fn) => {
  try {
    fn();
    results.push([true, label]);
  } catch (err) {
    results.push([false, `${label}: ${err && err.message ? err.message : err}`]);
  }
};

const { ctx } = makeCtx();
apply(ctx, { auditDir: path.join(tmp, 'audit') });

check('plugin exports a name', () => assert.equal(name, 'dsh-sec-redactor'));
check('inject lists tools + agents', () => assert.deepEqual(inject, ['tools', 'agents']));
check('two listeners registered', () => assert.equal(ctx.registered.length, 2));
check('listener events are the documented waterfalls', () =>
  assert.deepEqual(ctx.registered.map((r) => r.event).sort(), ['agent/pre-step', 'tools/post-execute']));
check('every listener has a teardown', () =>
  ctx.registered.forEach((r) => assert.equal(typeof r.teardown, 'function')));

const toolHandler = ctx.registered.find((r) => r.event === 'tools/post-execute').handler;
const stepHandler = ctx.registered.find((r) => r.event === 'agent/pre-step').handler;

// ---- tools/post-execute -------------------------------------------------
const SECRET = 'ghp_' + 'A'.repeat(36);
const exec = { tool: { name: 'shell' } };

const passthrough = await toolHandler(exec, { kind: 'block', reason: 'denied by policy' }, async () => ({ kind: 'block', reason: 'denied by policy' }));
check('block decision passes through untouched', () => assert.equal(passthrough.kind, 'block'));

const cleanResult = {
  kind: 'success',
  content: [{ type: 'text', text: `clone ok, token ${SECRET} used` }],
  value: { stdout: `clone ok, token ${SECRET} used`, exitCode: 0 },
};
const chained = { kind: 'accept', content: cleanResult.content, value: cleanResult.value };
const patched = await toolHandler(exec, cleanResult, async () => chained);

check('post-execute returns an accept decision', () => assert.equal(patched?.kind, 'accept'));
check('content text is redacted', () =>
  assert.ok(!JSON.stringify(patched.content).includes(SECRET) && /\[REDACTED:github-token\]/.test(JSON.stringify(patched.content))));
// Host contract (app.asar tools/post-execute): an accept decision may replace
// content OR value, never both, and may never replace the value of a failed
// result. Both violations throw inside execute() and turn the tool call into an
// error, so the decision must stay on a single channel.
check('decision never carries both channels', () =>
  assert.ok(!(patched.content !== undefined && patched.value !== undefined), JSON.stringify(Object.keys(patched))));
check('content channel wins over value', () => assert.equal(patched.value, undefined));
check('no additionalContexts injected', () => assert.equal(patched.additionalContexts, undefined));

// value-only result (no content array): the value channel is the one we may patch.
const valueOnly = { kind: 'success', value: { stdout: `push ok, token ${SECRET} used`, exitCode: 0 } };
const patchedValue = await toolHandler({ name: 'shell' }, valueOnly, async () => ({ kind: 'accept', value: valueOnly.value }));
check('value object is redacted recursively', () =>
  assert.ok(!JSON.stringify(patchedValue.value).includes(SECRET) && /\[REDACTED:github-token\]/.test(patchedValue.value.stdout)));
check('exitCode survives', () => assert.equal(patchedValue.value.exitCode, 0));
check('value-only decision stays single channel', () =>
  assert.ok(patchedValue.value !== undefined && patchedValue.content === undefined));

// A failed result that has no content array must pass through untouched: the host
// forbids replacing value on a failed result, so the plugin is not allowed to build a
// decision here — it returns the chained one by reference (lib/index.js:198).
const failedResult = { kind: 'error', isError: true, value: { stdout: `boom, token ${SECRET}`, exitCode: 1 } };
const failedChained = { kind: 'accept', value: failedResult.value };
const patchedFailed = await toolHandler({ name: 'shell' }, failedResult, async () => failedChained);
check('failed value-only result is passed through unchanged', () => assert.strictEqual(patchedFailed, failedChained));
check('no content channel manufactured for a failed result', () => assert.equal(patchedFailed.content, undefined));

// silent tool / no text blocks must not break anything
const silent = await toolHandler({ tool: { name: 'edit' } }, { kind: 'success' }, async () => ({ kind: 'success' }));
check('result without content is left alone', () => assert.deepEqual(silent, { kind: 'success' }));

// skipTools must be honoured: a matching tool name is returned untouched.
// Matching is a case-insensitive substring test, so a partial entry must work too.
const skippedDir = path.join(tmp, 'audit-skipped');
const skipped = makeCtx();
apply(skipped.ctx, { auditDir: skippedDir, skipTools: ['git-diff-public'] });
const skippedHandler = skipped.ctx.registered.find((r) => r.event === 'tools/post-execute').handler;
const kept = await skippedHandler({ tool: { name: 'git-diff-public' } }, { kind: 'success', content: [{ type: 'text', text: SECRET }] }, async () => ({ kind: 'accept', content: [{ type: 'text', text: SECRET }] }));
check('skipTools leaves the secret alone', () => assert.ok(JSON.stringify(kept).includes(SECRET), 'expected the raw decision back'));
check('skipTools writes no audit row', () => assert.equal(fs.existsSync(path.join(skippedDir, 'ledger.jsonl')), false));

const partial = makeCtx();
apply(partial.ctx, { audit: false, skipTools: ['she'] });
const partialHandler = partial.ctx.registered.find((r) => r.event === 'tools/post-execute').handler;
const partialOut = await partialHandler({ tool: { name: 'shell' } }, { kind: 'success', content: [{ type: 'text', text: SECRET }] }, async () => ({ kind: 'accept', content: [{ type: 'text', text: SECRET }] }));
check('skipTools matches on substring', () => assert.ok(JSON.stringify(partialOut).includes(SECRET), 'substring entry should skip "shell"'));

const notSkipped = makeCtx();
apply(notSkipped.ctx, { audit: false, skipTools: ['zzz-no-such-tool'] });
const notSkippedHandler = notSkipped.ctx.registered.find((r) => r.event === 'tools/post-execute').handler;
const notSkippedOut = await notSkippedHandler({ tool: { name: 'shell' } }, { kind: 'success', content: [{ type: 'text', text: SECRET }] }, async () => ({ kind: 'accept', content: [{ type: 'text', text: SECRET }] }));
check('a non-matching skipTools entry still redacts', () => assert.ok(!JSON.stringify(notSkippedOut).includes(SECRET), 'expected redaction'));

// There is no boolean master switch: enabled:false / [] fall back to the 13 defaults.
for (const [label, value] of [['enabled:false', false], ['enabled:[]', []]]) {
  const c = makeCtx();
  apply(c.ctx, { audit: false, enabled: value });
  const h = c.ctx.registered.find((r) => r.event === 'tools/post-execute').handler;
  const out = await h(exec, cleanResult, async () => chained);
  check(`${label} still redacts (no master switch)`, () => assert.ok(!JSON.stringify(out).includes(SECRET), 'fallback to DEFAULT_ENABLED expected'));
}
{
  const c = makeCtx();
  apply(c.ctx, { audit: false, enabled: ['email'] });
  const h = c.ctx.registered.find((r) => r.event === 'tools/post-execute').handler;
  const out = await h(exec, cleanResult, async () => chained);
  check('enabled:[email] leaves a github token alone', () => assert.ok(JSON.stringify(out).includes(SECRET), 'only the listed rule should run'));
}

// ---- agent/pre-step -----------------------------------------------------
const stepPayload = {
  agent: { id: 'main' },
  turn: 3,
  step: 1,
  messages: [
    { role: 'user', content: [{ type: 'text', text: `my key is ${SECRET} and db postgres://svc:p@ssw0rd_is_here@db:5432/app` }] },
    { role: 'user', content: [{ type: 'text', text: 'plain question, nothing secret' }] },
  ],
};
const stepped = await stepHandler(stepPayload, async () => ({ kind: 'enter', messages: stepPayload.messages }));

check('pre-step returns enter', () => assert.equal(stepped?.kind, 'enter'));
check('pre-step redacts the secret message', () =>
  assert.ok(!JSON.stringify(stepped.messages).includes(SECRET) && /\[REDACTED:/.test(JSON.stringify(stepped.messages))));
check('pre-step leaves clean messages by reference', () =>
  assert.equal(stepped.messages[1], stepPayload.messages[1]));
check('pre-step does not mutate the original message array', () =>
  assert.ok(stepPayload.messages[0].content[0].text.includes(SECRET)));
check('pre-step preserves role', () => assert.equal(stepped.messages[0].role, 'user'));

// reject from upstream must survive
const rejected = await stepHandler(stepPayload, async () => ({ kind: 'reject' }));
check('pre-step passes a reject through', () => assert.equal(rejected?.kind, 'reject'));

// garbage payload must not throw
const garbage = await stepHandler({}, async () => undefined);
check('pre-step tolerates a payload without messages', () => assert.equal(garbage, undefined));

// ---- ledger -------------------------------------------------------------
await new Promise((r) => setTimeout(r, 250));
const ledgerPath = path.join(tmp, 'audit', 'ledger.jsonl');
check('ledger file was created', () => assert.ok(fs.existsSync(ledgerPath)));
const rows = fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
check('ledger has both kinds', () => {
  const kinds = new Set(rows.map((r) => r.kind));
  assert.ok(kinds.has('tool-output'), `kinds: ${[...kinds]}`);
  assert.ok(kinds.has('pre-step'), `kinds: ${[...kinds]}`);
});
check('ledger never stores the raw secret', () => assert.ok(!fs.readFileSync(ledgerPath, 'utf8').includes(SECRET)));
check('ledger rows carry rule ids and previews', () => {
  const row = rows.find((r) => r.kind === 'tool-output');
  assert.ok(Array.isArray(row.rules) && row.rules.includes('github-token'));
  assert.ok(row.count >= 1);
  assert.ok(typeof row.samples[0].preview === 'string');
});

// ---- teardown -----------------------------------------------------------
ctx.registered.forEach((r) => r.teardown());
check('teardown disposes both listeners', () => assert.equal(ctx.disposed.length, 2));

// ---- describe -----------------------------------------------------------
const desc = describe();
check('describe reports the two injection points', () =>
  assert.deepEqual(desc.injectionPoints, ['tools/post-execute', 'agent/pre-step']));
check('describe reports 17 rules with default flags', () =>
  assert.equal(desc.rules.length, 17));

let failed = 0;
for (const [ok, label] of results) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`);
  if (!ok) failed++;
}
console.log(`\n${results.length - failed} passed, ${failed} failed`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
