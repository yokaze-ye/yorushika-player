# 自动发布与签名（方案 B）

本仓库的正式 Release 由 GitHub Actions 在受保护的 `release` 环境中自动构建、签名并发布。**维护者之外的人不需要、也不应该拿到更新签名私钥**；拥有仓库写权限的协作者只需把版本提交合并到 `main`，再推送版本标签，由维护者在 GitHub 上批准一次部署。

相关文件：

- `.github/workflows/release.yml`：发布 workflow（标签 `v*` 或手动指定标签触发）
- `build/release-ci.mjs`：标签守卫、Release 说明提取、Linux/合并包校验文件、远端资产核对
- 现有的签名与校验脚本：`build/sign-release.mjs`、`build/make-update-json.mjs`、`build/release-prepare.mjs`、`build/verify-*.mjs`

## 工作原理

1. `build-windows`（windows-latest，无密钥）：跑类型检查、单测、发布工具单测，生产构建并执行 `build/package.mjs` 生成 `win-unpacked`、Windows zip 和 `resources/version.json`，再生成第三方清单 / SBOM，上传构建产物。
2. `build-linux`（ubuntu-latest，无密钥）：使用上一步的 `resources/version.json` 固定同一份构建元数据，生产构建并打包 Linux tar.gz，上传产物。
3. `publish`（ubuntu-latest，`environment: release`，唯一能读环境密钥、唯一有 `contents: write` 的作业）：
   - 等待 `release` 环境的必需审核人批准后才开始；
   - 如标签校验失败或该标签已经发布过，直接拒绝；
   - 解压 Windows zip 与 Linux tar.gz，生成 Windows+Linux 合并包及其 `.sha256`；
   - 用环境密钥恢复 `build/signing/private.pem`（仅在该临时 runner 上存在），执行 `sign-release.mjs`、`make-update-json.mjs`、`release-prepare.mjs` 并运行发布校验；
   - 以 **draft** 创建/更新 Release，上传全部 15 个资产（11 个版本化 + 4 个 latest 固定别名），通过 GitHub 返回的摘要核对远端文件名 / 大小 / SHA-256，全部一致后才把 draft 发布为 **Latest**；
   - 无论成功失败，最后都会删除临时的私钥与备份文件。

任何构建作业都不接触签名密钥；即使协作者能触发标签，也必须经过 `release` 环境审批，签名步骤才会拿到密钥。

## 一次性配置（仓库拥有者/管理员）

以下设置只能在 GitHub 网页或已登录的管理员 `gh` 会话中完成，且必须在推送第一个 `v*` 标签之前做完。

### 1. 创建受保护的环境 `release`

仓库 **Settings → Environments → New environment**，名称必须正好是 `release`。

- **Environment protection rules**：启用 **Required reviewers**，把维护者（`Yokaze-ye`）加进去（最多 6 个用户/团队）。协作者触发发布后，`publish` 作业会停在等待审批，由维护者人工批准。
  - 如果触发者本人也在审核人列表里，建议再添加一位可信审核人，或约定由协作者推标签、维护者审批，避免自己批准自己。
- **Deployment branches and tags**：选择 **Selected branches and tags**，只添加标签规则 `v*`（不要选 All branches）。这样只有版本标签触发的发布才能使用该环境。
- 备注：`workflow_dispatch` 手动触发时，workflow 必须从标签 ref 运行（例如 `gh workflow run release.yml --ref v1.3.3 -f tag=v1.3.3`），否则 `main` 分支会被环境的标签规则挡住。

### 2. 把加密备份与口令放入 `release` 环境的 Secrets

在 **Settings → Environments → release → Environment secrets** 添加以下两个 secret（**不要**加到 Repository secrets；环境级 secret 只有进入该环境的作业能读）：

| Secret 名称 | 值 |
| --- | --- |
| `YORU_SIGNING_KEY_BACKUP_B64` | 加密备份文件 `yorushika-signing-key-20261230-143317.keybackup.json` 的 **Base64（单行、无换行）** |
| `YORU_SIGNING_KEY_PASSPHRASE` | 该备份的**新口令** |

**GitHub 网页方式**：在对应环境 secret 的 Value 里直接粘贴。

**PowerShell + gh CLI 方式**（先用 `gh auth login` 以仓库管理员身份登录；`gh` token 会过期，重新授权即可）：

```powershell
$repo = 'Yokaze-ye/yorushika-player'
$backup = 'G:\soy\yorushika-signing-key-20261230-143317.keybackup.json'
[Convert]::ToBase64String([IO.File]::ReadAllBytes($backup)) |
  gh secret set YORU_SIGNING_KEY_BACKUP_B64 --env release --repo $repo
# 口令建议直接在网页填写，或在交互式终端执行后按提示输入，避免进入命令历史：
gh secret set YORU_SIGNING_KEY_PASSPHRASE --env release --repo $repo
```

