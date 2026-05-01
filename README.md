# RX-Trail — 国谈药断点线索牌

> 通过谜题线索链形式分步排查国谈药「目录-库存-处方-发药」断裂链

## 概述

国谈药（国家医保谈判药品）进院难、落地难是长期痛点。当一个国谈药在院内无法正常使用时，可能是目录未更新、药库未采购、临床未开方、药房未发药……任何一个环节断裂都会导致患者无法用药。

**RX-Trail** 是一款 CLI/TUI 工具，以「线索链」形式引导用户**逐步排查**国谈药落地断裂环节。每步输出一张线索卡，揭示当前环节的状态与问题，最终输出可流转盖章的断点定位函，帮助医院信息科/医保办/药剂科快速定位问题并推动解决。

## 核心功能

| 环节 | 线索卡 | 检测内容 |
|------|--------|----------|
| 🧾 第1环 | 目录状态 | 药品是否在医保目录、双通道标识、版本是否最新 |
| 📦 第2环 | 库存状态 | 药库库存、效期、在途、缺货类型 |
| 📋 第3环 | 处方链路 | 近期处方量、开方科室分布、外配比例 |
| 💊 第4环 | 发药闭环 | 发药状态、取药延迟、未取药原因 |

## 技术栈

- **运行环境**: Node.js 18+
- **语言**: TypeScript（严格模式）
- **依赖**: commander（CLI 解析）、chalk（终端颜色）
- **架构**: 规则引擎 → 线索链串联 → TUI 交互 → 函件输出
- **LLM 桥接**（可选）: 支持 OpenAI/Anthropic API 辅助生成业务语义说明，降级时使用规则模板兜底

## 安装

```bash
# 克隆后进入项目目录
cd rx-trail

# 安装依赖
npm install

# 构建
npm run build
```

## 使用

```bash
# 交互模式 - 分步排查某药品
node dist/cli/index.js --drug-code XC01AB01

# 指定预设场景（用于演示/测试）
node dist/cli/index.js --drug-code XC01AB01 --scenario inventory-shortage

# 输出为 JSON（供其他系统消费）
node dist/cli/index.js --drug-code XC01AB01 --output-format json --pretty

# 输出为 Markdown 函件并保存到文件
node dist/cli/index.js --drug-code XC01AB01 --output-format md --out-file report.md

# 关闭 LLM 辅助（纯规则模式）
node dist/cli/index.js --drug-code XC01AB01 --no-llm
```

### 预设场景

| 场景 ID | 说明 |
|---------|------|
| `normal` | 正常链路，所有环节通过 |
| `missing-catalog` | 目录缺失 — 药品未在医保目录中 |
| `inventory-shortage` | 库存不足 — 药库缺货 |
| `no-prescription` | 处方空白 — 临床未开方 |
| `dispense-broken` | 发药断裂 — 已开方未取药 |
| `compound` | 复合断点 — 多处同时断裂 |

## 断点严重性分级

| 级别 | 标记 | 说明 |
|------|------|------|
| 🔴 Critical | 患者已受影响 | 药品无法获取，治疗受阻 |
| 🟠 Major | 流程断裂 | 某环节完全不通 |
| 🟡 Minor | 效率问题 | 流程通但效率低下 |
| 🔵 Info | 观察项 | 潜在风险，建议关注 |

## 项目结构

```
rx-trail/
├── src/
│   ├── cli/          # CLI 入口 + TUI 交互
│   ├── data/         # 模拟数据生成器
│   ├── engine/       # 规则引擎（4步检测 + 链式串联 + 分析）
│   ├── render/       # 线索卡渲染 + 函件模板
│   ├── llm/          # LLM 桥接（可选）+ 降级模板
│   └── types/        # TypeScript 类型定义
├── tests/            # 单元测试 + 集成测试
├── package.json
├── tsconfig.json
└── README.md
```

## 开发

```bash
# 监听模式
npm run dev

# 运行测试
npm test

# 类型检查
npm run lint
```

## License

MIT

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
