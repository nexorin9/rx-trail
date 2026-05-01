import chalk from 'chalk';
import type { ChainResult, BreakpointSummary, Severity } from '../types/index.js';
import { mapResponsibility, formatResponsibilityMatrix } from '../engine/responsibility-mapper.js';

// ── 边框字符 ──
const H = '─';
const V = '│';
const TL = '┌';
const TR = '┐';
const BL = '└';
const BR = '┘';
const LT = '├';
const RT = '┤';

/** 卡片内容宽度（不含左右边框） */
const CONTENT_WIDTH = 49;

/** 带左右边框的文本行 */
function row(text: string, padSide: 'left' | 'right' = 'left'): string {
  const padded =
    padSide === 'left' ? `  ${text}` : `${text}  `;
  const remaining = CONTENT_WIDTH - padded.length;
  if (remaining <= 0) return `${V} ${padded.slice(0, CONTENT_WIDTH - 1)} ${V}`;
  return `${V}${padded}${' '.repeat(remaining)}${V}`;
}

/** 空行（带边框） */
function emptyRow(): string {
  return `${V}${' '.repeat(CONTENT_WIDTH)}${V}`;
}

// ── 状态标记 ──
const OK = chalk.green('✓');
const WARN = chalk.yellow('△');
const FAIL = chalk.red('✗');

/** 环节中文名 */
const STAGE_LABELS: Record<string, string> = {
  directory: '目录状态',
  inventory: '库存状态',
  prescription: '处方状态',
  dispense: '发药闭环',
};

/** 根据断点数返回状态标记 */
function stageStatusIconPlain(count: number): string {
  if (count === 0) return '✓';
  if (count > 2) return '✗';
  return '△';
}

/** 严重性中文短标签 */
function severityLabel(severity: Severity): string {
  switch (severity) {
    case 'critical': return '严重';
    case 'major': return '一般';
    case 'minor': return '轻微';
    case 'info': return '提示';
  }
}

/**
 * 渲染断点全景汇总屏。
 *
 * 显示内容：
 * 1. 4 个环节的状态标记（✓通过/✗断裂/⚠观察）及断点数量
 * 2. 严重性分布统计
 * 3. 按严重性排序的 Top3 断点
 * 4. 责任科室矩阵（哪个科室需要做什么）
 * 5. 底部提供操作选择
 */
export function renderSummaryView(
  chainResult: ChainResult,
  summary: BreakpointSummary,
): void {
  const lines: string[] = [];

  // ── 顶边框 ──
  lines.push(`${TL}${H.repeat(CONTENT_WIDTH)}${TR}`);

  // ── 标题 ──
  const title = chalk.bold.white('断点全景汇总');
  lines.push(row(title));
  lines.push(`${LT}${H.repeat(CONTENT_WIDTH)}${RT}`);

  // ── 药品信息 ──
  lines.push(row(chalk.cyan('【信息总览】')));
  lines.push(row(`${chalk.bold('药品编码')}: ${chainResult.drugCode}`));
  lines.push(row(`${chalk.bold('检测耗时')}: ${chainResult.durationMs}ms`));
  const totalStr = summary.totalBreakpoints > 0
    ? chalk.yellow(String(summary.totalBreakpoints))
    : chalk.green('0（无断点）');
  lines.push(row(`${chalk.bold('断点总数')}: ${totalStr}`));
  lines.push(emptyRow());

  // ── 断点全景图 ──
  lines.push(row(chalk.cyan('【断点全景】')));

  for (const step of chainResult.steps) {
    const count = step.breakpoints.length;
    const stageName = STAGE_LABELS[step.stage] || step.stage;

    if (count === 0) {
      lines.push(row(`${OK} ${chalk.green(stageName)}: ${chalk.green('通过')}`));
    } else if (count > 2) {
      lines.push(row(`${FAIL} ${chalk.red(stageName)}: ${chalk.red(`${count} 个断点`)}`));
    } else {
      lines.push(row(`${WARN} ${chalk.yellow(stageName)}: ${chalk.yellow(`${count} 个断点`)}`));
    }
  }

  lines.push(emptyRow());

  // ── 严重性分布 ──
  lines.push(row(chalk.cyan('【严重性分布】')));

  const severityKeys: { key: Severity; label: string }[] = [
    { key: 'critical', label: 'Critical 严重' },
    { key: 'major', label: 'Major 一般' },
    { key: 'minor', label: 'Minor 轻微' },
    { key: 'info', label: 'Info 提示' },
  ];

  for (const def of severityKeys) {
    const count = summary.bySeverity[def.key];
    const icon = count > 0 ? chalk.red('■') : chalk.gray('·');
    const countStr = count > 0 ? chalk.yellow(String(count)) : chalk.gray('0');
    lines.push(row(`${icon} ${def.label}: ${countStr}`));
  }

  // 合计
  const totalColor = summary.totalBreakpoints > 0 ? chalk.yellow : chalk.green;
  lines.push(row(`${chalk.bold('合计')}: ${totalColor(String(summary.totalBreakpoints))}`));

  lines.push(emptyRow());

  // ── 优先级断点 Top3 ──
  if (summary.priorityBreakpoints.length > 0) {
    lines.push(row(chalk.cyan('【优先级断点 Top3】')));

    const top3 = summary.priorityBreakpoints.slice(0, 3);
    for (const bp of top3) {
      const stageName = STAGE_LABELS[bp.stage] || bp.stage;
      const tag = severityLabel(bp.severity);

      const isCritical = bp.severity === 'critical';
      const color = isCritical ? chalk.red : bp.severity === 'major' ? chalk.yellow : chalk.blue;

      lines.push(row(color(`${FAIL} [${tag}] [${stageName}]`)));
      lines.push(row(color(`  ${bp.description}`)));
      lines.push(row(chalk.gray(`  ↳ ${bp.responsibleDepartment}: ${bp.suggestedAction}`)));
    }

    if (summary.priorityBreakpoints.length > 3) {
      lines.push(row(chalk.gray(`  ...及其他 ${summary.priorityBreakpoints.length - 3} 个断点`)));
    }

    lines.push(emptyRow());
  }

  // ── 责任科室矩阵 ──
  lines.push(row(chalk.cyan('【责任科室矩阵】')));

  const respMap = mapResponsibility(chainResult.allBreakpoints);

  if (respMap.items.length === 0) {
    lines.push(row(chalk.green(`${OK} 无断点，无需责任分配`)));
  } else {
    for (const item of respMap.items) {
      const bpCount = item.breakpoints.length;
      const cCount = item.breakpoints.filter((b) => b.severity === 'critical').length;
      const mCount = item.breakpoints.filter((b) => b.severity === 'major').length;

      // 科室行（含严重性摘要）
      const severitySummary: string[] = [];
      if (cCount > 0) severitySummary.push(chalk.red(`严重${cCount}`));
      if (mCount > 0) severitySummary.push(chalk.yellow(`一般${mCount}`));
      const summaryStr = severitySummary.length > 0
        ? ` [${severitySummary.join(', ')}]`
        : '';

      lines.push(row(chalk.bold(`📋 ${item.department}`) + chalk.gray(`（${bpCount} 个断点）${summaryStr}`)));

      for (const bp of item.breakpoints) {
        const tag = severityLabel(bp.severity);
        const isCritical = bp.severity === 'critical';
        const color = isCritical ? chalk.red : bp.severity === 'major' ? chalk.yellow : chalk.blue;

        lines.push(row(color(`  ${FAIL} [${tag}] ${bp.description}`)));
      }

      if (item.suggestedActions.length > 0) {
        for (const action of item.suggestedActions) {
          lines.push(row(chalk.gray(`  → ${action}`)));
        }
      }
    }
  }

  // ── 底部 ──
  lines.push(`${BL}${H.repeat(CONTENT_WIDTH)}${BR}`);

  console.log(lines.join('\n'));
}

