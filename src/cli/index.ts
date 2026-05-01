#!/usr/bin/env node

import { Command } from 'commander';
import chalk from 'chalk';
import { generateDirectory } from '../data/directory-generator.js';
import { generateInventory } from '../data/inventory-generator.js';
import { generatePrescriptions } from '../data/prescription-generator.js';
import { generateDispense } from '../data/dispense-generator.js';
import { ChainRunner, ChainContext } from '../engine/chain-runner.js';
import { analyzeBreakpoints } from '../engine/breakpoint-analyzer.js';
import { mapResponsibility, formatResponsibilityMatrix } from '../engine/responsibility-mapper.js';
import { ChainResult, BreakpointSummary } from '../types/index.js';
import {
  validateDrugCode,
  validateScenario,
  validateOutputFormat,
  validateDataSources,
  formatAvailableDrugCodes,
  formatValidationResult,
} from './validation.js';
import { formatAsJson } from './json-output.js';
import { HistoryManager, HistoryRecord, HistoryFilters } from '../data/history-manager.js';

const program = new Command();

program
  .name('rx-trail')
  .description('国谈药断点线索牌 — 分步排查目录-库存-处方-发药断裂链')
  .version('1.0.0');

program
  .requiredOption('--drug-code <code>', '药品医保编码（如 GTY001001）')
  .option('--scenario <id>', '预设场景ID: mixed / all-active / all-empty / all-in-hospital / directory-missing / out-of-stock / no-prescription / not-picked-up / chain-break', 'mixed')
  .option('--output <format>', '输出格式: md / json / txt', 'txt')
  .option('--no-llm', '关闭LLM辅助，降级为纯规则文案')
  .option('--no-color', '纯文本输出，不含ANSI颜色码')
  .option('--pretty', 'JSON输出格式化缩进')
  .option('--out-file <path>', '将输出写入文件（不指定时输出到控制台）')
  .option('--history', '查看指定药品的历史检测记录（不执行检测）')
  .option('--history-dir <path>', '历史存档目录（默认 ./data/history）', './data/history');

program.on('--help', () => {
  console.log('');
  console.log('使用示例:');
  console.log('  $ rx-trail --drug-code GTY001001');
  console.log('  $ rx-trail --drug-code GTY001004 --scenario out-of-stock --output json');
  console.log('  $ rx-trail --drug-code GTY002001 --scenario chain-break --output md --out-file report.md');
  console.log('  $ rx-trail --drug-code GTY003001 --no-llm');
  console.log('  $ rx-trail --drug-code GTY001001 --history');
  console.log('  $ rx-trail --drug-code GTY001001 --history --history-dir ./my-history');
  console.log('');
  console.log('预设场景:');
  console.log('  mixed               混合场景（默认）');
  console.log('  all-active          所有药品正常');
  console.log('  all-empty           处方为空');
  console.log('  all-in-hospital     仅院内处方');
  console.log('  directory-missing   目录缺失');
  console.log('  out-of-stock        库存不足');
  console.log('  no-prescription     处方未开');
  console.log('  not-picked-up       发药未取');
  console.log('  chain-break         复合断点');
});

/** 生成全部模拟数据 */
function generateMockData(scenario: string) {
  const directory = generateDirectory();
  const inventory = generateInventory(directory);
  const prescriptions = generatePrescriptions(inventory, scenario as any);
  const { records: dispenses } = generateDispense(prescriptions, scenario);
  return { directory, inventory, prescriptions, dispenses };
}

/** 构建链式串联上下文 */
function buildChainContext(drugCode: string, scenario: string): ChainContext {
  const data = generateMockData(scenario);
  const drug = data.directory.find((d) => d.drugCode === drugCode);
  if (!drug) {
    console.error(chalk.red(`✗ 药品编码 ${drugCode} 不在目录中`));
    console.error(chalk.gray(`  可用编码: ${data.directory.map((d) => d.drugCode).join(', ')}`));
    process.exit(1);
  }
  return {
    drugCode,
    directory: data.directory,
    inventory: data.inventory,
    prescriptions: data.prescriptions,
    dispenses: data.dispenses,
    referenceDate: new Date('2026-05-01'),
  };
}

