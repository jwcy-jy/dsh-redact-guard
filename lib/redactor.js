// Deterministic secret detection + redaction over plain strings.
// No external dependencies: this module must load inside the DSH host without
// any install step (plugins are composed as patches, deps are hoisted).
//
// Design contract:
//  - redactText(text) never throws on odd input; returns the original string
//    when nothing matches.
//  - Every hit records rule id + label + the ORIGINAL matched text. The original
//    is needed to rewrite already-emitted messages consistently; it must never
//    be written to the audit ledger verbatim (see index.js preview()).
//
// NOTE on regex flags: JavaScript has no inline `(?i)` group, so every pattern
// here is compiled with the 'gi' flags and written without case assumptions.

/**
 * @typedef {object} Rule
 * @property {string} id
 * @property {string} label
 * @property {string} placeholder
 * @property {string} pattern source (no flags)
 * @property {string} [flagPattern] extra pattern source that must ALSO match
 *   somewhere in the scanned string before this rule applies (context guard).
 */

/** @type {Rule[]} */
export const RULES = [
  // --- structured credentials -------------------------------------------------
  {
    id: 'private-key-block',
    label: 'PEM private key block',
    placeholder: '[REDACTED:private-key]',
    pattern: '-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----[\\s\\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----',
  },
  {
    id: 'aws-access-key',
    label: 'AWS access key id',
    placeholder: '[REDACTED:aws-access-key]',
    pattern: '\\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\\b',
  },
  {
    id: 'github-token',
    label: 'GitHub token',
    placeholder: '[REDACTED:github-token]',
    pattern: '\\bgh[pousr]_[0-9A-Za-z]{36,}\\b',
  },
  {
    id: 'slack-token',
    label: 'Slack token',
    placeholder: '[REDACTED:slack-token]',
    pattern: '\\bxox[baprs]-[0-9A-Za-z-]{8,}\\b',
  },
  {
    id: 'jwt',
    label: 'JWT',
    placeholder: '[REDACTED:jwt]',
    pattern: '\\beyJ[0-9A-Za-z_-]{8,}\\.eyJ[0-9A-Za-z_-]{8,}(?:\\.[0-9A-Za-z_-]{4,})?\\b',
  },
  {
    id: 'anthropic-key',
    label: 'Anthropic-style API key',
    placeholder: '[REDACTED:api-key]',
    pattern: '\\bsk-ant-[0-9A-Za-z_-]{16,}\\b',
  },
  {
    id: 'openai-key',
    label: 'OpenAI-style API key',
    placeholder: '[REDACTED:api-key]',
    pattern: '\\bsk-[0-9A-Za-z_-]{16,}\\b',
  },
  {
    id: 'deepseek-key',
    label: 'DeepSeek-style API key',
    placeholder: '[REDACTED:api-key]',
    pattern: '\\bsk-[0-9a-f]{24,}\\b',
  },
  {
    id: 'url-credentials',
    label: 'URL with embedded credentials',
    placeholder: '[REDACTED:url-credentials]',
    // scheme://user:pass@host -> keep scheme + user, drop only the password
    pattern: '([0-9A-Za-z][0-9A-Za-z+.-]*://)([0-9A-Za-z_.%-]{1,64}):([^/@\\s]{1,})(@)',
  },
  {
    id: 'authorization-header',
    label: 'Authorization header value',
    placeholder: '[REDACTED:bearer-token]',
    // Authorization: [Bearer] <value>   /   x-api-key: <value>
    pattern: '\\b(authorization|proxy-authorization|x-api-key|api[-_]?key|access[-_]?token|auth[-_]?token)\\b(\\s*[:=]\\s*)(["\']?)((?:bearer|basic|token|jwt)\\s+)?([0-9A-Za-z._~+\\/-]{8,}=*)(?=["\'\s,;}&\]\\n<]|$)',
  },
  {
    id: 'generic-assignment',
    label: 'Generic secret assignment',
    placeholder: '[REDACTED:secret]',
    // ANY identifier naming a secret + = / : + quoted-or-raw value
    pattern: '\\b([0-9A-Za-z_.-]*?(?:secret|token|apikey|api_key|password|passwd|pwd|credential|private_key|access_key|session_key|session|cookie|bearer|api_secret)[0-9A-Za-z_.-]*)(\\s*[=:]\\s*)(["\']?)([^"\'\\n,;]{8,})(?=\\3)',
  },
  {
    id: 'aws-secret-key',
    label: 'AWS secret access key',
    placeholder: '[REDACTED:aws-secret-key]',
    pattern: '(?<=["\'=:]\\s?)[0-9A-Za-z/+=]{40}(?=["\'\\s,;\\]}]|$)',
    flagPattern: '\\baws\\b.{0,60}\\bsecret\\b|\\bsecret\\b.{0,20}\\baccess\\s*key\\b|AWS_SECRET_ACCESS_KEY',
  },
  // --- personal identifiers --------------------------------------------------
  {
    id: 'cn-id-card',
    label: 'PRC national ID number',
    placeholder: '[REDACTED:id-number]',
    pattern: '\\b[1-9][0-9]{5}(?:19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])[0-9]{3}[0-9Xx]\\b',
  },
  {
    id: 'cn-mobile',
    label: 'PRC mobile number',
    placeholder: '[REDACTED:phone]',
    pattern: '\\b(?:\\+?86[- ]?)?1[3-9][0-9]{9}\\b',
  },
  {
    id: 'bank-card',
    label: 'Bank card number',
    placeholder: '[REDACTED:card-number]',
    pattern: '\\b(?:[0-9][ -]?){15,18}[0-9]\\b',
    flagPattern: '\\b(bank|card|credit|debit|visa|mastercard|unionpay)\\b|银联|银行卡|卡号',
  },
  {
    id: 'email',
    label: 'Email address',
    placeholder: '[REDACTED:email]',
    pattern: '\\b[0-9A-Za-z._%+-]+@[0-9A-Za-z](?:[0-9A-Za-z-]*[0-9A-Za-z])?(?:\\.[A-Za-z]{2,})+\\b',
  },
  {
    id: 'user-home-path',
    label: 'Home directory path',
    placeholder: '[REDACTED:user-path]',
    pattern: '(?:[A-Za-z]:\\\\Users\\\\|/home/|/Users/)([0-9A-Za-z._-]{1,48})',
  },
];

