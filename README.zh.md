# dsh 版本管理（dsh-update-manager）

[English](README.md) | 中文

一个 DSH 插件：在左侧导航加入 **版本管理** 页面。一个面板就能升级全局 npm 安装、安装或
删除 npx 副本、安装官方桌面客户端、把 DSH 重启到指定版本、在桌面生成启动器，并在侧边栏
标记可用更新。

## 安装方式

三种方式收尾相同：**重启 DSH**（Host 半边只在启动时载入），以及——如果 CLI 只加了依赖
——到插件页启用这个 bundle。

### npm

```powershell
dsh plugin --profile web add dsh-update-manager
```

### Git

```powershell
dsh plugin --profile web add "git+https://github.com/ccsdyc/dsh-update-manager.git#<commit 或 tag>"
```

### 本地 zip

zip 只是传输方式，真正把文件夹注册进 profile 的是包里的安装器。

1. 解压到任意位置，例如 `D:\dsh\dsh-update-manager`。
2. 完全退出 DSH。
3. Windows：双击 `install.cmd`；macOS/Linux：`sh install.sh`。
4. 启动 DSH，刷新页面。

安装器会定位 `%DSH_HOME%`（或 `~/.dsh`）与 `web` profile，在 PATH 或 npx 缓存里找 `dsh`，
然后执行 `dsh plugin --profile web add link:<folder>`；找不到 CLI 时直接建本地链接
（`--no-cli` 强制走该模式）。改动前会把 profile 的 `package.json` 备份成
`package.json.dshvm-backup`。选项：`--profile <name>`、`--dsh <path>`、`--dry-run`、
`--no-cli`。

## 面板

分段切换器组织三个区域，只渲染当前打开的那个。当前进程所在的区域排在最前，其余按 npm、
npx、desktop 排列：

| 区域 | 内容 |
|---|---|
| npm | 全局安装的 `@deepseek-ai/dsh`：只能升级，永不提供删除 |
| npx | 最新的 rc 与 alpha，然后是其余已安装副本：可安装、升级、删除 |
| desktop | 官方桌面客户端：已安装与已发布版本、安装包信息、一键安装 |

状态行把这个区域**正在运行**的版本，与"只是装着"的版本分开。运行版本在 Host 加载时从
`process.argv[1]` 所属的包里读取——绝不读磁盘上最新的那份副本。npx 升级是并排安装、不动
当前进程，所以这一行可以显示 `运行中 0.2.2-alpha.2 · 最新安装 0.2.2-alpha.3`，并提供重启
到较新副本的入口。

每个 CLI 区域显示两行：最新的已发布 **rc** 与最新的已发布 **alpha**。每一行只与同通道的
最新已安装版本比较——已装的 alpha 不会掩盖比已装 rc 更新的 rc，rc 行也不会把 alpha 当成
自己的当前版本。npm 区域还会列出每个通道的安装目录，把当前进程启动时所在的那份标成
`running`；一台机器上有多个 npm 前缀时，会提示存在几个全局安装——升级只替换它指向的那一个
目录。

## 升级

- npm：`npm install --global @deepseek-ai/dsh@<version>`
- npx：`npx --yes @deepseek-ai/dsh@<version> --version` —— 填充 npx 缓存后退出，不启动
  服务；旧副本保留，随后出现在"其他已安装版本"里。

两条命令都在 `PATH` 前面加上当前 node 的 bin 目录和常见 npm 安装位置，这样从 Finder 启动的
macOS 桌面 app 也能找到 Homebrew 或 nvm 的 npm。

安装期间显示带目标版本和转圈的阻塞式覆盖层，并说明装完后是否跟着重启。同一时间只跑一个
升级；版本在进入 shell 之前先与 registry 校验；每次安装限时 15 分钟。失败时只显示**一行**
最有用的输出——Node 致命错误把原因写在第一行、把 native stack 放在最后，取尾部只会得到地址
——并给出日志路径。

在 `npm install --global` 退出之前，升级独占安装目录：npm 会远早于依赖树就写好包本身和启动
脚本，所以 Host 在升级进行中拒绝重启（`error: 'upgrading'`），也会拒绝启动一个
`node_modules` 还缺已声明依赖的版本（`error: 'install-incomplete'`）。列表路由把进行中的
安装报成 `runtime.upgrading`，安装期间刷新过的页面会保持禁用并轮询到结束。

升级当前进程正在运行的这份安装，必须重启才生效，所以面板会先确认再自动重启。

## 重启

重启只对 CLI 启动（npx 与 npm）提供，且只在启动器提供了 `ctx.appExit` 时提供；桌面 app 永不
通过这种方式重启。Host 会：

1. 用本进程的 PID、工作目录和启动参数拉起一个脱离的助手进程；
2. 先应答请求，然后调用 `ctx.appExit(0)`；
3. 助手等这个 PID 消失（20 秒宽限，之后强制终止），再等一秒，用同样的参数启动目标安装的
   `lib/bin.js`——web profile 会追加 `--no-open`，避免又开一个标签页；
