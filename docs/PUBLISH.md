# 发布与收录清单

## 进度

| 步骤 | 状态 |
| --- | --- |
| GitHub 仓库 | ✅ https://github.com/jwcy-jy/dsh-redact-guard （public，default `main`） |
| main + tag 推送 | ✅ tag `v0.1.2` → `c2cd153` |
| npm 发布 | ✅ `0.1.2`（maintainer `jycy_cy`，dist-tags `latest: 0.1.2`，2026-12-01T10:35Z 发布） |
| 市场收录 PR | 🟡 https://github.com/skillpie/dsh-plugins/pull/3 —— **open / mergeable=true**，+16 −0，仅改 `entries`；旧 PR #2 已于 2026-11-29T09:20:39Z 自行关闭，线上 `plugins.json` 仍 10 条、无本插件 ⇒ **等维护者合并** |

发布件：`dsh-redact-guard@0.1.2`（latest），tarball **15 files / 37.7 kB packed / 96.1 kB unpacked**。`0.1.1` 为旧版本，其 tarball 含 14 处本机绝对路径，已被 `0.1.2` 取代。
目录：`<本仓库路径>`（原名 `dsh-sec-redactor`，已改名）。

---

## 1. npm 发布（已完成）

已发布版本与产物：

| 项 | 值 |
| --- | --- |
| 版本 | `0.1.2`（npm `latest`） |
| shasum | `21f9dd24cfa29d3cdd0d10e01edfc0a20e0251f4` |
| integrity | `sha512-FF80nY7kB0w+C…oItnkvPssNzfg==` |
| 体积 | 37.7 kB packed / 96.1 kB unpacked / 15 files |
| 依赖 | 无（纯 ESM，零 runtime deps） |

线上核验：

```powershell
npm view dsh-redact-guard version          # 0.1.2
npm view dsh-redact-guard dist-tags        # { latest: '0.1.2' }
npm view dsh-redact-guard maintainers
```

真装验证（临时目录，与发布包一致）：

```powershell
npm install dsh-redact-guard               # added 1 package，解析到 0.1.2
node -e "import('dsh-redact-guard').then(m=>console.log(m.name))"
# → dsh-redact-guard
```

### 已知残留：`0.0.0-stage` 占位版本

npm 的 staged publishing 机制在首发时自动插入了一个 `0.0.0-stage` 占位版本
（stub，2 files / 338 B，description 为 "Temporary package placeholder for staged
publishing"）。它**删不掉**：`npm unpublish` 与直接 `DELETE /-/rev/...` 都返回
`403 Granular access tokens that bypass two-factor authentication may not perform
this action`（见 https://gh.io/npm-gat-bypass2fa-deprecation）。

影响面为零：默认 `npm install` 与 `latest` dist-tag 都指向 `0.1.2`，占位版本只在
`npm view versions` 列表里可见。**决定不处理**。

### 已发布 tarball 的脱敏状态

| 版本 | tarball 内本机绝对路径 | 结论 |
| --- | --- | --- |
| `0.1.1` | **14 处**（README / docs/PUBLISH.md / docs/hook-order-vs-defend.md） | 已发布，无法修改，被 `0.1.2` 取代 |
| `0.1.2` | **0 处** | 当前 `latest`，从 registry 拉包解包复验通过 |

`0.1.2` 的发版前置检查固定三步（缺一不可）：`npm pack --dry-run` 看文件清单 →
`npm pack` 出真实 tgz → **解包后**扫描绝对路径。只扫工作树会漏，因为 `files`
白名单里包含 `docs/`。

### 发布用 token 的处置

`0.1.2` 发布时用的是一个**临时 userconfig**：在同一次 shell 调用内把
`//registry.npmjs.org/:_authToken=<token>` 写进 `%TEMP%` 下的随机文件名，
所有 npm 命令带 `--userconfig=<tmp>`，`finally` 块里 `Remove-Item` 删除。
整个过程 token 不落 `~/.npmrc`、不进 git、不进日志，发布后 `Test-Path` 复验残留为
`False`。

历史遗留：早前那次发布（`0.1.1`）用的是 granular token，其明文曾出现在对话历史里，
且带 `bypass_2fa`；npm 的 `DELETE /-/token/...` 对 bypass-2fa token 返回 403，未能
远程撤销。如需彻底作废，请在
https://www.npmjs.com/settings/jycy_cy/tokens 手动 Revoke 旧的 bypass-2fa token。

后续发新版（同样走临时 userconfig，不把 token 写进任何持久文件）：

```powershell
cd <本仓库路径>
npm version patch          # 或 minor / major
# 在同一次 pwsh 调用内建临时 userconfig，然后：
npm publish --userconfig=$tmp --access=public
git push --follow-tags
```

> 坑：pwsh 里若设了 `$ErrorActionPreference='Stop'`，npm 往 stderr 写的
> `npm notice ...` 会被当成 NativeCommandError 抛出，命令看起来「失败」但实际可能
> 已发布成功。跑 npm 发布时不要设 `Stop`，用 `2>&1 | Out-String` 收全文后判
> `$LASTEXITCODE`。

---

## 2. GitHub 仓库（已完成）

