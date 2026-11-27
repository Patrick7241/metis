/*
 * Copyright 2026 Seillen Ltd
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import type { CatalogueEntry, JsonSchemaProperty } from '../api.js';
import type { Locale } from '../i18n.js';

type NodeCopy = { name: string; summary: string; guide?: string };

// Presentation only. The server catalogue, saved graph and expressions always
// use the original types, names, keys and values, regardless of the UI locale.
export const builtinNodeCopy: Record<string, NodeCopy> = {
  apiconfig: {
    name: 'API 入口', summary: '创建同步 HTTP 接口，请求到达时启动工作流。',
    guide: '设置请求路径和 HTTP 方法；请求体会成为本步骤的输出，可用 `{{node-<id>.data.<field>}}` 引用。同步工作流必须从此节点开始，且只包含一个「API 响应」。耗时任务应放到普通工作流中，同步接口不支持循环。',
  },
  apiend: {
    name: 'API 响应', summary: '设置 HTTP 调用方收到的状态码和响应体。',
    guide: '可直接返回某个步骤的输出（`sourcedata`），也可以用 `{{node-id.data.field}}` 拼出 JSON（`mappeddata`）。默认状态码为 `200`。若运行在到达这里之前就失败，调用方会收到失败响应。',
  },
  scheduleconfig: {
    name: '定时触发', summary: '按 Cron 表达式和时区定时启动工作流。',
    guide: '发布后会创建 Temporal 调度。Cron 使用标准 5 段写法，例如 `*/5 * * * *` 表示每 5 分钟。运行输入为空，调度信息可从触发步骤的输出读取。取消发布或删除工作流会影响对应调度。',
  },
  webhookconfig: {
    name: 'Webhook 触发', summary: '收到 Webhook 请求时启动一次工作流。',
    guide: '发布后注册 HTTP 入口；每次收到 POST 请求就启动一次运行。用 `{{node-<id>.data.body.<field>}}` 引用请求体；请求头和元数据也在输出中。可先在配置中声明示例输出，方便下游引用。\n\n## 连通性与签名\n`localhost` 只指向本机，外部服务需要可达的 HTTPS 地址。可配置 `github`、`svix` 或 `hmac` 验签，防止无签名或被篡改的请求启动工作流。',
  },
  signal: {
    name: '等待信号', summary: '暂停运行，直到收到指定的外部信号。',
    guide: '匹配 `signalType` 后恢复，信号的参数会成为步骤输出。名称匹配不区分大小写。等待不会占用计算资源；默认超时为 24 小时，超时后运行失败。',
  },
  switch: {
    name: '多路分支', summary: '按条件选择一条路径，未命中时走默认分支。',
    guide: '为每个分支命名并添加条件，可引用上游输出，例如 `{{step.data.row.amount}}`。按顺序检查，遇到第一个满足全部条件的分支就沿该路径继续；都不匹配时走「否则」。',
  },
  logic: {
    name: '条件判断', summary: '用且、或、非组合条件，分别走满足或不满足的路径。',
    guide: '用 `AND`、`OR`、`NOT` 组合规则。字段路径从工作流的触发数据读取，例如 `ctx.input.amount`。如果要按上游步骤的输出分多条路径，用「多路分支」。',
  },
  approval: {
    name: '人工审批', summary: '等待人工决策，再按通过或拒绝的结果继续。',
    guide: '设置审批标题、审批人需要看的信息、最低审批角色和时限。标题和信息可引用上游输出。运行会停在这里等待，在「审批」中作出决定；超时按配置拒绝、升级或报错，不会默认通过。',
  },
  waituntil: {
    name: '定时等待', summary: '暂停运行一段时间，或从指定日期时间开始计算。',
    guide: '填写天、小时、分钟或秒，可叠加使用。指定起算时间时，以该时间计算；不填则相对于到达本步骤的时间。等待由 Temporal 持久计时。',
  },
  noop: {
    name: '原样通过', summary: '不执行操作，用作占位、标记或连接点。',
    guide: '不需要配置。运行会直接通过，可给节点起一个有意义的名字，让流程更容易读。',
  },
  stopanderror: {
    name: '停止并报错', summary: '主动终止当前运行，并显示你填写的错误信息。',
    guide: '用于不应继续执行的情况。错误信息可引用上游数据，例如 `{{step.data.row.reason}}`。这是终止节点，没有继续往下连接的出口。',
  },
  merge: {
    name: '合并分支', summary: '等待上游分支收束，再汇总有效的输出。',
    guide: '可将各分支的输出追加为 `items` 数组、浅合并为一个对象（后到的同名字段覆盖前者），或选取第一条实际执行的分支的输出。',
  },
  loop: {
    name: '循环', summary: '分批遍历数组，处理完后汇总结果并继续。',
    guide: '填写数组引用，例如 `{{step.data.rows}}`。每批沿「逐项处理」分支运行一个 Temporal 子工作流；`{{loop.data.items}}` 是本批数据，`{{loop.data.item}}` 是第一项。全部完成后从「处理完毕」继续。若批次数超出上限，运行会在启动这些子工作流前失败。',
  },
  filter: {
    name: '筛选数据', summary: '按条件把数组拆成保留项和排除项。',
    guide: '先指定上游数组，再设置针对每个元素字段的条件。满足全部条件的元素走「保留」，其他走「排除」。没有数据的分支不会执行。',
  },
  comparedatasets: {
    name: '比较数据集', summary: '按匹配字段比较两个数组，区分相同、不同和单侧记录。',
    guide: '为 A、B 分别指定数组。用逗号分隔匹配字段，例如 `id, region`。结果从「仅在 A」「相同」「不同」「仅在 B」流出，空分支不会执行。',
  },
  code: {
    name: '代码', summary: '运行一段 JavaScript 或 Python，处理数据或生成输出。',
    guide: '配置的输入以 `input` 传入。JavaScript 用 `return` 返回结果；Python 最后一行用 `print` 输出 JSON。可在编辑器里先用示例输入单独试跑。\n\n## 运行环境\nJavaScript 沙箱无磁盘和网络访问，也不支持 `Date.now` 或 `Math.random`；Python 需要管理员启用，且可访问磁盘和网络，只运行你信任的代码。输出会随工作流传递，尽量保持精简。',
  },
  sql: { name: 'SQL 查询', summary: '通过 Postgres 连接运行 SQL，输出查询结果。' },
  data: {
    name: '数据库读写', summary: '编写 SQL 或用可视化查询读写数据。',
    guide: '选择连接后，可以写 SQL 并验证，也可选表、操作和筛选条件。用 `$1`、`$2` 绑定参数，不要把数据拼进 SQL。输出包含 `rows`、`rowCount`、`truncated` 和首条 `row`。行数据有上限；需要传递大数据时选择「数据集引用」，由下游步骤按需打开。',
  },
  transform: { name: '数据转换', summary: '执行代码并转换上游数据。' },
  api: {
    name: 'HTTP 请求', summary: '调用外部 API，可配置请求体、请求头、超时和重试。',
    guide: '填写方法、URL、请求头和请求体；可以用 `{{...}}` 引用数据。响应状态、响应头和解析后的响应体会作为输出。HTTP 4xx/5xx 会在测试面板提示，若需分流请判断 `status` 或 `ok`。敏感密钥应存放在连接中。',
  },
  connector: { name: '连接器', summary: '使用已配置的连接调用外部服务。' },
  http: { name: 'HTTP 请求', summary: '向外部 HTTP 接口发送请求。' },
  postgres: { name: 'Postgres', summary: '使用 Postgres 连接查询或修改数据。' },
  sendgrid: {
    name: 'SendGrid 邮件', summary: '通过 SendGrid 连接发送事务邮件。',
    guide: '选好连接，填写发件人、收件人、主题和正文。字段支持 `{{...}}` 引用，输出包含消息 ID。发件地址必须在 SendGrid 中验证；模板、抄送、密送和打开追踪目前不支持。',
  },
  s3: {
    name: '对象存储', summary: '在 S3 兼容存储中读写和列出文件，或生成临时链接。',
    guide: '选择连接和操作。对象键是存储桶中的完整路径，例如 `returns/{{order.data.id}}/photo.jpg`。读取默认返回大小、类型和临时链接；文本也可以内联返回。列出对象时可用前缀筛选。\n\n## 数据大小与链接\n内联文本上限为 256 KB，从 URL 复制上限为 25 MB。更大的文件可使用临时 PUT 链接直接上传。持有临时链接的人在过期前都有对应权限，请缩短有效期。',
  },
};

const lookup = <T>(dictionary: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;

export function catalogueCopy(type: string, entry: CatalogueEntry | undefined, locale: Locale) {
  const name = String(entry?.palette?.label ?? type);
  const summary = String(entry?.palette?.description ?? '');
  if (locale === 'en') return { name, summary, guide: entry?.docs };
  const builtIn = lookup(builtinNodeCopy, type);
  if (builtIn) {
    const guide = builtIn.guide && entry?.docs ? `## 用途\n${builtIn.summary}\n\n## 使用方法\n${builtIn.guide}` : entry?.docs;
    return { ...builtIn, guide };
  }
  // Generated entries share these templates. Keep service names and new or
  // third-party catalogue text verbatim when there is no known translation.
  let translated = summary;
  if (summary === `Use ${name} in a workflow: choose an operation and a connection.`) translated = `在工作流中使用 ${name}：选择连接和操作。`;
  if (summary === `Read or write ${name}: a SQL query, or build one visually.`) translated = `读写 ${name}：编写 SQL 或使用可视化查询。`;
  return { name, summary: translated, guide: entry?.docs };
}

