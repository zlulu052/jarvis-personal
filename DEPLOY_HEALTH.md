# Jarvis v5.8.2 Apple 健康同步部署指南（沿用 v5.8.0 配置）

本版是私人 CloseAI 项目的完整代码，不是公开 BYOK 版。以下步骤不要求你购买服务器。Vercel 和 Cloudflare D1 的免费额度是否满足需求，以各服务的当前政策和实际用量为准。

已有同步配置的用户请按 README.md 开头的步骤更新。已有完整记录时无需补传。下方是首次部署指南。

## 0. 先保护旧数据

- 在当前 Jarvis 的「设置 → 备份与恢复」导出完整 JSON，保存到自己的文件中。
- 使用原 GitHub 私人仓库、原 Vercel 项目和原访问域名。保持域名不变很重要：IndexedDB 按网页来源隔离。
- 解压此 ZIP，将里面文件覆盖到原项目根目录，保留已有的 CloseAI/Tavily 环境变量。不要将任何密钥写入代码或 GitHub。
- 即使尚未完成下面的数据库配置，部署后原有功能仍可使用。

## 1. 创建 Cloudflare D1 数据库（首次配置）

1. 登录 https://dash.cloudflare.com/ 。在 Workers & Pages / 存储与数据库相关入口找到 D1 SQL Database（界面名称可能随版本调整）。
2. 创建数据库，建议名字 `jarvis-health`。保存该数据库的 Database ID，并找到 Cloudflare Account ID。
3. 打开新数据库的 SQL Console，执行本项目根目录 `health-schema.sql` 中的两条 SQL（必要时分条执行）。不要在原有其他数据库执行。
4. 在 Cloudflare API Tokens 页面创建专用的 API token，权限仅授予此账户 D1 所需的读写/编辑权限。不要使用 Global API Key，不要添加其他服务权限。Cloudflare 管理 API token 的权限可能按账户限定，请妥善保存。
5. 本版采用 Vercel 后端调用 D1 REST API，适合低频个人汇总；并非高吞吐原始采样平台。如果长期超出限额或有超时，应迁移到绑定 D1 的 Worker。不会把 D1 管理 token 暴露到前端。

## 2. 创建独立同步密钥并配置 Vercel

用终端运行下面的命令两次，分别生成两条不同的随机密钥（需要本地 Node.js）：

```
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

在原 Vercel 项目的 Settings → Environment Variables 中，设置 Production 环境的五个变量：

| 名称 | 值 |
|---|---|
| `CF_ACCOUNT_ID` | Cloudflare Account ID |
| `CF_D1_DATABASE_ID` | 新建 `jarvis-health` 的数据库 ID |
| `CF_D1_API_TOKEN` | Cloudflare D1 专用 API token |
| `JARVIS_HEALTH_INGEST_TOKEN` | 第一条随机密钥，仅用于健康数据上传 |
| `JARVIS_HEALTH_READ_TOKEN` | 第二条随机密钥，用于 Jarvis 查询/清空云端健康数据 |

两个同步密钥必须不同，至少 32 字符；建议 64 字符的随机十六进制值。Cloudflare token 和两个同步密钥都不要发给 AI、不要贴到聊天截图、不要放到前端源码，也不要放 URL 查询参数里。

保存后在 Deployments 重新部署 Production。上传 URL 是原 Jarvis 的 HTTPS 地址加 `/api/health-sync`，例如 `https://你的原域名/api/health-sync`。不要换成示例域名。

未认证的 GET/POST 应返回 HTTP 401；如果未配置服务则返回 503。不应出现健康数据。浏览器直接打开不带密钥返回 401 属正常。

## 3. iPhone 设置 Health Auto Export（先试用，不急于购买）

App Store 查找 **Health Auto Export – JSON+CSV**（HealthyApps）。授权读取需要同步的健康项目；不必授予其他项目。确认 Apple 健康 App 已有手表数据。Health Auto Export 版本和地区会影响菜单名、价格及功能。

官方配置文档（中文）：https://help.healthyapps.dev/zh-hans/health-auto-export/automations/rest-api/

