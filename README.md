# dsh-sec-redactor

DSH 的安全插件：**在文本变成"模型可见"之前做规则化脱敏**，并留一份不含原文的审计台账。

它不修改磁盘上的文件、不拦截网络请求、也不改变工具的真实执行结果 —— 它只改写**送给模型的那一份拷贝**。

---

## 安装

本仓库是一个普通 npm 包 + 一条 profile patch（`cordis.patch.yml`），没有 `plugin.json`。

发布后可直接装进 profile：

```powershell
cd D:\deepseek-harness\profiles\desktop
npm install dsh-sec-redactor
```

或者从本地目录整体拷进去：

```powershell
Copy-Item D:\deepseek-harness\dsh-sec-redactor `
          D:\deepseek-harness\profiles\desktop\node_modules\dsh-sec-redactor -Recurse -Force
```

然后**重启 DSH**。装配期 `applyDependencyPatches` 会读各包的 `dsh.bundle.patch`，把
`cordis.patch.yml` 里那行 `- insert: [{id: dsh-sec-redactor, name: dsh-sec-redactor}]`
合成进依赖树；profile 根 `profiles/desktop/cordis.yml` 本身是刻意留空的 entry list。
运行中往 node_modules 里塞东西不会热生效。

`package.json` 的 `engines.dsh` 声明：`>=0.2.0-rc.1 <0.3.0-0 || >=0.2.1-alpha.1 <0.2.1`
（`engines.node` 为 `>=20`）。该声明是**兼容性声明**，宿主安装器与加载器不会强制校验。

> 字段位置：`engines.dsh` 在**顶层 `engines`** 下，和 `engines.node` 并列 —— 不在 `dsh` 块里。
> `dsh` 块只接受 `manifestVersion` / `bundle` / `profile` / `client`（见
> `@deepseek-ai/dsh-package-manifest` 的 `DshManifest`），写错位置会被静默忽略。

---

## 两个注入点

`export const inject = ['tools', 'agents']`，`apply(ctx)` 在里面注册恰好两个 waterfall listener
（契约对照 `@deepseek-ai/dsh-tool-cordis` api-catalog 核实过，见 `lib/index.js:1-14`）：

| 事件 | 签名 / 决策 | 本插件做什么 |
| --- | --- | --- |
| `tools/post-execute` | `(exec, result, next) => PostToolDecision` | 改写工具结果**进入上下文之前**的文本，`content` 与 `value` 两条通道都过 |
| `agent/pre-step` | `(payload, next) => PreStepDecision` | 改写本轮 `messages` 里 user 消息的正文，覆盖非工具来源（用户粘贴、文件内容、回注结果） |

两处都在 `ctx.effect(fn, label)` 内注册，`fn` 返回 dispose 闭包，与 dsh-memoir / dsh-context 的约定一致。
waterfall listener 不返回东西即视为不改链。

### 对上游决策的尊重

插件只做透传与替换，不推翻别的插件已经做出的决定：

- `tools/post-execute`：`chained.kind !== 'accept'`（含 `block`）原样返回，不改写（`lib/index.js:123-124` 一类判断）。
- `agent/pre-step`：`chained.kind !== 'enter'`（含 `reject`）原样返回。**曾经有过 bug**：早期版本只要有命中就无条件返回 `enter`，等于把上游"停止本回合"的决定悄悄改回"继续"。现在由 `test/hook.mjs` 的 `pre-step passes a reject through` 断言锁住。

### 双通道（关键实现细节）

`PostToolDecision` 的两个 accept 分支在宿主契约里是**互斥**的：只能替换 `content` 或 `value` 之一，
同时带两条会在 `execute()` 的 try/catch 里抛 TypeError，把每次命中都变成 `isError` 结果。
所以代码把两条通道**都脱敏**，但只返回一条（`lib/index.js:195-198`）：

```js
const failed = Boolean(base.isError ?? result?.isError);
const out = { kind: 'accept' };
if (hasContent) out.content = nextContent ?? result?.content ?? [];
else if (hasValue && !failed) out.value = valueDirty ? nextValue : sourceValue;
else return chained;
if (base.additionalContexts !== undefined) out.additionalContexts = base.additionalContexts;
return out;
```

优先级：**content 通道优先**（宿主会把它 merge 回原结果，`kind` 与 `isError` 都保住，失败结果也能覆盖）；
只有在完全没有 content 数组时才退到 value，且**绝不给失败结果替换 value**。

注意 `else return chained` 这一支：命中存在、但既没有 content 也没有可替换的 value 时，原样透传
（`test/hook.mjs` 的 `no content channel manufactured for a failed result` 与
`result without content is left alone` 锁住这两条）。

`redactJsonValue` 递归处理 object/array，**key 与 string value 都过一遍规则**（key 本身可能就叫 `api_key`）。

---

## 规则

`lib/redactor.js` 导出 17 条规则（`RULES.length === 17`）。默认开启 **13 条**（`DEFAULT_ENABLED.length === 13`），
占位符统一是 ASCII 的 `[REDACTED:<name>]`。

### 默认开启

| id | 抓什么 | 占位符 |
| --- | --- | --- |
| `private-key-block` | PEM `-----BEGIN … PRIVATE KEY-----` 整块 | `[REDACTED:private-key]` |
| `aws-access-key` | `AKIA…` 形式的 access key id | `[REDACTED:aws-access-key]` |
| `github-token` | `\bgh[pousr]_[0-9A-Za-z]{36,}\b` | `[REDACTED:github-token]` |
| `slack-token` | `xox[baprs]-…` | `[REDACTED:slack-token]` |
| `jwt` | `eyJ….eyJ…` 两段式 | `[REDACTED:jwt]` |
| `anthropic-key` | `sk-ant-…` | `[REDACTED:api-key]` |
| `openai-key` | `sk-…`（OpenAI 形状） | `[REDACTED:api-key]` |
| `deepseek-key` | DeepSeek key 形状 | `[REDACTED:api-key]` |
| `url-credentials` | `scheme://user:pass@host` 的密码段 | `[REDACTED:url-credentials]` |
| `authorization-header` | `Authorization: Bearer …` | `[REDACTED:bearer-token]` |
| `generic-assignment` | `xxx_secret/token/key = "…"` 这类赋值 | `[REDACTED:secret]` |
| `cn-id-card` | 18 位身份证号（带日期段校验） | `[REDACTED:id-number]` |
| `cn-mobile` | 中国大陆手机号（可带 `+86`） | `[REDACTED:phone]` |

