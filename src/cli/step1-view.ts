import chalk from 'chalk';
import type { ChainStepResult } from '../engine/chain-runner.js';
import type { DirectoryCheckResult } from '../types/index.js';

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

/** 在终端宽度上画一条横线 */
function line(char = H): string {
  return char.repeat(CONTENT_WIDTH);
}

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

/**
 * 渲染线索卡 #1 — 目录状态
 *
 * 接收 ChainRunner 的步骤 1 检测结果，渲染为带有 ASCII
 * 边框的终端交互线索卡，断点信息用颜色编码标注。
 */
export function renderStep1View(result: ChainStepResult): void {
  const dir = result.result as DirectoryCheckResult;

  const lines: string[] = [];

  // ── 顶边框 ──
  lines.push(`${TL}${H.repeat(CONTENT_WIDTH)}${TR}`);

  // ── 标题 ──
  const title = chalk.bold.white('线索卡 #1 — 目录状态');
  lines.push(row(title));
  lines.push(`${LT}${H.repeat(CONTENT_WIDTH)}${RT}`);

  // ── 药品基本信息 ──
  lines.push(row(chalk.cyan('【基本信息】')));
  lines.push(row(`${chalk.bold('药品名称')}: ${dir.drugName}`));
  lines.push(row(`  ${chalk.bold('编码')}: ${dir.drugCode}`));
  lines.push(emptyRow());

  // ── 目录状态 ──
  lines.push(row(chalk.cyan('【目录检测】')));

  // 在目录检测
  if (dir.inDirectory) {
    lines.push(row(`${OK} ${chalk.green('目录状态: 在目录中')}`));
  } else {
    lines.push(row(`${FAIL} ${chalk.red('目录状态: 未在目录中')}`));
  }

  // 双通道检测
  if (dir.dualChannel) {
    lines.push(row(`${OK} ${chalk.green('双通道: 已标注，患者可外配购药')}`));
  } else if (dir.inDirectory) {
    lines.push(row(`${WARN} ${chalk.yellow('双通道: 未标注，外配可能受限')}`));
  }

  // 目录有效性
  if (dir.validCatalog) {
    lines.push(row(`${OK} ${chalk.green('目录版本: 最新有效')} (${dir.catalogVersion})`));
  } else if (dir.inDirectory) {
    lines.push(row(`${FAIL} ${chalk.red('目录版本: 已过期或非最新')} (${dir.catalogVersion})`));
  }

  lines.push(emptyRow());

  // ── 断点详情 ──
  if (dir.breakpoints.length > 0) {
    lines.push(row(chalk.red('【发现断点】')));
    for (const bp of dir.breakpoints) {
      const sevColor =
        bp.severity === 'critical'
          ? chalk.red
          : bp.severity === 'major'
            ? chalk.yellow
            : bp.severity === 'minor'
              ? chalk.yellow
              : chalk.blue;
      lines.push(row(sevColor(`${FAIL} [${bp.severity.toUpperCase()}] ${bp.description}`)));
      lines.push(row(chalk.gray(`   ↳ 责任科室: ${bp.responsibleDepartment}`)));
      lines.push(row(chalk.gray(`   ↳ 建议: ${bp.suggestedAction}`)));
      lines.push(emptyRow());
    }
  }

  // ── 线索提示 ──
  lines.push(row(chalk.magenta('【线索提示】')));

  if (dir.breakpoints.length === 0) {
    lines.push(row(`${OK} 目录环节无断点，可进入下一步排查库存状态。`));
  } else {
    const criticalCount = dir.breakpoints.filter((b) => b.severity === 'critical').length;
    const majorCount = dir.breakpoints.filter((b) => b.severity === 'major').length;

    if (criticalCount > 0) {
      lines.push(row(chalk.red(`⚠ 发现 ${criticalCount} 个严重断点，建议优先处理后再排查库存。`)));
    } else if (majorCount > 0) {
      lines.push(row(chalk.yellow(`△ 发现 ${majorCount} 个一般断点，可在排查全部环节后统一处理。`)));
    } else {
      lines.push(row(chalk.yellow(`△ 存在轻微提示项，不影响流程但建议关注。`)));
    }
  }

  // ── 底部操作提示 ──
  lines.push(`${BL}${H.repeat(CONTENT_WIDTH)}${BR}`);

  // 统一输出
  console.log(lines.join('\n'));
}

/**
 * 渲染步骤底部的按键提示（与 TUI 的 renderStepHint 互补，
 * 此函数仅针对步骤1的上下文给出具体建议）
 */
export function renderStep1Hint(): void {
  console.log('');
  console.log(chalk.gray('  ── 回车继续 → 查看库存状态 │ B 回退 │ Q 退出'));
}