本版要求使用 JSON Version 2，并使用两条基础 REST API 自动化，另加一条可选的睡眠明细自动化，因为健康指标和锻炼属于不同数据类型。所有自动化使用同一个 endpoint：`https://你的原域名/api/health-sync`。

**自动化 A：Jarvis 日常健康**

- 类型：REST API，数据类型：Health Metrics（健康指标），导出格式：JSON，版本：2。
- 指标：Sleep Analysis（睡眠分析）、Step Count（步数）、Active Energy（活动能量）、Walking + Running Distance（步行+跑步距离）、Heart Rate（心率）、Resting Heart Rate（静息心率）；HRV 和呼吸频率可选（如支持且有数据）。
- 打开 Summarize Data（汇总数据）；Time Grouping 选择 Days（按天）。务必使用按天汇总，不能逐分钟或逐小时。
- 单位建议：小时、kcal、km、count、count/min、ms。若有 Localize Units 选项建议关闭。步数和活动能量请选择一致的数据来源：如果出现多来源重复值，选择 Apple Watch 的首选来源，或导出由 App 正确汇总且不拆分来源的数据。不要让多个自动化分别上传同一天同一指标的不同来源。
- 时间范围优先选择过去 7 天（若界面支持滚动范围）；如果只有其他预设，选择最近几天，并定期手动补传遗漏日期。同步间隔建议数小时一次；具体由 iOS 调度。当天尚未结束的数值会在下次上传时更新，不是最终全天总量。
- HTTP Headers（HTTP 标头）添加：Key `Authorization`，Value `Bearer 第一条上传密钥`（Bearer 后有一个空格，替换为真实上传密钥）。
- 先手动运行一次验证，确认成功后开启 Allow Automatic Runs（允许自动运行）。

**自动化 B：Jarvis 运动**

- REST API / Workouts（锻炼）/ JSON / Version 2。
- 相同 URL 和 Authorization header。关闭 Include Route Data（路线数据）与 Include Workout Metrics（逐时段运动指标）；本版仅保存运动级别的摘要。运动记录必须带 Version 2 的 `id` 与 `duration`（秒）。
- 与 A 类似选择近几天的范围、合理频率、先手动运行测试，再启用自动运行。
- 若上传内容较大，请启用分批或按更短日期范围补传。每次最多接受 600 个有效日指标/运动记录；网络失败时重试同一批不会增加重复数据。每个日指标的最新上传值覆盖旧值，不是累加；历史补传时用完整日汇总，避免用不完整旧快照覆盖新值。

建议开启 Health Auto Export 的后台 App 刷新。iOS 自动执行不是定时任务保证，读取健康数据也可能要求手机解锁。锁屏、网络不稳、低电量模式可能延迟同步。需要时在同步工具内手动运行或补传指定日期。

**自动化 C：Jarvis Sleep 睡眠明细**

- 需区分夜间睡眠和午睡时，使用与 Jarvis Health 相同的上传地址和认证。仅选择睡眠分析、JSON v2，关闭汇总数据，关闭批量请求。使用默认日期范围，每小时尝试同步。保留 Jarvis Health 的按天汇总。
- 请按 README.md 开头的步骤验证。已配置好 A、B、C 的用户无需重新创建。

## 4. Jarvis 首次连接

1. 打开已部署的原 Jarvis 地址 → 设置 → Apple 健康同步。
2. 阅读并明确勾选“允许导入并纳入现有记录及 AI 分析”。导入摘要和其他记录一样，可能由现有分析/问答/总结功能发送给你配置的 CloseAI；原始健康文件、路线及逐秒数据不会保存到 D1。若不希望 AI 处理健康摘要，不要启用本版本的导入功能。
3. 只粘贴第二条 **读取/管理密钥**（不是上传密钥、不是 Cloudflare token）。可信私人设备可勾选记住密钥；不勾选只使用 sessionStorage。勾选则保存在此浏览器本地存储，存在同源脚本或设备被访问时的泄露风险。密钥不会加入 JSON 备份。
4. 保存同步设置后可点击立即同步。默认读取近 14 天；需要补录时可选择 30/90/365 天（前提是同步工具已上传对应历史日期）。
5. 验收：在首页查看「今日健康」；在「记录 → 睡眠」和「记录 → 运动」查看摘要；在「洞察」的指标下拉中选择 Apple 健康睡眠总量、运动分钟、步数、活动热量等。
6. Jarvis 打开时自动读取近 14 天；保持页面前台时约十分钟检查一次。PWA 关闭时不保证后台运行，但 Health Auto Export 成功推送的摘要仍可保存在云端，下次打开可拉取。超过 14 天的断档可手动选择更长范围补拉。