### 默认关闭（需显式打开）

| id | 占位符 | 为什么默认关 |
| --- | --- | --- |
| `aws-secret-key` | `[REDACTED:aws-secret-key]` | 40 位 base64-ish 串，单独出现极易误伤；带 `flagPattern`（要求上下文出现 `aws`/`secret`/`AWS_SECRET_ACCESS_KEY`）才建议开 |
| `bank-card` | `[REDACTED:card-number]` | 15–19 位连续数字在日志里遍地都是；`flagPattern` 要求出现 bank/card/银联/银行卡/卡号 |
| `email` | `[REDACTED:email]` | 普通工程输出里到处都是，全打码会让记录没法读 |
| `user-home-path` | `[REDACTED:user-path]` | 同上，`C:\Users\…` / `/home/…` 出现频率极高 |

源码注释原话（`lib/redactor.js:138-143`）：这四条"fire constantly on ordinary engineering output and
would make the transcript useless"。

### 保留骨架的三条

`render()` 对结构类规则**不是整段抹掉**，而是重建可读骨架，让记录仍说明"哪一种凭据消失了"：

- `url-credentials` → 保留 scheme + user + host，密码段变 `***`
- `authorization-header` / `generic-assignment` → 保留前缀、分隔符和 key 名，只把 secret 值换成占位符

其余规则整段替换为 placeholder。

### 容错

正则在首次使用时懒编译（`getRegex` 用 `'gi'`、`getFlagRegex` 用 `'i'`，结果缓存在 Map 里）。
**某条 pattern 被引擎拒绝只禁用它自己，不会拖垮整个插件**（`lib/redactor.js:151-176`）。

`redactor.js` 的对外导出只有 5 个：`RULES`、`DEFAULT_ENABLED`、`redactText(input, opts)`、
`redactMessages(messages, opts)`、`redactDerived(text, hits)`。**没有熵检测**，没有 `scanAssignments` 之类的额外扫描器 —— 一切命中都来自上面那 17 条 pattern。

---

## 配置

配置有两个来源，`inputConfig`（宿主传入）优先于 settings 文件：

settings 文件路径 = **`$DSH_HOME/dsh-sec-redactor.settings.json`**，
其中 `DSH_HOME = process.env.DSH_HOME || ~/.dsh`。文件不存在或 JSON 解析失败都当作 `{}`。

| 键 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `enabled` | string[] | — | **规则 id 数组**（不是布尔）。给了非空数组就用它，否则回落到 `DEFAULT_ENABLED` |
| `audit` | boolean | `true` | 是否写台账 |
| `auditDir` | string | `$DSH_HOME/dsh-sec-redactor` | 台账目录，文件名固定 `ledger.jsonl` |
| `skipTools` | string[] | `[]` | 按工具名**小写子串**匹配跳过脱敏（如公网 diff、日志 tail 之类需要原文的工具） |
| `redactToolContent` | boolean | `true` | 关掉 `tools/post-execute` 这条路径 |
| `redactPreStep` | boolean | `true` | 关掉 `agent/pre-step` 这条路径 |

### 关于"总开关"的诚实说明

**当前代码没有布尔总开关。** `enabled` 接受的是规则 id 数组，传 `false` 或 `[]` 都会
回落到全部 13 条默认规则（`lib/index.js:62`）。要"彻底停用"只有三条路：

