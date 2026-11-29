# 发布与收录清单（需人工执行）

发布件已就绪：`dsh-redact-guard@0.1.1`，工作树 clean，HEAD = `c75eccf`。
以下三步都需要**你自己的凭据**，只能由你执行。

---

## 1. npm 发布

本机当前状态：`npm whoami --registry=https://registry.npmjs.org` → `ENEEDAUTH`。

```powershell
cd D:\deepseek-harness\dsh-redact-guard

# 首次发布前登录（浏览器跳转授权）
npm login --registry=https://registry.npmjs.org

# 确认身份，必须是 dsh-redact-guard 的 owner
npm whoami --registry=https://registry.npmjs.org

# 干跑一次，核对 13 个文件都在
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

> 如果 npm 上 `dsh-redact-guard` 这个名字已被别人占用，改 `package.json` 的 `name`
> （例如 `@jwcy-jy/dsh-redact-guard`）后重新 `npm pack` + `npm publish`，
> 并同步 `docs/catalog-entry.json` 里的 `package.name`。

---

## 2. GitHub 仓库

`package.json` 里的 repository / homepage / bugs 都指向
`https://github.com/jwcy-jy/dsh-redact-guard`，仓库**尚未创建**。本机没有 `gh` CLI。

网页建空仓库（不要勾 README / .gitignore / LICENSE），然后：

```powershell
cd D:\deepseek-harness\dsh-redact-guard
git remote add origin https://github.com/jwcy-jy/dsh-redact-guard.git
git push -u origin main
git push origin --tags   # 如果之后打了 tag
```

建议顺手打 tag：

```powershell
git tag -a v0.1.1 -m "dsh-redact-guard 0.1.1"
git push origin v0.1.1
```

---

## 3. 市场收录

`docs/catalog-entry.json` 是按
`dsh-community-market/docs/schemas/catalog-provider-page.schema.json`（`schemaVersion 1.0.0`）
写的单条 item，已用 ajv（draft 2020 + ajv-formats）验证通过。

`installSource.commit` 目前钉在 `4435491a8350bc1226424e8c2a7fdddcc1ec0647`
（**push 到 GitHub 之后**这个 commit 才真实可达）。若之后又改了代码，需要同步更新这个 SHA：

```powershell
cd D:\deepseek-harness\dsh-redact-guard
git rev-parse HEAD
# 把结果填进 docs/catalog-entry.json 的 installSource.commit
```

提交收录 PR 时把 `catalog-entry.json` 的内容作为一条 item 放进对方仓库的目录清单即可。
本机全盘搜不到 `skillpie` / `dsh-plugins` 的 checkout，需先 clone 或走网页 PR。

---

## 附：本机已完成的验证证据

| 项目 | 结果 |
| --- | --- |
| `npm test` | smoke **22 passed / 0 failed**；hook **38 passed / 0 failed** |
| `npm pack --dry-run --json` | **13 files**，33497 B packed / 86671 B unpacked |
| tarball 真装 | `npm install ./dsh-redact-guard-0.1.1.tgz` → `added 1 package in 736ms` |
| ESM 入口 | `import('dsh-redact-guard')` → `name=dsh-redact-guard`，`inject=["tools","agents"]` |
| 子路径导出 | `import('dsh-redact-guard/redactor')` → `AKIA…`/`ghp_…` 均被替换为 `[REDACTED:*]` |
| 类型消费 | `tsc --noEmit --strict --module nodenext` 消费 `.mts` → **exit 0** |
| 市场 schema | ajv validate → `page.json valid` |
