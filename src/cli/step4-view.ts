import chalk from 'chalk';
import type { ChainStepResult } from '../engine/chain-runner.js';
import type { DispenseCheckResult } from '../types/index.js';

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

/** 闭环率颜色 */
function completionRateColor(rate: number) {
  if (rate >= 0.9) return chalk.green;
  if (rate >= 0.6) return chalk.yellow;
  return chalk.red;
}

/**
 * 根据数据推断未取药可能原因
 */
function inferNotPickupReason(result: DispenseCheckResult): string {
  const { completionRate, avgDispenseDelayHours, pendingPickupIds, breakpoints } = result;

  // 从断点类型推断
  const bpTypes = breakpoints.map((b) => b.breakpointType);
  if (bpTypes.includes('partial-dispense') && completionRate === 0) {
    return 'HIS系统或药房未接收到处方信息，建议排查接口对接情况';
  }
  if (bpTypes.includes('not-picked-up') || pendingPickupIds.length > 0) {
    if (completionRate < 0.3) {
      return '大量处方未取药，可能原因：患者未接到取药通知、药品未到货、双通道外配渠道不畅';
    }
    if (completionRate < 0.7) {
      return '部分处方未取药，可能原因：患者通知不到位、取药流程存在障碍';
    }
    return '少量处方未取药，可能原因：患者个人原因未及时取药';
  }
  if (avgDispenseDelayHours !== null && avgDispenseDelayHours > 72) {
    return '发药到取药延迟较长，可能原因：药房高峰时段拥堵、特殊药品需调配时间较长';
  }
  if (completionRate >= 0.9) {
    return '闭环率良好，患者取药基本正常';
  }
  return '部分处方取药异常，建议进一步核查';
}

/**
 * 渲染线索卡 #4 — 发药闭环
 *
 * 接收 ChainRunner 的步骤 4 检测结果，渲染为带有 ASCII
 * 边框的终端交互线索卡，断点信息用颜色编码标注。
 */
export function renderStep4View(result: ChainStepResult): void {
  const disp = result.result as DispenseCheckResult;

  const lines: string[] = [];

  // ── 顶边框 ──
  lines.push(`${TL}${H.repeat(CONTENT_WIDTH)}${TR}`);

  // ── 标题 ──
  const title = chalk.bold.white('线索卡 #4 — 发药闭环');
  lines.push(row(title));
  lines.push(`${LT}${H.repeat(CONTENT_WIDTH)}${RT}`);

  // ── 闭环概览 ──
  lines.push(row(chalk.cyan('【闭环概览】')));

  const rateColor = completionRateColor(disp.completionRate);
  const ratePercent = (disp.completionRate * 100).toFixed(0);
  lines.push(row(`${chalk.bold('需发药处方')}: ${disp.totalPrescriptions} 条`));
  lines.push(row(`${chalk.bold('已闭环')}: ${disp.completedDispenseCount} 条`));
  lines.push(row(`${rateColor(`闭环完成率: ${ratePercent}%`)}`));

  if (disp.pendingPickupIds.length > 0) {
    const pendingColor = disp.pendingPickupIds.length > 10 ? chalk.red : chalk.yellow;
    lines.push(row(pendingColor(`待取药处方: ${disp.pendingPickupIds.length} 条`)));
  } else {
    lines.push(row(`${OK} ${chalk.green('待取药处方: 0 条')}`));
  }

  // 平均取药延迟
  if (disp.avgDispenseDelayHours !== null) {
    const delayColor =
      disp.avgDispenseDelayHours > 72
        ? chalk.red
        : disp.avgDispenseDelayHours > 24
          ? chalk.yellow
          : chalk.green;
    lines.push(row(delayColor(`平均取药延迟: ${disp.avgDispenseDelayHours} 小时`)));
  } else {
    lines.push(row(chalk.gray('平均取药延迟: 无数据')));
  }

  lines.push(emptyRow());

  // ── 取药状态明细 ──
  lines.push(row(chalk.cyan('【取药状态明细】')));

  const pendingCount = disp.pendingPickupIds.length;
  if (pendingCount > 0) {
    // 超72小时的严重提示（从平均延迟推断）
    if (disp.avgDispenseDelayHours !== null && disp.avgDispenseDelayHours > 72) {
      lines.push(row(`${FAIL} ${chalk.red(`超72小时未取药: ${pendingCount} 条处方仍未取药，平均延迟 ${disp.avgDispenseDelayHours}h`)}`));
      // 显示前5个未取药处方ID
      const showIds = disp.pendingPickupIds.slice(0, 5);
      for (const id of showIds) {
        lines.push(row(chalk.gray(`   ↳ ${id}`)));
      }
      if (disp.pendingPickupIds.length > 5) {
        lines.push(row(chalk.gray(`   ... 及其他 ${disp.pendingPickupIds.length - 5} 条`)));
      }
    } else if (disp.avgDispenseDelayHours !== null && disp.avgDispenseDelayHours > 24) {
      lines.push(row(`${WARN} ${chalk.yellow(`延迟 ${disp.avgDispenseDelayHours}h，${pendingCount} 条处方待取药`)}`));
    } else {
      lines.push(row(`${WARN} ${chalk.yellow(`${pendingCount} 条处方尚未取药（延迟 ${disp.avgDispenseDelayHours ?? '待确认'}h）`)}`));
    }
  } else {
    lines.push(row(`${OK} ${chalk.green('全部处方已完成闭环取药')}`));
  }

  lines.push(emptyRow());

  // ── 患者未取药原因推测 ──
  lines.push(row(chalk.magenta('【未取药原因推测】')));
  const reason = inferNotPickupReason(disp);
  if (disp.completionRate >= 0.9) {
    lines.push(row(`${OK} ${chalk.green(reason)}`));
  } else {
    lines.push(row(`${WARN} ${chalk.yellow(reason)}`));
  }

  lines.push(emptyRow());

  // ── 断点详情 ──
  if (disp.breakpoints.length > 0) {
    lines.push(row(chalk.red('【发现断点】')));
    for (const bp of disp.breakpoints) {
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

  if (disp.breakpoints.length === 0) {
    lines.push(row(`${OK} 发药闭环无断点，该药品全链路畅通。`));
  } else {
    const criticalCount = disp.breakpoints.filter((b) => b.severity === 'critical').length;
    const majorCount = disp.breakpoints.filter((b) => b.severity === 'major').length;

    if (criticalCount > 0) {
      lines.push(row(chalk.red(`⚠ 发现 ${criticalCount} 个严重发药断点，患者无法获得药品，建议立即处理。`)));
      if (disp.avgDispenseDelayHours !== null && disp.avgDispenseDelayHours > 72) {
        lines.push(row(chalk.red(`   ↳ 平均延迟 ${disp.avgDispenseDelayHours}h 远超阈值，需排查发药流程堵点。`)));
      }
    } else if (majorCount > 0) {
      lines.push(row(chalk.yellow(`△ 发现 ${majorCount} 个发药预警，建议优化发药窗口和取药通知流程。`)));
    } else {
      lines.push(row(chalk.yellow(`△ 存在轻微发药提示项，持续关注取药延迟变化。`)));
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
export function renderStep4Hint(): void {
  console.log('');
  console.log(chalk.gray('  ── 回车继续 → 查看完整断点全景 │ B 回退 │ Q 退出'));
}
