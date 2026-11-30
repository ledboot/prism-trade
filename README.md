# Prism Trade — 多中心化交易所 AI 量化交易与持续自学习系统

**Prism Trade** 是一套面向主流中心化交易所（**Binance、OKX、Upbit、Gate.io、Bybit、Bitget**）构建的全栈 AI 量化交易、多层级风控、仓位定期回放复盘与策略自我进化管理平台。

## 技术栈架构

- **前端管理控制台**: Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS + Recharts
- **后端量化与AI中枢**: Golang 1.26 (`pgx/v5`, `gorilla/websocket`, `golang-jwt/jwt/v5`, 标准库高并发调度器)
- **持久化数据库**: PostgreSQL 16 (`pgcrypto`、JSONB 策略参数版本库、时间序列净值快照、经验记忆向量/规则库)
- **一键容器化编排**: Docker & Docker Compose (`postgres` + `backend` + `frontend` 全健康检查联动)

---

## 核心功能矩阵

1. **六大主流中心化交易所原生适配 (`internal/exchange/`)**
   - **Binance**: Spot & USDⓈ-M 永续合约，`HMAC-SHA256` (`X-MBX-APIKEY`) 签名与测试网切换
   - **OKX**: V5 统一交易账户，`HMAC-SHA256 Base64` + `OK-ACCESS-PASSPHRASE` 及 `x-simulated-trading` 模拟盘支持
   - **Upbit**: OpenAPI 现货市场，`JWT HS256` + `SHA-512 query_hash` 签名鉴权
   - **Gate.io**: APIv4 现货与永续，`SHA-512 BodyHash` + `HMAC-SHA512` 签名
   - **Bybit**: UTA V5 统一账户，`X-BAPI-SIGN HMAC-SHA256` 签名与测试网支持
   - **Bitget**: V2 混合合约账户，`HMAC-SHA256 Base64` + `ACCESS-PASSPHRASE` 及 `paptrading` 模拟交易支持
   - 内置 **Paper 实时盘口模拟撮合引擎** 与 **实盘/测试网路由切换**，开箱即用安全验证策略。

2. **全方位管理后台 (Next.js Admin Console)**
   - **整体概览 (`/`)**: 总净值、收益率、已实现/未实现盈亏、胜率、夏普比率、最大回撤、净值曲线、六大交易所席位矩阵、多交易所实时 K 线与技术指标监控（EMA9/21/50、RSI14、MACD、Bollinger Bands、ATR%）。
   - **仓位与交易执行台 (`/positions`)**: 跨交易所持仓实时盯市、MFE/MAE 最大顺逆向波动追踪、在线修改止损/止盈/移动止损、一键市价平仓、事前风控校验手动委托工单、单笔仓位 AI 回放按钮。
   - **交易历史记录 (`/trades`)**: 按交易所/账户/交易对筛选成交台账、手续费、滑点 (bps)、已实现盈亏归因及一键导出 CSV。
   - **盈亏归因分析 (`/pnl`)**: 每日已实现盈亏柱状图、六大交易所盈亏对比、多空方向胜率与数学期望、策略维度与账户维度收益拆解。
   - **帐号管理 (`/accounts`)**: 六大交易所资金账户（Spot / Futures / Unified，Paper / Testnet / Live 模式切换）与管理后台操作员帐号权限管理。
   - **交易所 API Key 管理 (`/api-keys`)**: `AES-256-GCM` 静态密封加密存储、脱敏展示、IP 白名单、权限范围管理及一键真实签名连通性测试。
   - **帐号风控管理 (`/risk`)**: 最大杠杆压降、单笔保证金/名义价值上限、总敞口控制、单日亏损熔断、最大净值回撤熔断、连亏冷却期、黑白名单、单账户或全局**一键紧急熔断清仓 (Kill Switch)** 及风控拦截审计日志。

3. **AI 量化决策 · 定期仓位回放 · 持续自我学习进化闭环 (`internal/ai/` & `/ai-lab` & `/strategies`)**
   - **多模型接入**: 支持接入 OpenAI、DeepSeek、Anthropic Claude、Google Gemini、本地 Ollama/vLLM，同时内置零外部依赖的 **Prism Quant-AI 多因子+记忆增强集成引擎**。
   - **记忆增强决策**: 每次 AI 决策自动检索匹配当前 `(交易所, 交易对, 市场状态)` 的高分自我学习经验规则 (`learning_memories`)，动态修正开仓置信度门槛、杠杆上限与 ATR 止盈止损乘数。
   - **定期仓位与策略回放 (`ReplayEngine`)**: 后台定时任务及手动触发器自动扫描新平仓头寸，复盘入场信号、持仓期间 MFE/MAE 极值路径、利润回吐或扫损根因，输出结构化评分（执行/择时/风控）、反事实推演与参数优化提案。
   - **持续自我学习与版本演进 (`EvolutionEngine`)**:
     - 根据新平仓盈亏结果对曾引用的经验规则执行**闭环强化学习更新**（胜率提升自动晋升为 `high_priority`，持续失效自动降权淘汰为 `deprecated`）。
     - 从回放报告提炼新经验写入记忆库，并在开启 `Auto-Evolve` 时自动升级策略参数版本（`v1 -> v2 -> v3`），完整保留每次进化的参数 Diff 与触发复盘记录。

---

## 快速部署启动 (Docker Compose)

```bash
# 1. 复制环境变量配置（可选自定义密钥或外部大模型 API Key）
cp .env.example .env

# 2. 一键构建并启动 PostgreSQL + Golang 后端 + Next.js 前端
docker compose up -d --build

# 3. 查看服务运行状态
docker compose ps
```

启动完成后访问：
- **量化管理后台 (Next.js)**: `http://localhost:3000`
- **默认管理员帐号**: `admin` / `prism2026!`
- **后端健康检查接口**: `http://localhost:8080/api/v1/health`
