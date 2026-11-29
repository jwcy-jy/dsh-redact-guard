# 发布与收录清单

## 进度

| 步骤 | 状态 |
| --- | --- |
| GitHub 仓库 | ✅ 已建 https://github.com/jwcy-jy/dsh-redact-guard |
| main + tag 推送 | ✅ `main` = `fe32517`，tag `v0.1.1` |
| 市场收录 PR | ✅ 已开 https://github.com/skillpie/dsh-plugins/pull/1 |
| npm 发布 | ⏳ 卡在登录，需在浏览器完成 npm 授权 |

发布件已就绪：`dsh-redact-guard@0.1.1`。
目录：`D:\deepseek-harness\dsh-redact-guard`（已从 `dsh-sec-redactor` 改名）。

npm 发布需要**你自己的 npm 账号**，只能由你授权。

---

## 1. npm 发布

本机当前状态：`npm whoami --registry=https://registry.npmjs.org` → `ENEEDAUTH`。
包名 `dsh-redact-guard` 在 npm 上**当前未被占用**（`npm view dsh-redact-guard version` → E404）。

```powershell
cd D:\deepseek-harness\dsh-redact-guard

# 首次发布前登录（浏览器跳转授权）
npm login --registry=https://registry.npmjs.org

# 确认身份，必须是 dsh-redact-guard 的 owner
npm whoami --registry=https://registry.npmjs.org

# 干跑一次，核对 14 个文件都在
npm publish --dry-run

# 正式发布（publishConfig.access=public，无需再带 --access）
npm publish
```

发布后验证：

```powershell
npm view dsh-redact-guard version
npm view dsh-redact-guard dist.tarball
```

装进 profile（装完**重启 DSH** 才生效，运行中塞 node_modules 不热加载）：

```powershell
cd D:\deepseek-harness\profiles\desktop
npm install dsh-redact-guard
```

> 万一发布前发现名字被抢，改 `package.json` 的 `name`（例如 `@jwcy-jy/dsh-redact-guard`）
> 后重新 `npm pack` + `npm publish`，并同步 `docs/catalog-entry.json` 与
> `docs/skillpie-entry.json` 里的 `package` / `package.name`。

---

## 2. GitHub 仓库

`package.json` 里的 repository / homepage / bugs 都指向
`https://github.com/jwcy-jy/dsh-redact-guard`，仓库**尚未创建**。本机没有 `gh` CLI，
且 `git clone/fetch` 到 github.com 会被 reset（`Recv failure: Connection was reset`），
只有 `api.github.com` 通 —— 所以 push 前先确认网络，必要时挂代理。

网页建空仓库（不要勾 README / .gitignore / LICENSE），然后：

```powershell
cd D:\deepseek-harness\dsh-redact-guard
git remote add origin https://github.com/jwcy-jy/dsh-redact-guard.git
git push -u origin main
git tag -a v0.1.1 -m "dsh-redact-guard 0.1.1"
git push origin v0.1.1
```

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
| `descriptionEn` / `stars` / `downloads` / `icon` / `screenshots` | 自动 | 由 `node scripts/enrich.mjs` 补齐 |

现有 10 条 entry 的 `category` 取值：`model` / `remote` / `skill` / `mail` /
`database` / `git` / `browser` / `terminal` / `productivity` / `session`。
本插件用 **`security`**（首个该分类，若对方不收新分类就退到 `session`）。

待贴入的条目已写好在 **`docs/skillpie-entry.json`**，直接复制那个对象追加到
`entries` 数组末尾即可。

两条提交路径：

**A. 网页 PR（本机网络最省事）**

1. 打开 `https://github.com/skillpie/dsh-plugins/edit/main/dsh-plugins-plugin/plugins.json`
2. 在 `entries` 数组末尾粘贴 `docs/skillpie-entry.json` 的对象（去掉 `$comment` 字段）
3. 提交 → GitHub 自动 fork + 开 PR，标题写 `feat: add dsh-redact-guard`

**B. 本地 clone（需要能连通 github.com）**

```powershell
git clone --depth 1 https://github.com/skillpie/dsh-plugins.git
cd dsh-plugins
# 编辑 dsh-plugins-plugin/plugins.json，追加 docs/skillpie-entry.json 的对象
node scripts/enrich.mjs            # 补齐 version/stars/downloads/descriptionEn
git checkout -b feat/add-dsh-redact-guard
git commit -am "feat: add dsh-redact-guard"
git push -u origin feat/add-dsh-redact-guard
```

> `docs/catalog-entry.json` 是**另一套**（`dsh-community-market` 的 catalog provider
> 格式，`schemaVersion 1.0.0`），只有当对方要自建目录页时才用；skillpie 这个仓库不收它。

---

## 附：本机已完成的验证证据

| 项目 | 结果 |
| --- | --- |
| `npm test` | smoke **22 passed / 0 failed**；hook **38 passed / 0 failed** |
| `npm pack --dry-run --json` | **14 files**，34961 B packed / 90017 B unpacked |
| tarball 真装 | `npm install ./dsh-redact-guard-0.1.1.tgz` → `added 1 package` |
| ESM 入口 | `import('dsh-redact-guard')` → `name=dsh-redact-guard`，`inject=["tools","agents"]` |
| 子路径导出 | `import('dsh-redact-guard/redactor')` → `AKIA…`/`ghp_…` 均被替换为 `[REDACTED:*]` |
| 类型消费 | `tsc --noEmit --strict --module nodenext` 消费 `.mts` → **exit 0** |
| 市场 schema | `docs/catalog-entry.json` 经 ajv（draft 2020 + ajv-formats）validate → valid |
| 命名查重 | 8 个候选名 + `dsh-sec-redactor` + `@jwcy-jy/dsh-sec-redactor` 全部 E404（FREE） |