/** Rules enabled by default. Four are opt-in because they fire constantly on
 *  ordinary engineering output and would make the transcript useless:
 *  email, user-home-path, bank-card, aws-secret-key. */
export const DEFAULT_ENABLED = RULES.filter(
  (r) => r.id !== 'email' && r.id !== 'user-home-path' && r.id !== 'bank-card' && r.id !== 'aws-secret-key',
).map((r) => r.id);

/** Lazy compile + degrade: a pattern the engine rejects disables only its own
 *  rule, never the whole plugin. */
const compiled = new Map();
const compiledFlags = new Map();

/** @param {Rule} rule @returns {RegExp|null} */
function getRegex(rule) {
  if (compiled.has(rule.id)) return compiled.get(rule.id);
  let re = null;
  try {
    re = new RegExp(rule.pattern, 'gi');
  } catch {
    re = null;
  }
  compiled.set(rule.id, re);
  return re;
}

/** @param {Rule} rule @returns {RegExp|null} */
function getFlagRegex(rule) {
  if (compiledFlags.has(rule.id)) return compiledFlags.get(rule.id);
  let re = null;
  if (rule.flagPattern) {
    try {
      re = new RegExp(rule.flagPattern, 'i');
    } catch {
      re = null;
    }
  }
  compiledFlags.set(rule.id, re);
  return re;
}

/**
 * Two structural rules rebuild a readable skeleton (so the transcript still
 * says WHICH credential vanished); everything else collapses to a placeholder.
 *
 * @param {Rule} rule @param {any[]} args replace-callback args (args[1..] = groups)
 * @returns {string}
 */