## 5. 先用不收费的本地验证路线（可选）

如果没有配置 D1 或没有开通自动同步：在 Health Auto Export 手动导出符合上述设置的 JSON，保存到文件；在 Jarvis 设置中授权并保存（密钥可留空），选择「本地导入 JSON」。此流程不会把文件或摘要上传到 D1；但之后主动调用现有 AI 功能时仍可能将相关摘要发送到 CloseAI。苹果健康原生 XML 尚未支持，其他导出结构也不能直接导入。手动导出的费用、权限请以实际 App 为准。

## 6. 数据口径及去重

- 睡眠：按同步工具的日汇总日期保存，包含实际导出的入睡/起床时间、深睡、核心、REM、清醒等可用字段。**总睡眠可能包含午睡，不保证等于昨晚夜间睡眠**。明细中有效的时间段可以单独查看。与当天汇总尚未核对一致的分段标为待核对，不进入夜间和午睡趋势。保留原手动睡眠、午睡记录，两种来源使用不同指标，不相加、不互相覆盖。
- 每日活动：每个日期、每项指标使用稳定 ID 写入 D1；拉入本地后聚合成每日一条活动摘要。未导出项目留空，不表示零。
- 运动：按 v2 运动 ID 去重。运动按开始时间的本地日期归档；跨午夜的运动不拆分，独立手动运动记录也不自动匹配。全天活动热量通常包含运动活动热量，因此不相加；运动分钟统计是已导入运动记录之和，不等于全天所有活动分钟。
- 每次上传只持久化白名单字段，不存路线、原始采样序列、任意健康附件。导入摘要可能包含敏感数据，请保护备份文件。
- 删除单条本地自动记录会记住其 ID，阻止这台设备自动重新导入。清除本机导入记录会停用同步；清除云端表需单独确认，且应先停止手机端自动化。删除不自动清除既有 AI 报告、旧备份、恢复点及其他设备的数据。删除云端不会删除苹果健康原始数据。重新开启后云端尚存数据可能重新导入。

## 7. 同步检查

升级不需要新表或额外的环境变量。每次通过验证的上传，按数据类型保存最近一次检查结果。检查用的内部行使用空日期和固定的 @check: 前缀，正常按日查询会自动排除它们。清空健康表会一同清除这些行。每一类结果仅包括类别、服务器写入时间、数量、校验原因代码和涉及日期。不能由此恢复原始明细。

设置中展开「同步检查」，可查看三类最近的写入和解析状况。检查结果通过现有认证读取，不需要 Health Auto Export 在成功日志中显示服务器响应。页面关闭时不发送系统推送。具体提醒时间和补传方法见 README.md。

## 8. 验收与已知限制

已验证：中文睡眠导出文件的本地解析、语法检查、按天汇总 JSON 解析与单位转换、拒绝不同来源冲突值/逐小时数据、运动 ID、SQL upsert、本地导入合并模拟、独立保留手动睡眠、删除抑制重复导入、模拟 D1 接口鉴权/读取/删除。

未验证：真实 Cloudflare D1、真实 Vercel Production、Apple Watch Series 12 的真实上传、iPhone Safari/PWA 显示。浏览器测试环境阻止访问本地测试页面，所以不宣称完整真机测试通过。请首先小范围试用，保留原备份，确认记录日期及字段再扩大历史同步。不要把手表数值或 AI 的相关性分析当作医疗诊断。
