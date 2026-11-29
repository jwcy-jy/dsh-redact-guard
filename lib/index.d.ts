/**
 * Type surface for the dsh-sec-redactor plugin entry (lib/index.js).
 *
 * The plugin registers two Cordis effects inside `apply(ctx)`:
 *  - `tools/post-execute`  (waterfall) — redacts tool results before they
 *    enter the model context.
 *  - `agent/pre-step`      (waterfall) — redacts user messages before every
 *    LLM request.
 *
 * Hook payload/return shapes follow the host contracts documented at the top
 * of lib/index.js; they are typed loosely here because the plugin must load
 * across the declared `dsh.engines` range without host type imports.
 */

import type { RedactionHit } from './redactor.js';

/** Persisted / inline settings for the plugin. */
export interface RedactorConfig {
  /**
   * Rule ids to activate. Omit or pass an empty array to use
   * `DEFAULT_ENABLED` from ./redactor.js.
   */
  enabled?: string[];
  /** Append every redaction to the audit ledger. Default `true`. */
  audit?: boolean;
  /**
   * Directory holding `ledger.jsonl`.
   * Default `$DSH_HOME/dsh-sec-redactor` (or `~/.dsh/dsh-sec-redactor`).
   */
  auditDir?: string;
  /**
   * Tool names to leave untouched. Matched case-insensitively by
   * SUBSTRING against the tool name.
   */
  skipTools?: string[];
  /** Redact tool results at `tools/post-execute`. Default `true`. */
  redactToolContent?: boolean;
  /** Redact pre-step messages at `agent/pre-step`. Default `true`. */
  redactPreStep?: boolean;
}

/** Minimal structural view of the host plugin context (Cordis). */
export interface PluginContext {
  /** Register an effect with optional cleanup and a display label. */
  effect(fn: () => (() => void) | void, label?: string): void;
  [key: string]: unknown;
}

/** One `samples[]` item of the JSONL audit ledger. Shape only — never the secret. */
export interface AuditSample {
  rule: string;
  label: string;
  /** Masked preview: first 4 chars + `…` + asterisks + `(length)`. */
  preview: string;
}

/**
 * One line of the JSONL audit ledger. Two shapes share this type, discriminated
 * by `kind`; `ts` is prepended by the writer.
 */
export interface AuditEntry {
  ts: string;
  kind: 'tool-output' | 'pre-step';
  /** `tool-output` only: the tool name that produced the redacted result. */
  tool?: string | null;
  /** `pre-step` only: agent identity, turn and step of the request. */
  agent?: string | null;
  turn?: number | null;
  step?: number | null;
  /** Deduplicated rule ids that fired. */
  rules: string[];
  /** Total hit count (may exceed `samples.length`, capped at 5). */
  count: number;
  samples: AuditSample[];
}

/** Summary returned by `describe()` — safe to render in UIs. */
export interface PluginDescription {
  name: string;
  rules: Array<{ id: string; label: string; defaultEnabled: boolean }>;
  injectionPoints: Array<'tools/post-execute' | 'agent/pre-step'>;
}

/** Plugin name, as registered with the host. */
export declare const name: string;

/** Injection targets the plugin uses. */
export declare const inject: Array<'tools' | 'agents'>;

/**
 * Activate the plugin. Reads `$DSH_HOME/dsh-sec-redactor.settings.json` for
 * defaults, then applies `inputConfig` on top (input wins per key).
 */
export declare function apply(ctx: PluginContext, inputConfig?: RedactorConfig): void;

/** Static self-description for settings UIs and CLI listing. */
export declare function describe(): PluginDescription;
