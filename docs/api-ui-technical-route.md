# 业务 API 层与展示层技术路线

## 背景

当前项目路线：

```text
Fluent Bit -> VictoriaLogs -> log-api -> log-ui
```

客户的核心诉求不是复杂运维分析，而是能按条件搜索并查看自己的历史日志记录。因此第一版重点是：

- 搜索历史记录
- 快速定位错误
- 查看单条日志详情
- 屏蔽敏感字段
- 限制查询范围，避免客户误操作拖垮后端

## Images 能力调研

OpenAI Images 能力适合用在产品设计阶段，而不是放在日志查询主链路里。

官方文档说明，Image API 可以从文本提示词生成图片，也可以基于已有图片做编辑；Responses API 也支持在对话或多步骤流程中调用图像生成工具。对于单张图片生成/编辑，Image API 更直接；对于多轮、可编辑的图像体验，Responses API 更适合。

参考：

- https://developers.openai.com/api/docs/guides/image-generation
- https://developers.openai.com/api/reference/resources/images

### 对本项目的建议

当前阶段使用 Images 能力生成：

- 客户日志查询页面设计原稿
- 产品截图风格的界面方向图
- 后续官网或演示页素材

不建议第一版把 Images 能力接入客户产品功能。日志平台的主链路应该保持简单：

```text
客户搜索条件 -> log-api -> VictoriaLogs -> 返回日志记录
```

## 业务 API 层

### 技术路线

建议第一版使用 Node.js + Fastify。Fastify 比 Express 更适合这个项目的长期方向：性能更好、插件体系清晰、schema 能力更强，同时仍然足够轻量。

推荐路线：

```text
阶段 1：Fastify + Zod + 原生 fetch
阶段 2：Fastify + 鉴权 + 租户隔离 + 查询审计
阶段 3：按需增加 OpenAPI、限流、服务目录、导出能力
```

当前项目 API 很薄，主要是查询代理和安全边界，不需要一开始上 NestJS。

### 为什么第一版采用 Fastify

- 轻量，适合当前 Docker 化部署。
- 性能和并发能力好，适合日志查询代理。
- 默认结构化日志基于 pino。
- 插件体系成熟，后续容易加 JWT、rate limit、helmet、OpenAPI。
- 比 NestJS 更克制，不会让第一版过重。

### 业务 API 职责

`log-api` 不是日志数据库，也不是采集器。它负责把 VictoriaLogs 封装成客户可用的业务接口。

必须负责：

- 查询参数校验
- 查询时间范围限制
- 返回条数限制
- 租户隔离
- 服务权限控制
- LogsQL 模板构造
- 敏感字段遮蔽
- 统一响应格式

不应该负责：

- 保存原始日志
- 直接解析所有日志格式
- 暴露原始 LogsQL 给客户
- 让客户前端直连 VictoriaLogs

## 推荐接口设计

### 查询历史日志

```http
GET /api/logs
```

参数：

| 参数 | 说明 |
|---|---|
| `service` | 服务名 |
| `level` | 日志级别 |
| `keyword` | 关键词 |
| `trace_id` | Trace ID |
| `from` | 开始时间，ISO-8601 |
| `to` | 结束时间，ISO-8601 |
| `limit` | 返回条数 |
| `cursor` | 后续分页扩展 |

响应：

```json
{
  "query": "{service=\"demo-api\"} level:=\"error\"",
  "from": "2026-07-04T16:50:00.000Z",
  "to": "2026-07-04T17:00:00.000Z",
  "limit": 100,
  "items": [
    {
      "_time": "2026-07-04T16:54:00Z",
      "service": "demo-api",
      "level": "error",
      "trace_id": "trace-003",
      "_msg": "payment timeout",
      "token": "***"
    }
  ]
}
```

### 查看单条日志详情

第一版可以直接用日志列表里的完整 JSON 展示详情，不需要单独接口。

第二版再考虑：

```http
GET /api/logs/:id
```

但 VictoriaLogs 里的日志天然不是传统关系型数据库记录，最好不要过早设计强 ID 模型。

### 获取可选服务列表

后续可以加：

```http
GET /api/services
```

用途：

- 前端服务下拉框
- 当前客户可访问服务列表
- 避免客户手输服务名

## Node.js 技术栈建议

### 第一版

```text
Node.js 22
Fastify
Zod
原生 fetch
Nginx 静态前端代理
Docker Compose
```

### 第二版

```text
Fastify
@fastify/jwt
@fastify/rate-limit
@fastify/helmet
@fastify/swagger
JWT / Session
```

建议新增能力：

- `Zod`：统一校验 query 参数。
- Fastify logger：API 自身结构化日志。
- `@fastify/helmet`：基础安全 header。
- `@fastify/rate-limit`：限制客户频繁查询。
- `JWT` 或 session：客户登录态。

### 第三版

只有在出现这些情况时才考虑 NestJS：

- API 模块超过 10 个
- 权限模型复杂
- 多租户规则复杂
- 需要统一 OpenAPI 文档
- 团队偏 Java/Spring 风格

否则 Fastify 更轻。

## 展示层

### 定位

展示层不是 Grafana 替代品。它是给客户看的简洁界面。

核心页面：

```text
日志查询页
  顶部：服务、级别、关键词、Trace ID、时间范围、查询按钮
  主体：历史记录列表
  右侧：日志详情 JSON
```

### 第一版页面能力

- 按服务查询
- 按级别查询
- 按关键词查询
- 按 Trace ID 查询
- 按时间范围查询
- 查看历史记录列表
- 点击日志查看完整 JSON
- 敏感字段显示 `***`

### 第二版页面能力

- 服务下拉框
- 时间快捷选项：最近 15 分钟、1 小时、24 小时
- 错误级别快速筛选
- 复制 Trace ID
- 导出 JSON/CSV
- 分页或加载更多
- 空状态、错误状态、加载状态

## 设计原稿

生成的第一版设计原稿保存在：

```text
docs/assets/customer-log-ui-draft.png
```

![客户日志查询界面设计原稿](assets/customer-log-ui-draft.png)

### 原稿方向

- 客户面向的 SaaS 控制台，而不是运维工具。
- 页面第一屏直接是日志查询，不做营销首页。
- 历史记录列表占主体空间。
- 日志详情放右侧，适合排查单条记录。
- 颜色克制，错误/警告/成功用局部状态色表达。

## 下一步实现建议

优先级从高到低：

1. 前端改成左右布局：左边历史记录，右边详情。
2. API 增加参数校验库 `Zod`。
3. API 增加服务列表接口 `/api/services`。
4. 前端增加最近 15 分钟、1 小时、24 小时快捷时间。
5. 增加客户鉴权和租户隔离。
6. 增加查询审计日志。

第一阶段不要加入：

- Vector
- Kafka
- 复杂报表
- AI 自动分析日志
- 图片生成功能进入客户主流程

这会让轻量日志系统过早变重。
