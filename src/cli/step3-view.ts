import chalk from 'chalk';
import type { ChainStepResult } from '../engine/chain-runner.js';
import type { PrescriptionCheckResult } from '../types/index.js';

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

/** 趋势中文映射 */
const TREND_LABELS: Record<string, string> = {
  up: '↑ 上升',
  down: '↓ 下降',
  stable: '→ 稳定',
  none: '— 无数据',
};

/** 趋势颜色 */
function trendColor(trend: string) {
  switch (trend) {
    case 'up': return chalk.green;
    case 'down': return chalk.red;
    case 'stable': return chalk.green;
    default: return chalk.gray;
  }
}

/**
 * 渲染线索卡 #3 — 处方状态
 *
 * 接收 ChainRunner 的步骤 3 检测结果，渲染为带有 ASCII
 * 边框的终端交互线索卡，断点信息用颜色编码标注。
 */
export function renderStep3View(result: ChainStepResult): void {
  const presc = result.result as PrescriptionCheckResult;

  const lines: string[] = [];

  // ── 顶边框 ──
  lines.push(`${TL}${H.repeat(CONTENT_WIDTH)}${TR}`);

  // ── 标题 ──
  const title = chalk.bold.white('线索卡 #3 — 处方状态');
  lines.push(row(title));
  lines.push(`${LT}${H.repeat(CONTENT_WIDTH)}${RT}`);

  // ── 药品基本信息 ──
  lines.push(row(chalk.cyan('【基本信息】')));
  lines.push(row(`${chalk.bold('药品编码')}: ${presc.drugCode}`));
  lines.push(emptyRow());

  // ── 处方检测 ──
  lines.push(row(chalk.cyan('【处方检测】')));

  // 近30天处方量
  if (presc.monthlyPrescriptionCount > 0) {
    lines.push(row(`${OK} ${chalk.green(`近 30 天处方量: ${presc.monthlyPrescriptionCount} 条`)}`));
  } else if (presc.trend === 'none') {
    lines.push(row(`${FAIL} ${chalk.red('近 30 天处方量: 0 条（药品从未被开方）')}`));
  } else {
    lines.push(row(`${WARN} ${chalk.yellow(`近 30 天处方量: 0 条（历史有处方记录）`)}`));
  }

  // 处方量趋势
  const trendStr = TREND_LABELS[presc.trend] ?? presc.trend;
  const tColor = trendColor(presc.trend);
  lines.push(row(`${tColor(`趋势: ${trendStr}`)}`));

  lines.push(emptyRow());

  // 开方科室分布
  lines.push(row(chalk.cyan('【开方科室分布】')));

  if (presc.prescribingDepartments.length > 0) {
    const depts = presc.prescribingDepartments;
    const displayDepts = depts.slice(0, 3);
    const extra = depts.length > 3 ? ` 等 ${depts.length} 个科室` : '';
    lines.push(row(`${chalk.bold('开方科室')}: ${displayDepts.join('、')}${extra}`));
    lines.push(row(`${chalk.bold('科室数量')}: ${depts.length} 个`));
  } else {
    lines.push(row(`${FAIL} ${chalk.red('无开方科室记录')}`));
  }

  // 外配处方信息
  if (presc.hasExternalPrescription) {
    lines.push(row(`${WARN} ${chalk.yellow('存在外配处方（双通道流转）')}`));
  } else if (presc.monthlyPrescriptionCount > 0) {
    lines.push(row(`${OK} ${chalk.green('全部为院内处方')}`));
  }

  lines.push(emptyRow());

  // ── 断点详情 ──
  if (presc.breakpoints.length > 0) {
    lines.push(row(chalk.red('【发现断点】')));
    for (const bp of presc.breakpoints) {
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

  if (presc.breakpoints.length === 0) {
    lines.push(row(`${OK} 处方环节无断点，可进入下一步排查发药闭环。`));
  } else {
    const criticalCount = presc.breakpoints.filter((b) => b.severity === 'critical').length;
    const majorCount = presc.breakpoints.filter((b) => b.severity === 'major').length;

    if (criticalCount > 0) {
      lines.push(row(chalk.red(`⚠ 发现 ${criticalCount} 个严重处方断点，临床用药可能受阻，建议优先处理。`)));
    } else if (majorCount > 0) {
      lines.push(row(chalk.yellow(`△ 发现 ${majorCount} 个处方预警，建议了解科室用药变化情况。`)));
      if (presc.trend === 'down') {
        lines.push(row(chalk.yellow(`   ↳ 处方量呈下降趋势，需关注是否有替代药品或临床路径变更。`)));
      }
      if (presc.hasExternalPrescription) {
        lines.push(row(chalk.yellow(`   ↳ 存在外配处方，建议评估双通道落地情况。`)));
      }
    } else {
      lines.push(row(chalk.yellow(`△ 存在轻微提示项，建议关注开方科室覆盖情况。`)));
    }
  }

  // ── 底部 ──
  lines.push(`${BL}${H.repeat(CONTENT_WIDTH)}${BR}`);

  // 统一输出
  console.log(lines.join('\n'));
}

/**
 * 渲染步骤底部的按键提示
 */
export function renderStep3Hint(): void {
  console.log('');
  console.log(chalk.gray('  ── 回车继续 → 查看发药闭环 │ B 回退 │ Q 退出'));
}
