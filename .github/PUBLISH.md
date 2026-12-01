# 发布与分发（维护者手记）

三条安装路径最终都落到同一个包上；包名 `dsh-kurocat-hook` 不变，`cordis.patch.yml` 里的行名也不用改。

| 通道 | 安装命令 | 前提 |
|---|---|---|
| GitHub | `dsh plugin --profile web add github:hanzhongchang/dsh-kurocat-hook#v1.0.2` | 公开仓库 + tag |
| npm | `dsh plugin --profile web add dsh-kurocat-hook` | npm 账号 + `npm publish` |
| 本地目录 | `dsh plugin --profile web add F:\open-projects\dsh-kurocat-hook` | 无 |

## 1. 远端仓库与 tag

仓库已经建好并推过第一版，日常只需要补推提交和 tag：

```powershell
git push origin main
git tag v1.0.2
git push origin v1.0.2
```

如果以后要在全新目录上重来：先在 <https://github.com/new> 建空仓库（不要勾选自动加 README）。
推送**不会**自动创建仓库——GitHub 对不存在的仓库只会返回 `Repository not found`。

推送需要认证。本机用户级 `credential.helper=cache` 是空的，会盖掉系统级的 `manager`，
所以先去掉它，让 Git Credential Manager 弹浏览器登录：

```powershell
git config --global --unset credential.helper
```

装了 GitHub CLI 的话也可以一条命令建仓并推送：
`gh repo create hanzhongchang/dsh-kurocat-hook --public --source=. --remote=origin --push`。

## 2. 发到 npm（拿到账号之后）

**npm 账号只能在 <https://www.npmjs.com/signup> 注册。** npmmirror 是 npmjs 的只读镜像，
由官方 registry 自动同步，不支持注册、登录、发布：对着它 `npm publish` 只会得到 403，
注册时则提示 `Public registration is not allowed`。

本机 `npm config get registry` 是 `https://registry.npmmirror.com`，所以发布必须绕开它。
`package.json` 已经写了：

```json
"publishConfig": { "registry": "https://registry.npmjs.org/" }
```

显式带参数更稳：

```powershell
npm login --registry=https://registry.npmjs.org
npm version 1.0.3          # 或手动改 version，再 git tag v1.0.3 并推送
npm publish --registry=https://registry.npmjs.org
npm view dsh-kurocat-hook version --registry=https://registry.npmjs.org
```

发布后官方 registry 会同步到 npmmirror（通常几分钟），国内用户从镜像装会快很多——
这是发布到 npm 的附带收益，不是替代方案。

**包名一旦发布就不能改**，只能换新名并 `npm deprecate` 旧名，所以发布前确认名字。

## 3. 验证

```powershell
dsh plugin --profile <profile> add dsh-kurocat-hook
# 或者
dsh plugin --profile <profile> add github:hanzhongchang/dsh-kurocat-hook#v1.0.2
```

返回 `application: applied` 只说明配置变更生效；还要开一个会话，确认回合开始和结束各出现一次气泡。

## 4. 可选：CI 发布

在 GitHub Actions 里配 `NPM_TOKEN`（npm 账号 → Access Tokens → Automation），
然后 `npm publish --provenance --registry=https://registry.npmjs.org/`。
Secret 是按仓库存的，新仓库需要重新加一次。
