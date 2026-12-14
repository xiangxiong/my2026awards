# Gold Wall Pass 接入与验证

当前默认关闭结账。每面墙的 Gold Wall Pass 是一次性商品，内部 SKU 为 `gold-wall-2026`，金额为 499 美分。由服务器读取 `lib/config.ts`，仅接受 USD。升级把总容量调整为 30 并启用 Gold Spotlight，原有奖杯和揭晓规则保持不变。

## 发布前配置

沿用项目锁定的 `@waffo/pancake-ts@0.27.0`。配置前核对 [Waffo SDK 结账及幂等参数](https://github.com/waffo-com/waffo-pancake-sdk-ts/blob/v0.27.0/docs/api-reference.md)、[签名与回调字段](https://github.com/waffo-com/waffo-pancake-sdk-ts/blob/v0.27.0/docs/webhook-guide.md) 和 [商户查单字段](https://github.com/waffo-com/waffo-pancake-sdk-ts/blob/v0.27.0/docs/graphql-guide.md)。同版本文档也随 npm 包安装。

每个环境使用独立的 Worker、D1、商店、API 密钥、商品和回调。把以下配置注入服务端，私钥使用 Worker Secret，禁止进入浏览器和版本库。

| 变量 | 用途 |
| --- | --- |
| `DB` | Awards 独立 D1 绑定，先应用 `drizzle/0000_walls.sql` 和 `drizzle/0001_payments.sql` |
| `AWARDS_STAGE` | `local` 或 `preview` 仅允许测试，`production` 仅允许正式收款 |
| `AWARDS_ORIGIN` | 当前环境唯一的 HTTPS 源地址，无路径、查询串或片段。回调、结账和订单校验共用 |
| `AWARDS_CHECKOUT` | 默认 `off`。仅在相应审批及验收完成后设置 `test` 或 `prod` |
| `AWARDS_WAFFO_ENVIRONMENT` | 与密钥、商品、回调对应的 `test` 或 `prod` |
| `AWARDS_WAFFO_MERCHANT_ID` | 新站获授权的商户标识 |
| `AWARDS_WAFFO_PRIVATE_KEY` | 对应商户与环境的 API RSA 私钥。Waffo 的 API Key 决定实际请求环境，不能只切换模式开关 |
| `AWARDS_WAFFO_STORE_ID` | 新站独立商店，服务端验证与商户的关联 |
| `AWARDS_WAFFO_STORE_SLUG` | 用于校验 SDK 返回的 Waffo 托管结账地址 |
| `AWARDS_WAFFO_PRODUCT_ID` | 独立的一次性 Gold Wall Pass 商品 ID。该商品须出现在此商店的可用一次性商品列表中 |
| `AWARDS_EVENTS` | 设为 `1` 后在当前 D1 写入去重事件。测试库与正式漏斗保持隔离 |

1. 确认新主体、客服、域名、商品和退款政策，取得供应商批准。商店须支持最终实扣总价 USD 4.99，关闭折扣与优惠码。核查含税设置及适用市场，若税费使实扣偏离 499 美分，保持结账关闭。
2. 先在专用 HTTPS 预览环境使用测试密钥，配置 Waffo 原始 HTTP 签名回调，地址为 `AWARDS_ORIGIN` 加 `/api/pay/webhook`，订阅 `order.completed` 与 `refund.succeeded`。保持原始请求体与 `X-Waffo-Signature`，禁止缓存、改写或记录支付内容。SDK 使用相应环境的 Waffo 公钥和时间容差。
3. 成功回跳地址由后端生成，为同源 `/api/pay/return` 附带随机订单号。只重定向到已授权的主人页，凭证缺失时去恢复页。回跳、刷新、前端参数都不能发放权益。
4. 在沙箱验证结账和退款通知、真实商品投影、GraphQL 查单及时间戳、商户和商店关联、金额字段、重试、时区截止、主人换设备恢复。核对原始回调里的 `orderMetadata`、`chargedAmount`、`paymentId` 及退款的 `refundedAmount` 可用。缺失必要依据的支付留待对账。确认不自动保存日志中的回跳查询串、结账 URL、私钥、用户内容或回调明文。
5. 正式开通前在独立正式环境重复配置检查，确认已有收款授权后才打开正式开关。暂停新交易时只关闭 `AWARDS_CHECKOUT`，保留原有配置和回调，保证延迟付款和退款仍能处理。

## 订单与退款

`POST /api/pay/checkout` 只允许主人携带墙码和指定 SKU 发起。同墙最多保留一笔可继续的结账。已有会话可继续使用，服务端请求中断时用同一幂等键重试。会话过期后先查询是否已有在途或成功付款，未明确失败或取消的付款阻止再次下单。

`POST /api/pay/cancel` 记录主人离开本站结账流程。该 SDK 的此类会话只提供成功回跳，关闭托管页无法证明支付取消。恢复结账会复用有效会话。已发出的支付仍以服务端确认结果为准。`GET /api/pay/status/{code}` 仅对主人返回状态、模式、开关和期限。

回调先验签，再检查站点、环境、商店、内部订单、订单绑定、币种和实扣。以商户身份向 Waffo 查询商店关联、一次性订单、商品与付款状态。使用 D1 批事务提交 `ma_payment_events` 和 `ma_orders`、更新 `ma_walls` 权益以及可选的 `ma_events`。按投递 ID、事件类型与业务 ID、交易 ID 去重。已删除墙的延迟收款或金额异常需人工对账，绝不通过回跳重建已删除内容。

批准退款由获授权的运营人员在 Waffo 处理。经核实的成功退款累计达到原价后撤销 Gold，将容量调回 12。不会删除奖杯，已有 12 份及以上时暂停新收奖。部分退款保持权益。全额退款先于支付回调到达时，迟到的支付不能再激活权益。

定期查看 Waffo 投递失败记录、`ma_orders.status='review'`、超过会话期限仍未确认的付款和退款。通过内部订单号与 Waffo 交易凭据核对，在提供商侧重试有效回调。不要直接写入权益或重放过时签名。删除墙时清除可操作的结账地址，财务记录独立保留供对账，未配置定期清理财务记录。正式上线前确定保留期限。

## 本地回归与回退

`node --experimental-transform-types --test tests/payments.test.mjs` 运行内存 SQLite 的真实迁移、真实 SDK 签名和验签，使用临时 RSA 密钥和本地注入的 SDK 网络响应。测试不连接供应商，无真实银行卡、扣款、退款或实际沙箱订单。还需对接获授权的测试商户，核实供应商端行为。

回退前关闭新交易、确认在途回调已结算并备份财务记录。`rollback/payments.sql` 只撤除本版本的订单、事件表和清理触发器，保留已有奖墙、容量及奖杯。该脚本会删除财务历史，只在可丢弃的本地库或已有完整备份及明确授权时执行。完整回退时先撤支付表，再撤奖墙表。