export function stepDisplayName(type: string, saved: string | undefined, entry: CatalogueEntry | undefined, locale: Locale) {
  const original = String(entry?.palette?.label ?? type);
  if (saved !== undefined && saved !== original) return saved;
  return catalogueCopy(type, entry, locale).name;
}

const FIELD_NAMES: Record<string, string> = {
  path: '请求路径', method: 'HTTP 方法', responseType: '响应方式', responseNodeId: '输出来源', responseMapping: '响应 JSON',
  statusCode: 'HTTP 状态码', cron: 'Cron 表达式', timezone: '时区', triggerType: '触发方式', signalType: '信号名称',
  timeoutMs: '等待超时（毫秒）', switchOptions: '分支', predicate: '规则', title: '审批事项', summary: '供审批人查看的信息',
  approverRole: '谁可以审批', slaHours: '审批时限（小时）', onExpiry: '超时处理', waitDays: '等待天数', waitHours: '等待小时数',
  waitMinutes: '等待分钟数', waitSeconds: '等待秒数', dateFrom: '起算时间', message: '错误信息', mode: '合并方式',
  items: '输入数组', batchSize: '每批数量', maxIterations: '最大迭代次数', conditions: '筛选条件', itemsA: '输入 A', itemsB: '输入 B',
  matchFields: '匹配字段', inputData: '输入数据', code: '代码', language: '语言', timeout: '超时（毫秒）', script: '旧版脚本',
  connectorId: '连接', query: '查询', output: '输出方式', sourceRef: '打开数据集', url: '请求 URL', headers: '请求头',
  body: '正文', auth: '身份验证', retries: '重试次数', retryDelay: '重试间隔（毫秒）', operation: '操作', params: '参数',
  database: '数据库', schema: '数据库模式', tables: '表', join: '连接条件', where: '筛选条件', orderBy: '排序', limit: '最大返回量',
  conflictColumns: '冲突判断列', updateColumns: '更新列', type: '内容类型', templateId: '模板 ID', substitutions: '模板替换变量',
  to: '收件人', cc: '抄送', bcc: '密送', from: '发件人', subject: '主题', fieldMapping: '字段映射',
  key: '对象键', bucket: '存储桶', sourceUrl: '从 URL 复制', contentType: '媒体类型', prefix: '对象键前缀',
  maxKeys: '最多返回的对象数', continuationToken: '分页令牌', expiresIn: '链接有效期（秒）', allowedHosts: '允许的源主机',
};

