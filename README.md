# My 2026 Awards

一人一面私人奖杯墙。朋友使用公开邀请送出一份奖，可匿名或署名。主人选三项不同的预测或直接跳过，逐杯揭晓并按不同奖项计分。无需账号，限制单位是浏览器会话。清除 cookie 或换设备会产生新访客身份。

当前目录起初为空。以本机相邻的 ShipAny/advent-with-friends-replica 干净版本 972d09a 为来源，复制了构建、Worker、D1、测试夹具和二维码等可复用代码。原仓库保留原状。这里是独立项目，根路径为 /，没有绑定旧项目、旧 D1、域名、商品、追踪或 Git 远程。旧站仅有英文静态页面，保留 HTML 语言、Intl 时区和本地化格式接口，默认 en-US，无虚构翻译。

## 本地运行

使用 Node 22.23.2 或兼容版本和 npm。无需外部服务密钥。

```sh
npm ci
npm run build
npm run db:local
npm run start -- --port 5186
```

在 [本地预览](http://127.0.0.1:5186/) 体验。地址仅供这台电脑使用。Worker 读取 dist/server/wrangler.json，迁移位于 dist/.openai/drizzle，本地 D1 位于 .wrangler/state。停止预览后重建并重启，以免 Wrangler 沿用旧静态资源。开发可用 `npm run dev -- --port 5188 --hostname 127.0.0.1`。修改 client 或 scripts/art.mjs 时重跑 `npm run assets`。字体、图标和客户端脚本在 predev / prebuild 自动生成。静态分享卡已保存在 public 目录，改版后可在装有 Chrome 的机器上运行 `npm run cover`。

1. 在普通窗口输入 Maya，选择 Best Listener、Meme Curator 和 Group Chat MVP，保持 Open anytime。创建后保存一次性显示的恢复码，关闭弹窗。点 Invite friends 查看预览并复制链接。
2. 在另一个浏览器或隐私窗口打开该链接，选 Best Listener，填写颁奖词，保持匿名，预览后点 Give this award。成功后可用 Create My Own Award Wall 回建。再次打开原邀请可撤回自己的送奖。
3. 在第一个窗口刷新，点 Tap to open 核对私信和 1/3。普通结果分享只包含预览的摘要和公开首页。[My walls](http://127.0.0.1:5186/mine) 供本机重访，[Recover](http://127.0.0.1:5186/recover) 用私密恢复码，更换设备后可从该处恢复。公开墙码只用于 /code 进入邀请。
4. 如选择 New Year’s Eve，在创建前确认时区。D1 保存该墙年份和当地 12 月 31 日 20:00 对应的固定 UTC 毫秒。到点停止接收并允许主人打开。即时模式不要求最低人数。满额时移除后可继续接收，手动停止不可逆。

## Gefei Hackathon Hero

[特别奖项](http://127.0.0.1:5186/funny-awards-for-friends#gefei-hackathon-hero) 和原有奖项共用同一套邀请、预测和揭晓流程。新奖项 ID 为 `gefei-hackathon-hero`，读取旧记录时兼容 `hackathon-hero`。无需额外迁移。可选奖项共 31 个，免费墙与 Gold 墙容量仍为 12 和 30 杯。

- Invite friends → Show QR Code 在本地生成公开邀请链接的 PNG 二维码。微信内可长按保存。请勿转发当前管理页。
- 特别奖项揭晓后，Preview award card 或 Share my results 可预览并下载含昵称的 PNG 卡片。卡片由浏览器绘制，不读取私人寄语或署名。支持文件分享的浏览器还可调用系统分享面板。
- `AWARDS_EVENTS=1` 启用 D1 统计。建墙、邀请访问和赠送后回建分别沿用 `wall_created`、`invite_opened` 和 `child_wall_created`。分享操作沿用 `invite_action`，其中 `detail` 为 `link`、`text`、`share`、`qr` 或 `qr_download`。保存分享卡记为 `result_shared` 的 `card` 动作。下载按点击记录，无法确认设备是否完成保存。
- 访客选奖、成功赠送、揭晓分别记录 `award_selected`、`award_sent` 和 `award_opened`。选奖按访客、墙和奖项去重。奖项事件的 `detail` 只含服务端校验的 `award_id`、`award_type`，特别奖项类型为 `special_edition`。撤回或移除时清理相关选择记录及奖项明细。

## 实现与数据

- `app/[[...slug]]/route.ts` 沿用动态路由分发。`lib/handler.ts` 负责同源写保护、私有响应头、静态内容和服务降级。`lib/site.ts`、`lib/content.ts` 输出初始 HTML。`lib/config.ts` 是站点配置入口，`lib/awards.ts` 是所有可选奖项的数据源。
- `client/` 是按原站模式输出的浏览器模块。`public/style.css`、`public/content.css` 和 `scripts/art.mjs` 控制响应式布局、本地奖杯及动画。DM Serif Display 和 DM Sans 随 OFL、Lucide 随许可在 bundle 中分发。沿用原站本地 QR Code Generator（Kazuhiko Arase，MIT），只编码邀请 URL。
- `lib/wall-security.ts`、`lib/walls.ts` 适配原有 HttpOnly 浏览器凭证、主人认领与 D1 模式。HTTPS 下独立的 __Host-ma_session 与本地 HTTP 的 ma_session 互不通用。恢复码通过创建会话和随机请求 ID 的 HMAC 生成，服务端只保存摘要，首次提交响应丢失可在当前页面安全重试。没有公开名字找回。访客数据、未开奖杯详情和主人信息分别投影。
- `drizzle/0000_walls.sql` 增加 ma_walls、ma_owners、ma_trophies、ma_reports、ma_limits、ma_events、ma_referrals。条件写入和唯一索引保护容量与单人单墙规则。移除清除正文并阻止原会话重送，撤回后可重送。删除墙抹掉内容、访问关系和关联事件，保留失效标记。举报记录在 ma_reports，需运营方处理，没有外发通知。
- `drizzle/0001_payments.sql` 增加 ma_orders、ma_payment_events 和清除已删墙结账地址的触发器。支付订单记录授予和撤销时间。`lib/payments.ts` 和 `client/checkout.ts` 复用原 Waffo SDK 接入思路，见 [支付与回调](docs/payment.md)。
- 只向新站独立 D1 依序应用两份增量迁移。已上线需要回退应用时先回退代码并保留数据。若确需撤销新表，先暂停写入并导出备份、核对未结订单，确认允许删除本项目数据后按 `rollback/payments.sql`、`rollback/walls.sql` 顺序执行，并核对迁移历史。脚本会删除 Awards 表，严禁在旧站执行。测试只在一次性数据库验证回退。

## 验收

```sh
npm run lint
npm run typecheck
npm test
npm run test:e2e
```

浏览器测试需先启动上述本地预览。可设置 `CHROME_PATH` 指向 Chrome 可执行文件，`AWARDS_TEST_URL` 指向其他本机端口。测试使用隔离浏览器上下文，只清理本轮创建的墙。请勿对线上数据库执行。接口测试使用真实迁移和内存 SQLite，控制时钟测试纽约、上海等时区；支付使用临时密钥和本地拦截的 SDK 请求。上线前仍需单独测试移动设备分享面板、应用内浏览器与支付沙箱。

## 独立发布步骤

1. 参考 [.dev.vars.example](.dev.vars.example)。新建独立的预览及生产 Worker 和 D1，分别注入 `DB`。构建时用 `AWARDS_D1_ID` 覆盖默认绑定的新数据库 ID（默认值即本项目 D1，本地预览使用 .wrangler/state 本地库）。保留 Sites 构建产物约定，不复制旧项目 ID。使用 Sites 时将本目录关联到新的项目，以平台绑定为准。
2. 运行时设置 `AWARDS_STAGE`（local、preview、production）、`AWARDS_ORIGIN`（该环境唯一 HTTPS 源，无路径）、`AWARDS_CONTACT`（邮箱或 HTTPS 帮助地址）、`AWARDS_OPERATOR`（真实运营主体）。仅 production 和有效 HTTPS 源同时存在才开放公开索引。`AWARDS_EVENTS` 默认关闭，设为 1 后使用当前 D1 汇总，测试和生产必须分库。PVUV 仅在生产环境的公开页面通过沙箱 iframe 统计访问，使用无 Cookie 模式，不传查询参数、片段和来源网址。代理需保留 `Sec-Fetch-Dest`。部署时关闭包含私密路径、查询参数和正文的访问日志。
3. 新构建执行两份迁移后，发布 dist/server 对应 Worker 及 dist/client 静态资源，确保生产绑定和机密由托管平台注入。不要把占位配置直接推到线上。若由 Sites 自动迁移，核对迁移流水，避免重复应用。新域名和旧域名独立。配置 HTTPS、唯一主机名、禁缓存私人页面与 API，并检查返回的 Set-Cookie、Referrer-Policy 和 X-Robots-Tag。
4. 先跑免费双人路径和删除、恢复。确认运营主体、客服、举报处置、留存及退款说明。再按 [支付清单](docs/payment.md) 在专用沙箱核对独立商户、商品、金额、查单和回调。`AWARDS_CHECKOUT` 默认 off。签名通知路径为 `/api/pay/webhook`，回跳路径为 `/api/pay/return`。未获批前保持关闭。
5. 用普通客户端和搜索客户端检查正式 HTML、canonical、OG、JSON-LD、robots.txt、sitemap.xml、静态资源及 CDN 防护。只公开 8 个实际页面。遵照 [Google 的 noindex 说明](https://developers.google.com/search/docs/crawling-indexing/block-indexing)，允许爬虫读取邀请页排除指令。访问控制始终由服务端执行。核对 [OpenAI](https://developers.openai.com/api/docs/bots) 和 [Claude](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) 的搜索与用户访问标识，不以 UA 放宽权限。
6. [四项指标、独立品牌测试与 P1 清单](docs/geo.md) 和 [20 行非品牌测试表](docs/geo.csv) 用于上线后的实测。预览为空 sitemap、全站 noindex。没有上线、收录或推荐数据。