注意：

- Base64 文本本身不是私钥明文；口令与备份分开放只在 GitHub 的加密 secret 存储里，**不要**把二者贴进 issue、PR、聊天或提交。
- 以后更换备份口令（`pnpm run key:rekey`）后，必须同时更新这两个 secret，否则发布会在恢复私钥一步失败。
- 不要把明文 `private.pem` 提交到仓库；`.gitignore` 已忽略私钥与 `*.pem`（公钥文件为受控例外）。

### 3. 保护 `main`、workflow 文件与标签

协作方必须**不能修改发布 workflow 或绕过审查把任意代码放进可发布的提交**，否则审批就形同虚设：

- **Settings → Branches / Rulesets**：保护 `main`，要求通过 Pull Request 合并、至少 1 位维护者批准，禁止 force push 与删除；只允许维护者绕过或直接推送。也就是说，协作者以后通过分支 + PR 提交修复，由维护者合并到 `main`。
- 至少要求对 `.github/workflows/` 的修改必须经过维护者审查。协作者拥有仓库 Write 权限时，GitHub 允许其推送分支，但受保护的 `main` 会阻止未经审查的直接修改。
- **Tags 规则**：给 `v*` 标签加规则，禁止更新/删除已有版本标签（协作者可以创建新标签，但不能把已发布标签改指向别的提交）。如果希望连标签也由维护者创建，可把创建权限也收紧，此时由维护者在合并后打标签。
- 确认 **Settings → Actions → General → Workflow permissions** 为默认只读；`release.yml` 只在 `publish` 作业内显式申请 `contents: write`。

## 每次发版的步骤

1. 开发者在分支/PR 中把版本号抬高（`package.json`、`CHANGELOG.md`、`build/README*.txt`、`resources/version.json` 等按项目惯例同步），合并到 `main`，确认 CI 通过。
2. 在 `main` 的发布提交上打标签并推送（协作者或维护者都可以，前提是第 3 步已配置好）：

   ```powershell
   git fetch origin
   git checkout main
   git pull --ff-only origin main
   git tag -a v1.3.3 -m "Release 1.3.3"
   git push origin v1.3.3
   ```

   也可以只推已有标签；或由维护者从标签 ref 手动触发：

   ```powershell
   gh workflow run release.yml --ref v1.3.3 --repo Yokaze-ye/yorushika-player -f tag=v1.3.3
   ```

3. GitHub Actions 自动运行 `build-windows` → `build-linux`；完成后 `publish` 作业停在 **Waiting for review**。
4. 维护者在仓库 **Actions → 对应的 release 运行 → Review deployments → release → Approve and deploy**。审批前可查看本次提交；如发现不是预期代码，点击 Reject。
5. 审批通过后自动签名、上传 15 个资产、核对远端摘要并发布为 Latest。在日志里可看到：

   - `✓ 发布标签 vX.Y.Z 与 package.json X.Y.Z 一致...`
   - `✓ 远端 Release 的 15 个资产文件名、大小与 SHA-256 摘要均与本地一致`
   - `发布完成: vX.Y.Z  draft=false  latest=true  https://github.com/...`

### 失败与重试

- 在 `publish` 批准之前失败（构建/测试失败）：修复合入后重新推新标签版本即可；不要移动已推送的标签。
- 在 `publish` 中签名或上传阶段失败：Release 仍是 **draft**（公开用户看不到，也不会产生 Latest），修复问题后可以在 Actions 页面 **Re-run jobs**，或对同一标签重新手动触发；脚本会复用/更新该 draft 并用 `--clobber` 重传资产。若标签已经正式发布，脚本会拒绝覆盖，必须提升版本号重新发布。
- 签名密钥恢复失败通常说明环境 secret 没配齐，或更换口令后没有同步更新 secret。

## 安全边界与轮换

- 该流程保护的是**更新签名私钥**：协作者与普通仓库成员看不到密钥；只有被批准的 `publish` 作业在临时 GitHub runner 上短暂使用。私钥只从环境 secret 恢复，写入 runner 工作目录后在同一次作业结束时删除；不要在工作流里回显 secret。
- 仓库内出现明文私钥、或有人拿到私钥文件 + 口令，信任链即失效；此时必须生成新密钥对、把新公钥写入 `resources/update-public.pem` 并通过旧密钥签名的版本发布迁移，不能只改备份口令。
- 维护者本地手动发版流程仍然可用（见内部发布手册）；自动发布是默认推荐路径。