/**
 * 渲染汇总屏底部的按键提示
 *
 * 提供操作选择：打印函件 / 重新检测 / 退出
 */
export function renderSummaryHint(): void {
  console.log('');
  console.log(chalk.gray('  ── 选择操作: P 打印函件 | R 重新检测 | Q 退出 | B 回退'));
}

/**
 * 渲染断点全景汇总（非交互式模式，适合 --output 直接跳转）
 *
 * 与 renderSummaryView 不同，此函数使用纯文本格式（不含 ANSI 颜色码），
 * 直接输出到 console，不带步骤间等待。
 */
export function renderSummaryNonInteractive(
  chainResult: ChainResult,
  summary: BreakpointSummary,
): void {
  const lines: string[] = [];
  const SEP = '='.repeat(56);

  lines.push(SEP);
  lines.push('  国谈药断点线索牌 - 检测报告');
  lines.push(SEP);
  lines.push(`  药品编码: ${chainResult.drugCode}`);
  lines.push(`  检测耗时: ${chainResult.durationMs}ms`);
  lines.push(SEP);

  // 各环节状态
  lines.push('  【断点全景】');
  for (const step of chainResult.steps) {
    const count = step.breakpoints.length;
    const icon = stageStatusIconPlain(count);
    const stageName = STAGE_LABELS[step.stage] || step.stage;
    lines.push(`    ${icon} ${stageName}: ${count} 个断点`);
  }
  lines.push('');

  // 严重性分布
  lines.push('  【严重性分布】');
  lines.push(`    Critical: ${summary.bySeverity.critical}`);
  lines.push(`    Major:    ${summary.bySeverity.major}`);
  lines.push(`    Minor:    ${summary.bySeverity.minor}`);
  lines.push(`    Info:     ${summary.bySeverity.info}`);
  lines.push(`    合计:     ${summary.totalBreakpoints}`);
  lines.push('');

  // 优先级断点 Top 3
  if (summary.priorityBreakpoints.length > 0) {
    lines.push('  【优先级断点 Top3】');
    const top3 = summary.priorityBreakpoints.slice(0, 3);
    for (const bp of top3) {
      const stageName = STAGE_LABELS[bp.stage] || bp.stage;
      const tag = severityLabel(bp.severity);
      lines.push(`    [${tag}] [${stageName}] ${bp.description}`);
      lines.push(`     → ${bp.responsibleDepartment}: ${bp.suggestedAction}`);
    }
    lines.push('');
  }

  // 责任矩阵
  const respMap = mapResponsibility(chainResult.allBreakpoints);
  lines.push(formatResponsibilityMatrix(respMap));

  console.log(lines.join('\n'));
}