/** 执行完整检测链 */
function runFullChain(context: ChainContext): {
  chainResult: ChainResult;
  summary: BreakpointSummary;
} {
  const runner = new ChainRunner(context);
  const chainResult = runner.run();
  const summary = analyzeBreakpoints(chainResult);
  return { chainResult, summary };
}

/** 格式化为 Markdown 报告 */
function formatAsMd(chainResult: ChainResult, summary: BreakpointSummary): string {
  const lines: string[] = [];
  const drugCode = chainResult.drugCode;
  const now = new Date().toISOString().slice(0, 10);

  lines.push(`# 国谈药断点定位函`);
  lines.push(``);
  lines.push(`**药品编码**: ${drugCode}`);
  lines.push(`**检测日期**: ${now}`);
  lines.push(`**检测耗时**: ${chainResult.durationMs}ms`);
  lines.push(``);
  lines.push(`## 断点全景`);
  lines.push(``);
  lines.push(`| 环节 | 状态 | 断点数 |`);
  lines.push(`|------|------|--------|`);

  const stageNames: Record<string, string> = {
    directory: '目录状态',
    inventory: '库存状态',
    prescription: '处方状态',
    dispense: '发药闭环',
  };

  for (const step of chainResult.steps) {
    const count = step.breakpoints.length;
    const status = count === 0 ? '✓ 通过' : count > 2 ? '✗ 断裂' : '⚠ 观察';
    lines.push(`| ${stageNames[step.stage] || step.stage} | ${status} | ${count} |`);
  }

  lines.push(``);
  lines.push(`## 严重性分布`);
  lines.push(``);
  lines.push(`- **Critical（严重）**: ${summary.bySeverity.critical}`);
  lines.push(`- **Major（一般）**: ${summary.bySeverity.major}`);
  lines.push(`- **Minor（轻微）**: ${summary.bySeverity.minor}`);
  lines.push(`- **Info（提示）**: ${summary.bySeverity.info}`);
  lines.push(`- **合计**: ${summary.totalBreakpoints}`);
  lines.push(``);

  if (summary.priorityBreakpoints.length > 0) {
    lines.push(`## 优先级断点`);
    lines.push(``);
    lines.push(`| 严重性 | 环节 | 描述 | 责任科室 | 建议动作 |`);
    lines.push(`|--------|------|------|----------|----------|`);
    for (const bp of summary.priorityBreakpoints) {
      const sevLabel = bp.severity === 'critical' ? '严重' : bp.severity === 'major' ? '一般' : bp.severity === 'minor' ? '轻微' : '提示';
      const stageLabel = stageNames[bp.stage] || bp.stage;
      lines.push(`| ${sevLabel} | ${stageLabel} | ${bp.description} | ${bp.responsibleDepartment} | ${bp.suggestedAction} |`);
    }
    lines.push(``);
  }

  lines.push(`## 责任科室矩阵`);
  lines.push(``);
  const respMap = mapResponsibility(chainResult.allBreakpoints);
  for (const item of respMap.items) {
    lines.push(`### ${item.department}（${item.breakpoints.length} 个断点）`);
    lines.push(``);
    for (const bp of item.breakpoints) {
      const sevLabel = bp.severity === 'critical' ? '严重' : bp.severity === 'major' ? '一般' : bp.severity === 'minor' ? '轻微' : '提示';
      lines.push(`- [${sevLabel}] ${bp.description}`);
    }
    if (item.suggestedActions.length > 0) {
      lines.push(``);
      lines.push(`  **建议动作**:`);
      for (const action of item.suggestedActions) {
        lines.push(`  - ${action}`);
      }
    }
    lines.push(``);
  }

  return lines.join('\n');
}