4. 页面轮询列表路由，只有当目标版本由一个**新的 PID** 报出时才重新加载。两分钟后覆盖层
   改为显示日志路径。

助手会对"在探测窗口内就退出"的启动按递增间隔重试（1、2、4、8、15，之后 30 秒），总共最长
两分钟，这样端口没释放、或依赖树还在解包，都不会让机器上没有服务。会话是持久化的，但那一刻
正在跑的 agent 轮次和后台任务会被中断。

助手是生成在日志旁边的 `restart-helper.js`，不再是内联的 `node -e` 脚本——内联脚本在终端
安全软件看来很像加载器。Host 自己也往同一个日志里写每次尝试前后的行（拒绝原因、计划执行的
命令、助手 PID），所以即使助手在写第一行之前就被拦截或杀掉，也仍然留痕。

## 日志

| 文件 | 内容 |
|---|---|
| `restart.log`（设置了 `DSH_HOME` 时是 `dsh-update-manager-restart.log`） | Host 的重启决策、助手消息、新服务的输出 |
| `upgrade-<version>-<time>.log` | 升级失败的完整输出；只保留最新 20 个 |

位置：Windows 为 `%LOCALAPPDATA%\dsh-update-manager\`，macOS 为
`~/Library/Logs/dsh-update-manager/`，Linux 为 `~/.local/state/dsh-update-manager/`；设置了
`DSH_HOME` 时统一放在 `$DSH_HOME/logs`。

## 删除与保护规则

- 已安装的 npx 行会删掉它的 `_npx/<hash>` 目录**以及**缓存条目；仅缓存行只删缓存条目。
- 删缓存先删对应的 index 行，只有当没有任何剩余 index 条目再引用那个 integrity 时，才删除
  内容 blob（blob 按内容寻址，可能与其他包共享）。某个 index 文件读不出或改不了时，整个
  blob 回收直接跳过。
- 永不提供删除：当前进程启动时所在的版本，以及整个 npm 区域。最新的 npx 副本只在 npm 没有
  任何安装时受保护；npm 里有副本后它只是一份备用，通道行也会提供同样的删除动作。
- 每个动作都先确认，并报告释放的字节数。

## 更新标记

有可用更新时，侧边栏条目标签后出现红色 **new**，区域切换器里对应页签出现红点。三个区域都是
拿已发布版本与已安装副本比较：npm 和 npx 用 registry 上最新的 rc/alpha，desktop 从安装包的
`Content-Disposition` 文件名里解析。检查在插件加载时跑一次，之后每小时整点再跑一次。点击
页签即确认该已发布版本（记录在 `localStorage` 的 `dsh-update-manager:dismissed`），出现更新
的发布版本时红点会再次亮起。安装和删除操作会立即重跑检查。

## 桌面客户端

安装包 URL 固定，路径里不带版本号：

- Windows：`https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe`
- macOS Apple Silicon：`https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg`
- macOS Intel：`https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg`

已发布版本从 `Content-Disposition` 文件名解析——当前的 Intel DMG 不返回这个头，所以该平台
显示"最新版本不可用"，也不点亮红点；大小与日期来自 `HEAD` 请求。已安装版本读 Windows 卸载
注册表，macOS 则读 `/Applications` 与 `~/Applications` 下 `DeepSeek*.app` 的
`CFBundleShortVersionString`（二进制 plist 用 `plutil`）。Rosetta 下的 x64 node 仍会选择
ARM64 镜像。

安装是两步且绝不静默：先用 Host 原生目录选择器挑文件夹（取消即结束），再由 Host 把安装包
下载到那里并启动它。只接受 `download.deepseek.com` 与上面这几个固定 URL；下载失败会删掉
未完成的文件。

## 桌面快捷方式

工具栏按钮写一个启动器，跟随**本次会话是怎么启动的**，而不是机器上恰好装了什么：npx 跑起来
的会话拿到 npx 启动器，即使装了桌面版 exe。判定读进程参数；兜底顺序是桌面客户端、全局 npm
安装，最后是已安装的 npx 副本。

Windows 上的目标是桌面版 exe、`%APPDATA%\npm\dsh.cmd`，或 npx 的 `.bin\dsh.cmd`；首选带
`-NoExit` 的 PowerShell 并用 `-EncodedCommand` 传命令，让路径和启动错误绕开引号规则。macOS
上 CLI 安装得到 `.command` 脚本，桌面客户端得到 `.app` 符号链接。Windows 图标在写 `.lnk`
之前先复制到 `%LOCALAPPDATA%\dsh-update-manager\shortcut.ico`——工作区里的副本带低完整性
标签，Explorer 拒绝读取——再用 `SHChangeNotify` 让它重读图标。重复点击是幂等的；什么都没装
或桌面目录不存在时按钮拒绝执行。

## 语言

面板按用户时区选语言：中国大陆时区用中文，其他所有时区（含香港、澳门）用英文；头部的切换
按钮优先于时区判断，选择保存在 `localStorage`。它不跟随应用的语言设置。

## 打赏

面板底部的按钮打开打赏对话框：中文面板显示随包的微信收款码（`assets/dashang.jpg`，由
`/dsh-versions/tip-qrcode` 提供），英文面板在新标签页打开 `https://paypal.me/ccsdyc`。