const FIELD_HELP: Record<string, Record<string, string>> = {
  apiconfig: { path: '此工作流的接口路径，例如填入 orders 后可请求 /api/apiworkflow/orders。', method: '接口接受的 HTTP 方法。' },
  apiend: { responseType: '直接返回某一步的输出，或自定义 JSON。', responseNodeId: '不填时返回直接连接到此节点的上游输出。', responseMapping: '使用 {{node-id.data.field}} 引用运行中的值。', statusCode: '调用方收到的 HTTP 状态码。' },
  signal: { signalType: '与传入信号的名称匹配，例如 adobesign.signed。', timeoutMs: '最长等待时间，单位为毫秒；默认 24 小时。' },
  approval: { title: '审批人首先看到的标题，可引用信息，例如「退款 {{order.data.id}}」。', summary: '供审批决策参考的标签和值，例如金额、客户和原因。支持 {{order.data.total}} 等引用。', approverRole: '能够作出决策的最低角色。查看者不能审批。', slaHours: '最长等待时长；等待期间不会占用计算资源。', onExpiry: '拒绝：走拒绝分支。升级：再发起一次紧急审批。报错：停止运行，由人工排查。' },
  waituntil: { dateFrom: '不填则从到达本步骤时开始等待。' },
  stopanderror: { message: '作为运行的失败原因显示，支持 {{step.data.row.reason}} 等引用。' },
  merge: { mode: '追加到数组：收集所有输出。合并对象：同名字段后者覆盖前者。选取首项：使用第一条有效分支的输出。' },
  loop: { items: '要遍历的数组引用，例如 {{step.data.rows}}。', batchSize: '每次迭代接收的元素数量，批次可用 {{loop.data.items}} 引用。', maxIterations: '超过此上限时，在开始迭代前结束并报错。' },
  filter: { items: '要筛选的数组引用，例如 {{step.data.rows}}。' },
  comparedatasets: { itemsA: '第一个数组，例如 {{stepA.data.rows}}。', itemsB: '第二个数组，例如 {{stepB.data.rows}}。', matchFields: '用于识别同一条记录的字段，以逗号分隔，例如 id, region。' },
  code: { inputData: '在代码中以 input 读取，例如引用数据库结果 {{step.data.rows}}。不需要输入时留空。', code: 'JavaScript 用 return 返回结果，Python 最后一行用 print 输出 JSON。', language: 'JavaScript 在无磁盘、无网络的沙箱中运行。Python 需管理员启用，且可访问磁盘和网络，只运行可信代码。', timeout: '代码执行的最长时间，单位为毫秒。', script: '兼容旧工作流的字段。新步骤请使用「代码」。' },
  data: { output: '行数据：直接返回结果（有大小上限）。数据集引用：传给后续步骤按需读取，避免把大数据塞入运行记录。', sourceRef: '引用上游的数据集输出，例如 {{step.data.dataset}}。' },
  sendgrid: { templateId: '当内容类型为模板时使用的动态模板 ID。', substitutions: '用于替换邮件模板中的变量。' },
  s3: { operation: '存入文件、读取文件、按前缀列出对象，或创建临时链接。', key: '存储桶中的完整路径，例如 returns/{{order.data.id}}/photo.jpg。列出对象不需要键。', bucket: '覆盖连接的默认存储桶。', body: '写入的文本上限为 256 KB。更大的内容可从 URL 复制。', sourceUrl: '从 URL 直接复制到存储桶，上限 25 MB，内容不会进入运行数据。', contentType: '文件的媒体类型，例如 image/jpeg。从 URL 复制时由来源提供。', output: '文件引用：大小、类型和临时链接。文本：直接返回文件内容，上限 256 KB。', prefix: '只列出以此前缀开头的键，例如 products/2026/。', maxKeys: '列出操作最多返回 1000 个对象。', continuationToken: '填入上一次列出结果的 nextToken，读取下一页。', method: 'GET 用于生成下载链接，PUT 用于生成上传链接。', expiresIn: '临时链接默认有效 15 分钟，最长 7 天。', allowedHosts: '允许从这些主机复制。未明确允许时，不会访问私有或本地地址。' },
};