/** 格式化为文本（终端友好） */
function formatAsTxt(chainResult: ChainResult, summary: BreakpointSummary): string {
  const lines: string[] = [];
  const SEP = '='.repeat(56);

  lines.push(SEP);
  lines.push(`  国谈药断点线索牌 - 检测报告`);
  lines.push(SEP);
  lines.push(`  药品编码: ${chainResult.drugCode}`);
  lines.push(`  检测耗时: ${chainResult.durationMs}ms`);
  lines.push(SEP);

  // 各环节状态
  lines.push(`  【断点全景】`);
  const stageNames: Record<string, string> = {
    directory: '目录状态',
    inventory: '库存状态',
    prescription: '处方状态',
    dispense: '发药闭环',
  };
  for (const step of chainResult.steps) {
    const count = step.breakpoints.length;
    const icon = count === 0 ? '✓' : count > 2 ? '✗' : '△';
    lines.push(`    ${icon} ${stageNames[step.stage] || step.stage}: ${count} 个断点`);
  }
  lines.push('');

  // 严重性分布
  lines.push(`  【严重性分布】`);
  lines.push(`    Critical: ${summary.bySeverity.critical}`);
  lines.push(`    Major:    ${summary.bySeverity.major}`);
  lines.push(`    Minor:    ${summary.bySeverity.minor}`);
  lines.push(`    Info:     ${summary.bySeverity.info}`);
  lines.push(`    合计:     ${summary.totalBreakpoints}`);
  lines.push('');

  // 优先级断点
  if (summary.priorityBreakpoints.length > 0) {
    lines.push(`  【优先级断点 Top3】`);
    const top3 = summary.priorityBreakpoints.slice(0, 3);
    for (const bp of top3) {
      const stageLabel = stageNames[bp.stage] || bp.stage;
      lines.push(`    [${bp.severity.toUpperCase()}] [${stageLabel}] ${bp.description}`);
      lines.push(`     → ${bp.responsibleDepartment}: ${bp.suggestedAction}`);
    }
    lines.push('');
  }

  // 责任矩阵
  const respMap = mapResponsibility(chainResult.allBreakpoints);
  lines.push(formatResponsibilityMatrix(respMap));

  return lines.join('\n');
}

/** 根据检测结果构建各环节状态映射 */
function buildStageStatus(chainResult: ChainResult): Record<string, 'pass' | 'warn' | 'fail'> {
  const status: Record<string, 'pass' | 'warn' | 'fail'> = {};
  const stageNames: Record<string, string> = {
    directory: '目录状态',
    inventory: '库存状态',
    prescription: '处方状态',
    dispense: '发药闭环',
  };
  for (const step of chainResult.steps) {
    const name = stageNames[step.stage] || step.stage;
    const count = step.breakpoints.length;
    const hasCritical = step.breakpoints.some((bp) => bp.severity === 'critical');
    if (count === 0) {
      status[name] = 'pass';
    } else if (hasCritical) {
      status[name] = 'fail';
    } else {
      status[name] = 'warn';
    }
  }
  return status;
}