`package.json` 的 repository / homepage / bugs 都指向
`https://github.com/jwcy-jy/dsh-redact-guard`。

| 项 | 值 |
| --- | --- |
| 可见性 | public |
| default branch | `main` |
| tag | `v0.1.2` → `c2cd153`（`v0.1.1` → `fe32517`） |
| git 身份 | `jwcy-jy <338429255+jwcy-jy@users.noreply.github.com>` |

> 本机 `git clone/fetch` 到 github.com 时常被 reset（`Recv failure: Connection was
> reset`），但 `api.github.com` 一直通。读远端文件走
> `api.github.com/repos/<owner>/<repo>/contents/<path>`（返回 JSON 包 base64，
> 解析：`[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($j.content))`）。

---

## 3. 市场收录（skillpie/dsh-plugins）

收录入口是仓库里的 **`dsh-plugins-plugin/plugins.json`**（不是目录清单，也不是
`catalog-provider-page.schema.json` 那套）。该文件 `entries[]` 每项字段：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `package` | ✅ | npm 包名 |
| `title` | ✅ | 中文名，插件页标题 |
| `description` | 建议 | 中文一句话简介 |
| `version` | 建议 | 之后由日更 Actions / `publish_npm.sh` 自动对齐 npm latest |
| `tags` | 建议 | ≤8 个 |
| `homepage` | 建议 | 项目主页 |
| `author` | 建议 | npm 用户名 |
| `category` | 可选 | 见下 |
| `descriptionEn` / `stars` / `downloads` / `icon` / `screenshots` | 自动 | 由 `dsh-plugins-plugin/scripts/enrich.mjs` 补齐 |

现有 10 条 entry 的 `category` 实测取值：`model` / `remote` / `skill` / `tools` /
`git` / `browser` / `ui` / `workflow` / `session`，另有一条留空。
本插件用 **`security`**（首个该分类，若对方不收新分类就退到 `session`）。

**已提交**：PR https://github.com/skillpie/dsh-plugins/pull/3
（`head: jwcy-jy:main` → `base: skillpie:main`，1 commit，+16 −0，mergeable，open）。
上一版 PR #2 已于 2026-11-29T09:20:39Z 由我自己误关，fork 一并删除，本次重新 fork 后重提。

待贴入的条目对象在 **`docs/skillpie-entry.json`**（含 `$comment`，贴之前删掉）。

### 后续改动路径

**A. 网页 PR**

1. 打开 `https://github.com/skillpie/dsh-plugins/edit/main/dsh-plugins-plugin/plugins.json`
2. 在 `entries` 数组末尾粘贴 `docs/skillpie-entry.json` 的对象（去掉 `$comment`）
3. 提交 → GitHub 自动 fork + 开 PR

**B. 本地 clone**

```powershell
git clone --depth 1 https://github.com/skillpie/dsh-plugins.git
cd dsh-plugins
# 编辑 dsh-plugins-plugin/plugins.json，追加 docs/skillpie-entry.json 的对象
node dsh-plugins-plugin/scripts/enrich.mjs    # 补齐 version/stars/downloads/descriptionEn
git checkout -b feat/add-dsh-redact-guard
git commit -am "feat: add dsh-redact-guard"
git push -u origin feat/add-dsh-redact-guard
```

**C. GitHub API（本次实际用的路径，本机最可靠）**

fork `skillpie/dsh-plugins` → `PUT /repos/jwcy-jy/dsh-plugins/contents/dsh-plugins-plugin/plugins.json`
（带 `sha`、`branch: main`、base64 content）→ `POST /repos/skillpie/dsh-plugins/pulls`
（`head: "jwcy-jy:main"`、`base: "main"`）。

> `docs/catalog-entry.json` 是**另一套**（`dsh-community-market` 的 catalog provider
> 格式，`schemaVersion 1.0.0`），只有当对方要自建目录页时才用；skillpie 这个仓库不收它。

---

## 附：本机已完成的验证证据

| 项目 | 结果 |
| --- | --- |
| `npm test` | smoke **22 passed / 0 failed**；hook **38 passed / 0 failed** |
| `npm pack --dry-run --json` | **15 files**，37.7 kB packed / 96.1 kB unpacked |
| tarball 真装 | `npm install dsh-redact-guard` → `added 1 package`，解析 **0.1.2** |
| 线上 tarball 脱敏复验 | `npm pack dsh-redact-guard@0.1.2` 解包后扫本机路径 → **0 处**；BOM=0、U+FFFD=0 |
| ESM 入口 | `import('dsh-redact-guard')` → `name=dsh-redact-guard`，`inject=["tools","agents"]` |
| 子路径导出 | `import('dsh-redact-guard/redactor')` → `AKIA…`/`ghp_…` 均被替换为 `[REDACTED:*]` |
| 类型消费 | `tsc --noEmit --strict --module nodenext` 消费 `.mts` → **exit 0** |
| 市场 schema | `docs/catalog-entry.json` 经 ajv（draft 2020 + ajv-formats）validate → valid |
| 命名查重 | 8 个候选名 + `dsh-sec-redactor` + `@jwcy-jy/dsh-sec-redactor` 全部 E404（FREE） |