## 扫描范围

所有存在的 npm 缓存根都会被检查（`npm_config_cache`、`%LOCALAPPDATA%\npm-cache`、
`%APPDATA%\npm-cache`、`~/.npm`）：

- `_npx/<hash>/package.json` —— 已安装版本、目录占用、该安装的最后修改时间。
- `_cacache/index-v5` —— 每一条 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*` 的 tarball 记录，
  按版本聚合，包括用户手工删掉 `_npx` 目录、只剩缓存的版本（显示为仅缓存）。
- 全局安装构成 npm 区域：`%APPDATA%\npm\node_modules`、`%LOCALAPPDATA%\npm\node_modules`、
  当前 node 的 prefix、`/usr/local`、`~/.npm-global`，以及 nvm/nodebrew/Volta/asdf/fnm 的
  版本根；macOS 另查 `/opt/homebrew/lib/node_modules`。

已发布版本取自配置的 registry（`npm_config_registry`，其次 `~/.npmrc`，最后是公共默认源），
用精简版 packument 拉取并缓存五分钟。"最新 rc"和"最新 alpha"是按通道取最高 semver，所以它们
跟随 registry 的实际发布，而不是 `dist-tags`。

## DSH 版本支持

载体的准入口在加载时按运行中的 DSH 暴露的形态选定一次：

| DSH 版本 | 路由准入 | 插件行为 |
|---|---|---|
| 0.2.0-rc.2 – 0.2.2-rc.5 | handler 调用 `connection.requestRejection`，返回状态码或 `undefined` | 在任何处理逻辑之前调用它 |
| 0.2.3-alpha.1 及更新 | WebServer 在派发前完成准入（`webserver/authorize` → `connection.admit`）；`requestRejection` 已移除 | 跳过 fence |

对照过 npm 上的发布包：这次断裂属于 **0.2.3-alpha.1**，不是 alpha.2。两种方法都不存在的载体
则在没有 fence 的情况下运行，而不是回 400。

## 传输与打包

Host 把下列路由注册到组合的 `webServer` 上，每个都在载体的信任准入之后：
`/dsh-versions/list`、`/dsh-versions/sizes`、`/dsh-versions/registry`、
`/dsh-versions/upgrade`、`/dsh-versions/restart`、`/dsh-versions/delete`、
`/dsh-versions/desktop`、`/dsh-versions/desktop/install`、`/dsh-versions/shortcut`、
`/dsh-versions/tip-qrcode`。Client 半边用同源 `fetch` 调用它们。列表还带 `runtime`（类型、
启动时加载的版本、PID、是否支持重启、进行中的升级），并在测量体积之前返回，所以冷缓存下
面板也能在一秒左右画出来。

这个包是自包含的：只用 Node 内置模块、不声明 npm 依赖，运行时素材都在 `files` 里并由模块
URL 解析，复制到任何位置都能用。`dev/` 与 `tools/` 在 zip 里有、在 npm 包里没有。

可以从包里生成自托管的市场索引：

```powershell
node tools/make-market-index.mjs --version 1.3.0 --out market/index.json
```

要固定 commit 的 Git 条目，加 `--source git --repo
https://github.com/ccsdyc/dsh-update-manager --commit <sha>`；插件不在仓库根目录时再加
`--path <subdir>`。运行时只要求：兼容的 DSH、`npm`/`npx`、Windows 上的 PowerShell、macOS 上的
`plutil`/`open`，以及访问 registry 和桌面安装包的网络。

## 开发

- `dev/probe-delete.mjs`、`dev/probe-status.mjs` —— 删除规则（含"npm 覆盖 npx"规则）与面板
  渲染。
- `dev/probe-restart.mjs`、`dev/probe-restart-guard.mjs`、`dev/probe-failure-log.mjs` ——
  启动计划、升级/重启防线、助手重试预算、生成的助手文件，以及升级失败日志。
- `dev/probe-macos.mjs`、`dev/probe-shortcut.mjs`、`dev/probe-tabs.mjs`、
  `dev/probe-dots.mjs`、`dev/probe-tip.mjs`、`dev/probe-connection-fence.mjs`、
  `dev/probe-render.mjs` —— 平台决策、启动器、页签与红点规则、打赏路由、信任准入、渲染
  冒烟测试。
- `dev/check-locales.mjs` —— `zh`/`en` 键名对齐。

Host 代码每个进程只导入一次：改了 `index.js` 需要重启 DSH，刷新页面只会重新加载浏览器半边。