function render(rule, args) {
  switch (rule.id) {
    case 'url-credentials':
      // $1 scheme://  $2 user  $4 @   -> password gone, host kept
      return `${args[1]}${args[2]}:***@`;
    case 'authorization-header':
      // $1 header $2 separator $3 quote $4 auth-scheme
      return `${args[1]}${args[2]}${args[3]}${args[4] ?? ''}${rule.placeholder}`;
    case 'generic-assignment':
      // $1 identifier $2 separator $3 quote
      return `${args[1]}${args[2]}${args[3]}${rule.placeholder}`;
    default:
      return rule.placeholder;
  }
}

/**
 * @param {string} input
 * @param {{enabled?: string[]}} [opts]
 * @returns {{ text: string, hits: Array<{rule:string,label:string,match:string,replacement:string}> }}
 */
export function redactText(input, opts = {}) {
  const enabled = new Set(Array.isArray(opts.enabled) && opts.enabled.length ? opts.enabled : DEFAULT_ENABLED);
  /** @type {Array<{rule:string,label:string,match:string,replacement:string}>} */
  const hits = [];
  if (typeof input !== 'string' || input.length === 0) return { text: typeof input === 'string' ? input : '', hits };

  let text = input;
  for (const rule of RULES) {
    if (!enabled.has(rule.id)) continue;
    const re = getRegex(rule);
    if (!re) continue;
    if (rule.flagPattern) {
      const flag = getFlagRegex(rule);
      if (!flag) continue;
      flag.lastIndex = 0;
      if (!flag.test(text)) continue;
    }
    re.lastIndex = 0;
    text = text.replace(re, (...args) => {
      const full = args[0];
      const replacement = render(rule, args);
      if (full !== replacement) hits.push({ rule: rule.id, label: rule.label, match: full, replacement });
      return replacement;
    });
  }
  return { text, hits };
}

/**
 * Rewrite a message list. Messages needing no change keep their original object
 * reference so the host can still diff/cache cheaply.
 *
 * @param {Array<object>|undefined} messages
 * @param {{enabled?: string[]}} [opts]
 * @returns {{ messages: Array<object>, hits: Array<object>, changed: boolean }}
 */
export function redactMessages(messages, opts = {}) {
  if (!Array.isArray(messages) || messages.length === 0) return { messages: Array.isArray(messages) ? messages : [], hits: [], changed: false };
  /** @type {Array<object>} */
  const allHits = [];
  let changed = false;

  const next = messages.map((msg) => {
    if (!msg || typeof msg !== 'object') return msg;
    /** @type {Array<object>} */
    const localHits = [];
    let patched = msg;

    // content may be a block array or a plain string depending on call site
    if (Array.isArray(msg.content)) {
      let dirty = false;
      const out = msg.content.map((block) => {
        if (block && block.type === 'text' && typeof block.text === 'string') {
          const r = redactText(block.text, opts);
          if (r.hits.length) {
            dirty = true;
            localHits.push(...r.hits);
            return { ...block, text: r.text };
          }
        }
        return block;
      });
      if (dirty) {
        patched = { ...patched, content: out };
        changed = true;
      }
    } else if (typeof msg.content === 'string') {
      const r = redactText(msg.content, opts);
      if (r.hits.length) {
        patched = { ...patched, content: r.text };
        localHits.push(...r.hits);
        changed = true;
      }
    }

    if (typeof patched.text === 'string') {
      const r = redactText(patched.text, opts);
      if (r.hits.length) {
        patched = { ...patched, text: r.text };
        localHits.push(...r.hits);
        changed = true;
      }
    }

    if (localHits.length) allHits.push(...localHits);
    return patched;
  });

  return { messages: next, hits: allHits, changed };
}

/**
 * Apply hits already recorded for a source string to a derived string (e.g. a
 * summary produced from the masked transcript), keeping original and summary
 * consistent instead of re-detecting.
 * @param {string} text @param {Array<{match:string,replacement:string}>} hits
 * @returns {{ text: string, changed: boolean }}
 */
export function redactDerived(text, hits) {
  if (typeof text !== 'string' || !text || !Array.isArray(hits) || !hits.length) return { text, changed: false };
  let out = text;
  for (const hit of hits) {
    if (!hit || !hit.match || hit.match === hit.replacement) continue;
    out = out.split(hit.match).join(hit.replacement);
  }
  return { text: out, changed: out !== text };
}
