// dsh-sec-redactor — transparent secret redaction at the two chokepoints where
// text becomes model-visible in the DeepSeek Harness.
//
// Contract (verified against @deepseek-ai/dsh-tool-cordis api-catalog):
//  - 'tools/post-execute'  waterfall (exec, result, next) => PostToolDecision
//      accept branch 1: { kind:'accept', content?: ContentBlock[], value?: never, additionalContexts?: UserMessage[] }
//      accept branch 2: { kind:'accept', value: JsonValue, content?: never, additionalContexts?: UserMessage[] }
//  - 'agent/pre-step'      waterfall (payload, next) => PreStepDecision
//      payload: { agent, messages: UserMessage[], turn, step, signal, modelSelection }
//      { kind:'reject' } | { kind:'enter', messages: UserMessage[], startsRequestSeries?: true }
//
// Both are registered inside ctx.effect(...) with a dispose function, matching
// the convention every installed plugin follows (dsh-memoir, dsh-context).
// A waterfall listener that returns nothing leaves the chain untouched.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { DEFAULT_ENABLED, RULES, redactMessages, redactText } from './redactor.js';

export const name = 'dsh-sec-redactor';

// 'tools' owns tools/post-execute, 'agents' owns the agent-scoped events.
export const inject = ['tools', 'agents'];

const PLUGIN_ID = 'dsh-sec-redactor';

/** Same settings-file convention as dsh-memoir: overrides live in $DSH_HOME. */
function homeDir() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

