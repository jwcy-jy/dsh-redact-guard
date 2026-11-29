/**
 * Type surface for dsh-redact-guard's rule engine.
 * Mirrors lib/redactor.js — keep both in sync when adding rules.
 */

/** One redaction rule: a named regex with a fixed placeholder. */
export interface Rule {
  /** Stable identifier, used in `enabled` lists and audit ledger entries. */
  id: string;
  /** Human-readable description for audit output. */
  label: string;
  /** Text substituted for a match, e.g. `[REDACTED:github-token]`. */
  placeholder: string;
  /** Regex source (no flags). Compiled with `g` internally. */
  pattern: string;
  /**
   * Optional context guard: an extra regex source that must ALSO match
   * somewhere in the scanned string before this rule applies.
   */
  flagPattern?: string;
}

/** A single replacement recorded by the engine. */
export interface RedactionHit {
  /** Rule id that produced this hit. */
  rule: string;
  /** Rule label. */
  label: string;
  /** The exact matched substring (kept for `redactDerived` replay). */
  match: string;
  /** What it was replaced with. */
  replacement: string;
}

/** Options accepted by the redaction functions. */
export interface RedactOptions {
  /** Rule ids to activate. Empty/omitted = DEFAULT_ENABLED. */
  enabled?: string[];
}

/** Result of redacting a plain string. */
export interface RedactTextResult {
  text: string;
  hits: RedactionHit[];
}

/** Result of redacting a message list. */
export interface RedactMessagesResult {
  messages: Array<object>;
  hits: RedactionHit[];
  /** False when every message kept its original object reference. */
  changed: boolean;
}

/** All built-in rule ids shipped with the plugin. */
export type RuleId =
  | 'private-key-block'
  | 'aws-access-key'
  | 'aws-secret-key'
  | 'github-token'
  | 'slack-token'
  | 'jwt'
  | 'anthropic-key'
  | 'openai-key'
  | 'deepseek-key'
  | 'url-credentials'
  | 'authorization-header'
  | 'generic-assignment'
  | 'cn-id-card'
  | 'cn-mobile'
  | 'bank-card'
  | 'email'
  | 'user-home-path';

/** Every rule definition, in evaluation order. */
export declare const RULES: Rule[];

/** Rule ids enabled when `opts.enabled` is omitted or empty. */
export declare const DEFAULT_ENABLED: string[];

/**
 * Redact secrets in a single string.
 * Non-string / empty input returns `{ text, hits: [] }` unchanged.
 */
export declare function redactText(input: string, opts?: RedactOptions): RedactTextResult;

/**
 * Redact a message list (block-array or string `content`, plus optional
 * top-level `text`). Untouched messages keep their original object identity
 * so the host can diff/cache cheaply.
 */
export declare function redactMessages(
  messages: Array<object> | undefined,
  opts?: RedactOptions,
): RedactMessagesResult;

/**
 * Replay already-recorded hits onto a derived string (e.g. a summary produced
 * from the masked transcript), keeping source and derivative consistent.
 */
export declare function redactDerived(
  text: string,
  hits: Array<Pick<RedactionHit, 'match' | 'replacement'>>,
): { text: string; changed: boolean };