async function main() {
  program.parse(process.argv);

  const options = program.opts();
  const drugCode: string = options.drugCode;
  const scenario: string = options.scenario || 'mixed';
  const outputFormat: string = options.output || 'txt';
  const noLlm: boolean = options.llm === false;
  const noColor: boolean = options.color === false;
  const pretty: boolean = options.pretty || false;
  const outFile: string | undefined = options.outFile;
  const showHistory: boolean = options.history || false;
  const historyDir: string = options.historyDir || './data/history';

  // --no-color 模式下禁用 chalk
  if (noColor) {
    chalk.level = 0;
  }

  // === 药品编码验证 ===
  const codeValidation = validateDrugCode(drugCode);
  if (!codeValidation.valid) {
    console.error(chalk.red(`✗ ${codeValidation.error}`));
    if (codeValidation.suggestion) {
      console.error(chalk.yellow(`  ${codeValidation.suggestion}`));
    }
    process.exit(1);
  }

  // === 场景ID验证 ===
  const scenarioValidation = validateScenario(scenario);
  if (!scenarioValidation.valid) {
    console.error(chalk.red(`✗ ${scenarioValidation.error}`));
    if (scenarioValidation.suggestion) {
      console.error(chalk.yellow(`  ${scenarioValidation.suggestion}`));
    }
    process.exit(1);
  }

  // === 输出格式验证 ===
  const formatValidation = validateOutputFormat(outputFormat);
  if (!formatValidation.valid) {
    console.error(chalk.red(`✗ ${formatValidation.error}`));
    if (formatValidation.suggestion) {
      console.error(chalk.yellow(`  ${formatValidation.suggestion}`));
    }
    process.exit(1);
  }
  const normalizedFormat = formatValidation.normalizedFormat || outputFormat;

  // === 历史记录查看模式 ===
  if (showHistory) {
    const history = new HistoryManager(historyDir);
    const result = await history.queryHistory({ drugCode, limit: 50 });
    if (result.records.length === 0) {
      console.log(chalk.yellow(`ℹ 药品 ${drugCode} 暂无历史检测记录`));
      return;
    }
    console.log(chalk.bold(`\n  📋 药品 ${drugCode} 检测历史（共 ${result.total} 条）\n`));
    console.log(chalk.gray(`  ${'='.repeat(64)}`));
    for (const rec of result.records) {
      const date = rec.detectedAt.slice(0, 19).replace('T', ' ');
      const crit = rec.bySeverity.critical;
      const total = rec.totalBreakpoints;
      const statusColor = crit > 0 ? chalk.red : total > 0 ? chalk.yellow : chalk.green;
      const icon = crit > 0 ? '✗' : total > 0 ? '△' : '✓';
      const stageInfo = rec.stageStatus
        ? ` [${Object.values(rec.stageStatus).map((s) => (s === 'pass' ? '✓' : s === 'fail' ? '✗' : '△')).join(' ')}]`
        : '';
      console.log(
        `  ${statusColor(icon)} ${chalk.gray(date)} ${chalk.cyan(rec.scenario.padEnd(20))}` +
        ` 断点 ${String(total).padStart(2)}${crit > 0 ? chalk.red(` 严重 ${crit}`) : ''}${stageInfo}`,
      );
    }
    console.log(chalk.gray(`  ${'='.repeat(64)}`));
    console.log(chalk.gray(`  存档目录: ${historyDir}\n`));
    return;
  }

  const context = buildChainContext(drugCode, scenario);

  // === 数据完整性验证（仅警告，不阻止执行） ===
  const dataValidation = validateDataSources(
    context.directory,
    context.inventory,
    context.prescriptions,
    context.dispenses,
  );
  if (!dataValidation.valid || dataValidation.warnings.length > 0) {
    const validationMsg = formatValidationResult(dataValidation);
    if (validationMsg) {
      console.error(chalk.yellow(validationMsg));
      console.error('');
    }
  }

  // 运行检测链
  const { chainResult, summary } = runFullChain(context);

  // === 自动保存历史记录 ===
  try {
    const history = new HistoryManager(historyDir);
    const drugName =
      (chainResult.steps[0] as any)?.drugName || drugCode;
    const record: HistoryRecord = {
      drugCode,
      drugName,
      detectedAt: new Date().toISOString(),
      durationMs: chainResult.durationMs,
      totalBreakpoints: summary.totalBreakpoints,
      bySeverity: { ...summary.bySeverity } as HistoryRecord['bySeverity'],
      byDepartment: { ...summary.byDepartment },
      scenario,
      hasCritical: summary.bySeverity.critical > 0,
      stageStatus: buildStageStatus(chainResult),
    };
    await history.saveRecord(record);
  } catch {
    // 历史存档失败不影响主流程
  }

  // 根据输出格式生成内容
  let output: string;
  switch (normalizedFormat) {
    case 'md':
      output = formatAsMd(chainResult, summary);
      break;
    case 'json':
      output = formatAsJson(chainResult, summary, pretty);
      break;
    case 'txt':
    default:
      output = formatAsTxt(chainResult, summary);
      break;
  }

  // 输出到文件或控制台
  if (outFile) {
    const fs = await import('fs/promises');
    await fs.writeFile(outFile, output, 'utf-8');
    console.log(chalk.green(`✓ 结果已写入 ${outFile}`));
  } else {
    console.log(output);
  }

  // 非零退出码表示有Critical断点
  if (summary.bySeverity.critical > 0) {
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(chalk.red(`[rx-trail 错误] ${err.message}`));
  process.exit(1);
});