function readSettings() {
  try {
    const p = path.join(homeDir(), `${PLUGIN_ID}.settings.json`);
    if (!fs.existsSync(p)) return {};
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

/**
 * @param {any} ctx
 * @param {object} [inputConfig]
 */
export function apply(ctx, inputConfig = {}) {
  const settings = readSettings();
  const config = {
    enabled: Array.isArray(inputConfig.enabled) ? inputConfig.enabled : settings.enabled,
    audit: inputConfig.audit ?? settings.audit ?? true,
    auditDir: inputConfig.auditDir ?? settings.auditDir ?? path.join(homeDir(), PLUGIN_ID),
    // Tools whose own output is meant to be read verbatim (diffs of public code,
    // log tailing, etc.). Matching is by tool name substring, case-insensitive.
    skipTools: [...(inputConfig.skipTools ?? settings.skipTools ?? [])],
    redactToolContent: inputConfig.redactToolContent ?? settings.redactToolContent ?? true,
    redactPreStep: inputConfig.redactPreStep ?? settings.redactPreStep ?? true,
  };
  const enabled = Array.isArray(config.enabled) && config.enabled.length ? config.enabled : DEFAULT_ENABLED;
  const ruleOpts = { enabled };

  /** Preview keeps shape: first 4 chars + length, never the secret itself. */
  const preview = (s) => {
    const str = String(s ?? '');
    if (str.length <= 8) return `${'*'.repeat(str.length)}(${str.length})`;
    return `${str.slice(0, 4)}…${'*'.repeat(Math.min(str.length - 4, 24))}(${str.length})`;
  };

  const auditPath = path.join(config.auditDir, 'ledger.jsonl');
  let auditReady = false;
  /** @type {Promise<void>} */
  let auditChain = Promise.resolve();

  const writeAudit = (entry) => {
    if (!config.audit) return;
    auditChain = auditChain.then(async () => {
      try {
        if (!auditReady) {
          await fsp.mkdir(config.auditDir, { recursive: true });
          auditReady = true;
        }
        await fsp.appendFile(auditPath, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n', 'utf8');
      } catch {
        // A dead ledger must never break the agent loop.
      }
    });
  };

  const skipPattern = (toolName) => {
    if (!config.skipTools.length) return false;
    const n = String(toolName || '').toLowerCase();
    return config.skipTools.some((s) => n.includes(String(s).toLowerCase()));
  };

  /** Recursively redact string leaves of a JSON value, preserving shape. */
  const redactJsonValue = (value, hits) => {
    if (typeof value === 'string') {
      const r = redactText(value, ruleOpts);
      if (r.hits.length) hits.push(...r.hits);
      return r.text;
    }
    if (Array.isArray(value)) return value.map((v) => redactJsonValue(v, hits));
    if (value && typeof value === 'object') {
      /** @type {Record<string, any>} */
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        // Keys can name a secret; values carry it. Redact both conservatively.
        out[k] = redactJsonValue(v, hits);
      }
      return out;
    }
    return value;
  };

  // ---------------------------------------------------------------- tool output
  ctx.effect(() => {
    const dispose = ctx.on('tools/post-execute', async (exec, result, next) => {
      const chained = typeof next === 'function' ? await next() : undefined;
      if (!config.redactToolContent) return chained;
      // A downstream block decision is not ours to rewrite.
      if (chained && chained.kind === 'block') return chained;
      try {
        // The host resolves the tool by exec.name (postExecute → resolveExecution),
        // so prefer it for audit attribution; exec.tool.name is the legacy shape.
        const toolName = exec?.name ?? exec?.tool?.name;
        if (skipPattern(toolName)) return chained;

        const hits = [];
        // Only an accept decision (or a missing one) is ours to rewrite.
        if (chained && chained.kind !== 'accept') return chained;
        const base = chained || {};
        const sourceContent = Array.isArray(base.content) ? base.content : result?.content;
        const sourceValue = 'value' in base ? base.value : result?.value;
        const hasContent = Array.isArray(sourceContent);
        const hasValue = 'value' in base || result?.value !== undefined;

        let nextContent = sourceContent;
        if (Array.isArray(sourceContent)) {
          let dirty = false;
          nextContent = sourceContent.map((block) => {
            if (block && block.type === 'text' && typeof block.text === 'string') {
              const r = redactText(block.text, ruleOpts);
              if (r.hits.length) {
                dirty = true;
                hits.push(...r.hits);
                return { ...block, text: r.text };
              }
            }
            return block;
          });
          if (!dirty) nextContent = sourceContent;
        }

        let nextValue = sourceValue;
        let valueDirty = false;
        if (typeof sourceValue === 'string') {
          const r = redactText(sourceValue, ruleOpts);
          if (r.hits.length) {
            valueDirty = true;
            hits.push(...r.hits);
            nextValue = r.text;
          }
        } else if (sourceValue && typeof sourceValue === 'object') {
          const local = [];
          nextValue = redactJsonValue(sourceValue, local);
          if (local.length) {
            valueDirty = true;
            hits.push(...local);
          }
        }

        if (!hits.length) return chained;

        writeAudit({
          kind: 'tool-output',
          tool: toolName ?? null,
          rules: [...new Set(hits.map((h) => h.rule))],
          count: hits.length,
          samples: hits.slice(0, 5).map((h) => ({ rule: h.rule, label: h.label, preview: preview(h.match) })),
        });

        // Host contract (tools/post-execute accept decision): a decision may
        // replace EITHER content OR value, never both, and may not replace the
        // value of a failed result. Both are hard TypeErrors inside execute()'s
        // try/catch, so violating them turns every hit into an isError result.
        // Prefer the content channel: the host merges it onto the original
        // result (kind stays as-is, isError preserved), which also works for
        // failed results. Only when there is no content array at all do we fall
        // back to value, and never for a failed result.
        const failed = Boolean(base.isError ?? result?.isError);
        /** @type {Record<string, any>} */
        const out = { kind: 'accept' };
        if (hasContent) out.content = nextContent ?? result?.content ?? [];
        else if (hasValue && !failed) out.value = valueDirty ? nextValue : sourceValue;
        else return chained;
        if (base.additionalContexts !== undefined) out.additionalContexts = base.additionalContexts;
        return out;
      } catch {
        // Fail open: never let a redaction bug swallow a tool result.
        return chained;
      }
    });
    return () => dispose?.();
  }, `${PLUGIN_ID}: tool output redaction`);

  // -------------------------------------------------------------- model input
  // Belt and braces: whatever the host re-injects into the message series
  // (echoed tool results, user pastes, file contents) passes here on its way to
  // the model, so an earlier miss or a non-tool source is still covered.
  ctx.effect(() => {
    const dispose = ctx.on('agent/pre-step', async (payload, next) => {
      const chained = typeof next === 'function' ? await next() : undefined;
      if (!config.redactPreStep) return chained;
      try {
        // A reject (or anything that is not an enter) is an upstream decision to
        // stop the turn. Rewriting the messages and returning `enter` would
        // silently override it.
        if (chained && chained.kind !== 'enter') return chained;
        const messages = Array.isArray(chained?.messages) ? chained.messages : payload?.messages;
        if (!Array.isArray(messages) || !messages.length) return chained;

        const res = redactMessages(messages, ruleOpts);
        if (!res.changed) return chained;

        writeAudit({
          kind: 'pre-step',
          agent: payload?.agent?.name ?? payload?.agent?.id ?? null,
          turn: payload?.turn ?? null,
          step: payload?.step ?? null,
          rules: [...new Set(res.hits.map((h) => h.rule))],
          count: res.hits.length,
          samples: res.hits.slice(0, 5).map((h) => ({ rule: h.rule, label: h.label, preview: preview(h.match) })),
        });

        return {
          kind: 'enter',
          messages: res.messages,
          ...(chained && chained.kind === 'enter' && chained.startsRequestSeries ? { startsRequestSeries: true } : {}),
        };
      } catch {
        return chained;
      }
    });
    return () => dispose?.();
  }, `${PLUGIN_ID}: pre-step redaction`);
}

export const describe = () => ({
  name: PLUGIN_ID,
  rules: RULES.map((r) => ({ id: r.id, label: r.label, defaultEnabled: DEFAULT_ENABLED.includes(r.id) })),
  injectionPoints: ['tools/post-execute', 'agent/pre-step'],
});