export function fieldCopy(type: string, name: string, field: JsonSchemaProperty, locale: Locale) {
  const label = field.title ?? name;
  if (locale === 'en') return { label, help: field.description };
  const builtIn = lookup(builtinNodeCopy, type);
  const known = builtIn || field.title === 'Data' || field.title === 'Output' || field.title === 'Operation' || field.title === 'Parameters';
  const translated = known ? lookup(FIELD_NAMES, name) : undefined;
  const help = lookup(lookup(FIELD_HELP, type) ?? {}, name)
    ?? (field.title === 'Output' ? lookup(FIELD_HELP.data!, name) : undefined)
    ?? field.description;
  return { label: translated ?? label, help };
}

const OPTION_NAMES: Record<string, string> = {
  sourcedata: '直接返回步骤输出', mappeddata: '自定义 JSON', ANY: '任意 HTTP 方法', manual: '手动', webhook: 'Webhook', event: '事件',
  admin: '管理员', editor: '编辑者', reject: '拒绝', escalate: '升级审批', fail: '结束并报错', append: '追加到数组',
  combine: '合并为对象', pick: '选取首项', javascript: 'JavaScript', python: 'Python', rows: '行数据', reference: '数据集引用',
  body: '正文', template: '模板', put: '写入', get: '读取', list: '列出', presign: '生成临时链接', text: '文本内容',
  select: '查询', insert: '插入', update: '更新', delete: '删除', upsert: '插入或更新',
};

export function optionCopy(type: string, option: string, locale: Locale): string {
  if (locale === 'en') return option;
  if (type === 's3' && option === 'reference') return '文件引用';
  return lookup(OPTION_NAMES, option) ?? option;
}