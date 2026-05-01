# RX-Trail — National Negotiated Drug Breakpoint Clue Trail

> Step-by-step investigation of the national negotiated drug "catalog-inventory-prescription-dispensing" breakage chain through a puzzle clue trail format

## Overview

National Negotiated Drugs (国家医保谈判药品) face persistent challenges in hospital adoption and clinical availability. When a negotiated drug cannot be properly dispensed within a hospital, the cause could be: an outdated catalog, pharmacy procurement not initiated, clinicians not prescribing, or pharmacy not dispensing… Any single broken link prevents patients from receiving their medication.

**RX-Trail** is a CLI/TUI tool that guides users through a **step-by-step investigation** of the breakage chain in national negotiated drug delivery. Each step reveals a clue card showing the current status and issues at that link, ultimately generating a transferable breakpoint localization letter to help hospital IT departments, insurance offices, and pharmacy departments quickly identify and resolve issues.

## Core Features

| Stage | Clue Card | Detection Content |
|-------|-----------|-------------------|
| 🧾 Chain 1 | Catalog Status | Whether the drug is in the insurance catalog, dual-channel designation, version currency |
| 📦 Chain 2 | Inventory Status | Warehouse stock, expiry dates, in-transit items, shortage type |
| 📋 Chain 3 | Prescription Pipeline | Recent prescription volume, prescribing department distribution, external dispensing ratio |
| 💊 Chain 4 | Dispensing Closure | Dispensing status, pickup delays, reasons for non-pickup |

## Tech Stack

- **Runtime**: Node.js 18+
- **Language**: TypeScript (strict mode)
- **Dependencies**: commander (CLI parsing), chalk (terminal colors)
- **Architecture**: Rule engine → clue chain assembly → TUI interaction → document output
- **LLM Bridge** (optional): Supports OpenAI/Anthropic API for generating business semantic explanations; falls back to rule-based templates

## Installation

```bash
# Clone and enter the project directory
cd rx-trail

# Install dependencies
npm install

# Build
npm run build
```

## Usage

```bash
# Interactive mode - step-by-step investigation for a drug
node dist/cli/index.js --drug-code XC01AB01

# Specify a preset scenario (for demo/testing)
node dist/cli/index.js --drug-code XC01AB01 --scenario inventory-shortage

# Output as JSON (for consumption by other systems)
node dist/cli/index.js --drug-code XC01AB01 --output-format json --pretty

# Output as Markdown letter and save to file
node dist/cli/index.js --drug-code XC01AB01 --output-format md --out-file report.md

# Disable LLM assistance (pure rule-based mode)
node dist/cli/index.js --drug-code XC01AB01 --no-llm
```

### Preset Scenarios

| Scenario ID | Description |
|-------------|-------------|
| `normal` | Normal chain — all links pass |
| `missing-catalog` | Catalog missing — drug not in insurance catalog |
| `inventory-shortage` | Insufficient inventory — pharmacy out of stock |
| `no-prescription` | Zero prescriptions — no clinical prescribing |
| `dispense-broken` | Dispensing broken — prescribed but not picked up |
| `compound` | Compound breakpoints — multiple simultaneous failures |

## Breakpoint Severity Classification

| Level | Marker | Description |
|-------|--------|-------------|
| 🔴 Critical | Patient already affected | Drug unavailable, treatment disrupted |
| 🟠 Major | Process broken | A complete link is non-functional |
| 🟡 Minor | Efficiency issue | Process works but is inefficient |
| 🔵 Info | Observation | Potential risk, recommended monitoring |

## Project Structure

```
rx-trail/
├── src/
│   ├── cli/          # CLI entry + TUI interaction
│   ├── data/         # Mock data generators
│   ├── engine/       # Rule engine (4-step detection + chaining + analysis)
│   ├── render/       # Clue card rendering + document templates
│   ├── llm/          # LLM bridge (optional) + fallback templates
│   └── types/        # TypeScript type definitions
├── tests/            # Unit tests + integration tests
├── package.json
├── tsconfig.json
└── README.md
```

## Development

```bash
# Watch mode
npm run dev

# Run tests
npm test

# Type check
npm run lint
```

## License

MIT

---

## Support the Author

If you find this project helpful, feel free to buy me a coffee! ☕

![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| Chain | Address |
|-------|---------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