1. 把包从 `profiles/desktop/node_modules` 移除，或删掉 `cordis.patch.yml` 那行 insert，然后重启；
2. settings 里同时写 `"redactToolContent": false, "redactPreStep": false`（两个注入点各自 early-return）；
3.  `"enabled": []` **不行** —— 它等于默认全开。

配置**只在 `apply()` 时读一次**，没有轮询、没有热更新；改 settings 文件后需要重启 DSH 才生效。

---

## 审计台账

默认路径：`$DSH_HOME\dsh-sec-redactor\ledger.jsonl`（JSON Lines，一行一条）。
写入走串行 promise 链 + 首次 `mkdir(recursive)`，**任何写失败都静默吞掉**，绝不影响 agent 回合。

两种条目：

```json
{"ts":"2026-11-29T05:03:11.123Z","kind":"tool-output","tool":"shell",
 "rules":["github-token"],"count":1,
 "samples":[{"rule":"github-token","label":"GitHub token","preview":"ghp_…************************************(40)"}]}
{"ts":"2026-11-29T05:03:12.456Z","kind":"pre-step","agent":"lead","turn":3,"step":7,
 "rules":["url-credentials"],"count":1,"samples":[…]}
```

`preview` 只保留形状、**永不含原文**（`lib/index.js:66-70`）：

- 长度 ≤ 8 → `'*' × 长度 + '(长度)'`
- 否则 → `前4字符 + '…' + '*' × min(长度-4, 24) + '(长度)'`

例：40 字符的 `ghp_AAAA…` → `ghp_…` + 24 个 `*` + `(40)`。

台账自身的价值与风险都写清楚：它是**事后取证**用的（哪条规则、在哪个工具、命中几次），
但它仍然落在本机磁盘上。如果你的威胁模型包含"这台机器本身会被读盘"，把 `audit` 设为 `false`。

---

## 已知边界

- **只覆盖两条入口。** 工具直接写文件、模型主动读盘、子 agent 自己的上下文都不经过这里。
- **规则式，非 ML。** 没有熵检测、没有语义识别；自定义格式（私有 token 前缀）不会命中，除非把它的 id 加进 `RULES`。
- **可能破坏可读性。** `generic-assignment` / `cn-mobile` 会误伤看起来像赋值的普通文本；用 `enabled` 精确挑规则，或用 `skipTools` 排除特定工具。
- **双通道重建依赖宿主形状。** 若上游换了 `PostToolDecision` 的结构，`hasContent`/`hasValue` 的推导需要跟着改；`test/hook.mjs` 的 `value object is redacted recursively` 是这块的哨兵。
- **不是加密，也不是 DLP。** 它降低"秘密进入模型/被云端记录"的概率，不保证；台账和原文文件仍在本地。

---

## 自测

完全离线，不需要重启宿主，用 stub ctx 驱动：

```powershell
cd D:\deepseek-harness\dsh-sec-redactor
node test/smoke.mjs    # 22 passed, 0 failed —— 规则引擎本身
node test/hook.mjs     # 38 passed, 0 failed —— 集成层（两个注入点 + 配置语义 + 台账 + describe）
```

- `test/smoke.mjs`：逐条规则的正/负样本、默认开关矩阵、`render` 骨架、编译失败只降级单条规则。
- `test/hook.mjs`：`inject === ['tools','agents']`、恰好 2 个 listener、事件名正确、
  每个 listener 都有 teardown、`block`/`reject` 原样透传、**content 与 value 双通道都脱敏**、
  `exitCode` 等无关字段存活、干净消息按引用返回（不复制）、不改动原 message 数组、
  `skipTools` 命中（含子串）时原文透传且不写台账、不命中时照常脱敏、
  `enabled:false` / `enabled:[]` 回落 13 条默认（**没有布尔总开关**）、`enabled:['email']` 只跑该条，
  ledger 同时有 `tool-output` 与 `pre-step` 两类、**全文不含原始密钥**、rows 带 rule id 与 preview、
  `describe()` 报告 17 条规则及其默认开关。

当前状态：**60 项断言全绿**（22 + 38）。

---

## 结构

```
dsh-sec-redactor/
├── package.json          # 普通包 + dsh.bundle.patch 指向 cordis.patch.yml
├── cordis.patch.yml      # profile patch：insert 一个 host-half entry
├── README.md
├── CHANGELOG.md
├── LICENSE               # MIT
├── .gitignore
├── docs/
│   └── hook-order-vs-defend.md
├── lib/
│   ├── index.js          # 255 行  两个注入点、配置、审计、双通道重建
│   ├── index.d.ts        # 插件入口类型（config / audit / describe）
│   ├── redactor.js       # 312 行  17 条规则、懒编译、render
│   └── redactor.d.ts     # 规则引擎类型（Rule / RedactionHit / 5 个导出）
└── test/
    ├── smoke.mjs         # 规则引擎
    └── hook.mjs          # 集成层（stub ctx）
```

`export const describe = () => ({ name, rules:[{id,label,defaultEnabled}], injectionPoints })`
（`lib/index.js:251-255`）——给宿主/脚本做自检用，不产生副作用。
