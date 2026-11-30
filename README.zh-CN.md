# Metis

[English](./README.md) | **简体中文**

本仓库基于开源 [Metis 项目（`mindlynx-ai/metis`）](https://github.com/mindlynx-ai/metis)
派生并修改，并非上游官方仓库。下文的快速开始使用本仓库的 `workbench` 分支。

Metis 是一个可在本机运行的开源工作流引擎。你可以在可视化画布上连接步骤、运行流程并查看每一步的结果。
执行由 [Temporal](https://temporal.io) 驱动，流程在进程崩溃、重启或长时间等待后仍可继续。
项目采用 Apache-2.0 许可证，无需云账号或 AWS。

- 单租户的可视化节点编辑器，支持浅色和深色主题，也可通过键盘操作。
- 支持触发器、逻辑、数据转换和集成节点，例如 HTTP、沙箱 JavaScript、Postgres 和邮件。
- 默认使用 SQLite，也可通过同一数据网关切换到 Postgres。
- CLI 可在 macOS、Linux 和 Windows 上管理本地 Temporal 开发服务器，也能连接已有的 Temporal。

## 本仓库的主要改动

- 控制台和工作流编辑器支持英文与简体中文。
- 编辑器提供独立的步骤编辑界面、单步骤调试，以及无需离开画布即可查看结果的运行数据面板。
- 运行管理支持查看原生 Temporal 运行、请求取消或终止，以及处理已显式接入 Metis 的工作流审批。
  具体范围见 [Temporal 功能覆盖表](./docs/temporal-coverage.md)。

## 环境要求

- **Docker Compose 启动**：需要 Docker 和 Compose 插件，主机上的 `3000`（Metis）与 `8233`
  （Temporal Web UI）端口须可用。
- **从源码启动**：需要 Git、**Node.js 22.13 或更高版本**和 npm。`.nvmrc` 指定了开发使用的 Node 版本。
  默认使用 `3000`、`7233`（Temporal gRPC）和 `8233` 端口。
- JavaScript 代码节点依赖原生模块 `isolated-vm`。Node.js 22 和 24 在 Apple Silicon macOS、
  Linux x64/arm64（glibc 或 musl）和 Windows x64 上有预编译包。其他组合需要 Python 和 C++ 编译工具链。
- 不需要 SQL Server 时，可以用 `npm ci --omit=optional` 跳过可选驱动；其他功能不受影响。

源码启动时，如有端口冲突，可在 `metis.config.json` 的 `ports` 中只设置需要修改的端口：

```json
{ "ports": { "temporalGrpc": 7333, "temporalUi": 8333 } }
```

如果 `7233` 上已有你想使用的 Temporal，请[显式配置连接地址](#连接已有的-temporal)，而不是让 CLI 自动接管。

## 快速开始：Docker Compose

获取本仓库（克隆命令见下一节），在仓库根目录执行：

```sh
docker compose -f compose/docker-compose.yml up --build
```

打开 [Metis 控制台](http://localhost:3000)，使用本地演示账号 `admin` / `metis` 登录。
[Temporal Web UI](http://localhost:8233) 可查看原始运行记录。Compose 使用当前源码构建 Metis 镜像，
并通过 Docker 卷持久化 SQLite 数据。

**仅供本地演示。** 两个端口默认只绑定 `127.0.0.1`；`METIS_INSECURE_DEMO=true` 允许使用公开的
演示密码。若要让其他人访问，先设置私有的 `METIS_ADMIN_SECRET`，并移除 `METIS_INSECURE_DEMO`。

## 快速开始：从源码运行

```sh
git clone --branch workbench https://github.com/Patrick7241/metis.git
cd metis
npm ci
npm run build
node packages/metis-cli/dist/bin.js init
```

`init` 会初始化项目、示例工作流和 `.env`。在 `.env` 中将 `METIS_ADMIN_SECRET` 改为你自己的私有密码：

```dotenv
METIS_ADMIN_SECRET=pick-your-own
```

然后启动 Temporal、Worker、API 和编辑器：

```sh
node packages/metis-cli/dist/bin.js up
```

首次运行会按需下载并启动本地 Temporal 开发服务器。打开 [http://localhost:3000](http://localhost:3000)，
用 `admin` 和刚设置的密码登录。也可以另开终端，在仓库根目录运行初始化生成的示例工作流：

```sh
node packages/metis-cli/dist/bin.js run hello
```

下文的 `metis ...` 是 CLI 的简写。安装依赖并构建后，可在仓库根目录使用 `npx metis ...`，
也可以继续使用上面的完整 `node` 命令。上游的 `@mindlynx/metis-cli` 包名不代表本仓库版本；
请通过源码或 Docker Compose 运行本仓库。

## 连接已有的 Temporal

如果你已经在运行 Temporal，可以在 `.env` 中指定地址，让 Metis 连接它，而不是下载和启动开发服务器：

```dotenv
METIS_TEMPORAL_ADDRESS=127.0.0.1:7233
```

也可以在 `metis.config.json` 写入 `{ "temporalAddress": "host:7233" }`，供项目共享。
环境变量优先于配置文件。连接外部实例时，Metis 不负责其启停，请使用该实例自己的 Web UI。
目前这条连接路径只支持地址，不支持 TLS、客户端证书、API Key 或非 `default` 命名空间。

## 配置与环境变量

Metis 会读取 `.env`，同名进程环境变量优先。`.env` 不会提交到 Git；可参考 [`.env.example`](./.env.example)。

| 配置项 | 用途 |
| --- | --- |
| `METIS_ADMIN_SECRET` | 管理员密码。除显式启用本地演示模式外，必须设置私有密码。 |
| `METIS_TEMPORAL_ADDRESS` | 连接已有的 Temporal。未设置时由 CLI 管理开发服务器。 |
| `METIS_HOST` | 监听地址，默认仅本机可访问；设为 `0.0.0.0` 会监听所有接口。 |
| `METIS_LOCAL_AUTO_LOGIN` | 设为 `true`，允许直连本机回环地址的浏览器免密登录为 `admin`。默认关闭。 |
| `METIS_DATASTORE`、`PG_URL` | 设置 `METIS_DATASTORE=postgres` 和 `PG_URL`，以 Postgres 取代 SQLite。 |
| `METIS_PYTHON` | 启用 Python 代码步骤。Python 不在沙箱中运行，启用前请阅读[代码节点文档](./docs/nodes/code.md)。 |
| `METIS_LOG_LEVEL` | 日志等级从 `fatal` 到 `trace`，默认 `warn`。 |

免密登录要求 `METIS_HOST=127.0.0.1` 和私有管理员密码，且不能同时启用演示模式。
请用 `127.0.0.1` 的数字地址访问；任何可直连的本机客户端都可成为管理员，因此不要在代理、隧道或端口转发后开启。
移除 `METIS_LOCAL_AUTO_LOGIN` 后重启即可关闭。

## 创建第一个工作流

1. 按任一快速开始启动 Metis，打开 [http://localhost:3000](http://localhost:3000) 并用 `admin` 登录。
2. 进入 **工作流 → 新建工作流**，通过 **添加步骤** 加入 `Webhook Start` 触发器和 `Code`（代码）节点。
3. 双击代码节点，输入 `return { message: 'hello from metis' };`，然后点击 **返回画布**。
4. 从触发器右侧的输出圆点拖到代码节点左侧的输入圆点，将两个节点连起来。
5. 点击 **运行**，即可保存并试跑草稿，不需要先发布。代码的返回值会显示在画布的 **试跑数据** 面板中。

发布与试跑是两件事。需要通过触发器或 HTTP 端点启动工作流时，再选择 **发布**。

## 管理原生 Temporal 运行

**概览**、**工作流**和**运行管理**可显示当前 Temporal 命名空间中的运行，包括由 SDK 在 Metis 之外启动的执行。
管理员可打开具体运行，在只读画布查看已记录的步骤状态、事件 ID 和时间，也可在运行管理中按精确的
Workflow ID 和 Run ID 请求取消或终止。操作会写入审计日志：取消允许工作流自行处理请求，终止则直接停止，不做清理。

原生审批需要工作流显式接入。管理员可在 **审批** 或运行详情中处理已接入的 `ModelLifecycle` 审批；
[中文问候示例](./examples/native-greeting/README.md) 演示了如何在 Metis 提交一次自定义的审批回复，
并查看工作流返回的最终对话。

Metis 不会导入原生工作流的代码，也不提供任意历史载荷查看、原生运行重置、外部调度管理或集群管理。
完整操作范围参见 [Temporal 功能覆盖表](./docs/temporal-coverage.md)；超出范围时请使用 Temporal 自带的工具。

## 连接器与触发器

连接器以数据定义服务的基础 URL、认证方式和可调用操作，不需要为每个集成单独编写节点。
可通过 CLI 注册并查看内置连接器目录：

```sh
metis connectors seed
metis connectors list
```

Slack、GitHub、HubSpot、Notion、Stripe 等常见服务已经接入部分操作。连接器使用你提供的凭据，
凭据不写进工作流定义。详见[连接器指南](./docs/connectors.md)。

工作流支持三种自动触发方式，都由 Temporal 执行，无需外部队列：

```sh
metis triggers add webhook <workflow> --connector github --event push --secret <s>
metis triggers add poll <workflow> --connector hubspot --operation listContacts --cursor createdAt
metis triggers add schedule <workflow> --cron "0 9 * * 1"
```

- **Webhook**：从 `/hooks/:triggerId` 接收事件，按配置校验签名后启动工作流。
- **轮询**：定期调用连接器操作，按游标为每条新记录启动一次运行。
- **定时**：由原生 Temporal Schedule 根据 cron 表达式触发。

外部服务无法访问你电脑上的 `localhost`。需要让外部服务投递时，应提供它可访问的 HTTPS 地址，并配置签名验证。
Webhook 不要求登录，接收范围与控制台监听范围相关；不要在可公开访问的端点上用 `none` 签名模式。
更多接入说明见[Webhook 节点文档](./docs/nodes/webhookconfig.md)。

### 出站 Webhook

可以把运行的生命周期事件以签名 POST 发送到自己的系统：

```sh
metis webhooks add https://ops.example.com/metis --events completed,failed --secret <s>
```

签名使用 `x-metis-delivery`、`x-metis-timestamp` 和请求体计算 HMAC-SHA256，结果放在 `x-metis-signature`。
发送失败时会退避重试。完整签名格式见英文版的[出站 Webhook](./README.md#outbound-webhooks)。

## 运行历史

Metis 默认保留已存储的运行记录。可以在 `metis.config.json` 中设置 `retentionDays` 自动清理，
也可以先预览、再手动确认清理：

```sh
metis prune --days 30
metis prune --days 30 --yes
```

仍在执行的运行不会被清理；已完成运行按结束时间计算保留期限。详见[保留策略](./docs/architecture.md#retention)。

## 界面语言和登录会话

仓库默认展示**英文 README**；控制台本身默认使用**简体中文**。在登录页、侧栏或编辑器工具栏的语言菜单中，
可在 **English** 和 **简体中文** 间切换。选择保存在当前浏览器中，不会修改工作流名称、运行 ID、日志或业务数据。

登录会话由服务端在内存中管理，在退出登录时立即撤销。以下为 `metis.config.json` 中 `auth` 的默认值：

| 配置项 | 默认值 | 用途 |
| --- | --- | --- |
| `sessionAbsoluteHours` | `24` | 从登录开始计算的最长会话时间。 |
| `sessionIdleHours` | `8` | 空闲超时时间，应小于最长会话时间。 |
| `maxSessions` | `10000` | 并行会话上限，超限时淘汰最旧会话。 |
| `loginAttempts` | `10` | 每个来源地址和用户名在窗口内允许的失败次数。 |
| `loginWindowMinutes` | `15` | 登录失败次数统计窗口，单位为分钟。 |

在反向代理后部署时，请注意应用所识别的客户端地址会影响登录限速。详见[安全说明](./SECURITY.md)。

## 版本与 MCP

Metis 是开源核心。上游的 Helix 提供额外的智能体、记忆、审批节点、分析和多租户能力；
未启用的能力会在节点列表中显示为锁定状态。上文的原生 Temporal 审批接入与编辑器中的 Helix 审批节点是两回事。

通过 `metis mcp` 可启动 MCP 服务，让支持 MCP 的工具浏览节点目录、构建工作流并运行。
详见 [MCP 使用说明](./docs/mcp.md)。

## 本地开发与测试

```sh
npm ci
npm run dev
npx playwright install chromium
npm run typecheck
npm run lint
npm run check:headers
npm test
npm run gates
npm run e2e
```

`npm run dev` 会启动端口 `4180` 的编辑器和端口 `4181` 的 API，不需要 Temporal 或 Docker。
该模式**只模拟执行**，验证真实运行请用 `metis up`。执行 `npm run e2e` 前先停止开发服务，
以免测试复用开发实例并写入其数据。首次运行 Playwright 测试前需要安装 Chromium。

数据网关测试默认覆盖 SQLite，设置 `PG_URL` 后才会覆盖 Postgres。`npm run e2e:full` 会启动真正的 Temporal
来运行完整浏览器测试。执行 `npm run test:cli-e2e` 时，需设置 `METIS_E2E=1` 才会运行依赖真实 Temporal 的用例。
详见[测试指南](./docs/running-tests.md)。

## 更多文档

- [架构设计](./docs/architecture.md)与[节点参考](./docs/nodes/README.md)
- [连接器指南](./docs/connectors.md)与 [Temporal 功能覆盖表](./docs/temporal-coverage.md)
- [贡献指南](./CONTRIBUTING.md)与[测试指南](./docs/running-tests.md)

## 许可证与署名

本仓库沿用上游 Metis 的 Apache-2.0 许可证，并保留 Seillen Ltd 的原始署名。
详见 [`LICENSE`](./LICENSE) 和 [`NOTICE`](./NOTICE)。
