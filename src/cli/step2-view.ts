import chalk from 'chalk';
import type { ChainStepResult } from '../engine/chain-runner.js';
import type { InventoryCheckResult } from '../types/index.js';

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

/** 库存状态中文映射 */
const STOCK_STATUS_LABELS: Record<string, string> = {
  normal: '正常在库',
  'out-of-stock': '缺货',
  'in-transit': '在途未到',
};

/** 效期状态中文映射 */
const EXPIRY_STATUS_LABELS: Record<string, string> = {
  normal: '效期正常',
  imminent: '近效期',
  expired: '已过期',
};

/**
 * 渲染线索卡 #2 — 库存状态
 *
 * 接收 ChainRunner 的步骤 2 检测结果，渲染为带有 ASCII
 * 边框的终端交互线索卡，断点信息用颜色编码标注。
 */
export function renderStep2View(result: ChainStepResult): void {
  const inv = result.result as InventoryCheckResult;

  const lines: string[] = [];

  // ── 顶边框 ──
  lines.push(`${TL}${H.repeat(CONTENT_WIDTH)}${TR}`);

  // ── 标题 ──
  const title = chalk.bold.white('线索卡 #2 — 库存状态');
  lines.push(row(title));
  lines.push(`${LT}${H.repeat(CONTENT_WIDTH)}${RT}`);

  // ── 药品基本信息 ──
  lines.push(row(chalk.cyan('【基本信息】')));
  lines.push(row(`${chalk.bold('药品编码')}: ${inv.drugCode}`));
  lines.push(row(`${chalk.bold('库存状态')}: ${stockStatusLabel(inv.stockStatus)}`));
  lines.push(row(`${chalk.bold('可用库存')}: ${formatStock(inv.availableStock)}`));
  lines.push(emptyRow());

  // ── 库存详情检测 ──
  lines.push(row(chalk.cyan('【库存检测】')));

  // 库存充足性
  if (inv.stockStatus === 'normal' && inv.availableStock > 0) {
    lines.push(row(`${OK} ${chalk.green('库存充足')}（在库 ${inv.availableStock} 单位）`));
  } else if (inv.stockStatus === 'in-transit') {
    const transitInfo = inv.estimatedRestockDays !== null
      ? `预计 ${inv.estimatedRestockDays} 天后到货`
      : '到货时间待确认';
    lines.push(row(`${WARN} ${chalk.yellow('在途未到，当前无可用库存')}`));
    lines.push(row(chalk.gray(`   ↳ ${transitInfo}`)));
  } else {
    lines.push(row(`${FAIL} ${chalk.red('库存状态: 缺货')}（在库 ${inv.availableStock} 单位）`));
  }

  // 效期检测
  if (inv.expiryStatus === 'expired') {
    lines.push(row(`${FAIL} ${chalk.red('效期状态: 已过期，不可使用')}`));
  } else if (inv.expiryStatus === 'imminent') {
    lines.push(row(`${WARN} ${chalk.yellow('效期状态: 近效期，需关注')}`));
  } else {
    lines.push(row(`${OK} ${chalk.green('效期状态: 正常')}`));
  }

  // 补货信息
  if (inv.estimatedRestockDays !== null) {
    lines.push(row(`${chalk.gray('  预计补货')}: ${inv.estimatedRestockDays} 天后`));
  }

  // ── 断点详情 ──
  if (inv.breakpoints.length > 0) {
    lines.push(emptyRow());
    lines.push(row(chalk.red('【发现断点】')));
    for (const bp of inv.breakpoints) {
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

  if (inv.breakpoints.length === 0) {
    lines.push(row(`${OK} 库存环节无断点，可进入下一步排查处方链路。`));
  } else {
    const criticalCount = inv.breakpoints.filter((b) => b.severity === 'critical').length;
    const majorCount = inv.breakpoints.filter((b) => b.severity === 'major').length;

    if (criticalCount > 0) {
      lines.push(row(chalk.red(`⚠ 发现 ${criticalCount} 个严重库存断点，药品可能断供，建议立即处理。`)));
      if (inv.estimatedRestockDays !== null) {
        lines.push(row(chalk.yellow(`   ↳ 补货预计还需 ${inv.estimatedRestockDays} 天，期间需评估替代方案或临时调拨。`)));
      }
    } else if (majorCount > 0) {
      lines.push(row(chalk.yellow(`△ 发现 ${majorCount} 个库存预警，建议在排查全部环节后统一协调处理。`)));
    } else {
      lines.push(row(chalk.yellow(`△ 存在轻微库存提示项，不影响发药但建议关注。`)));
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
export function renderStep2Hint(): void {
  console.log('');
  console.log(chalk.gray('  ── 回车继续 → 查看处方链路 │ B 回退 │ Q 退出'));
}

// ── 辅助函数 ──

function stockStatusLabel(status: string): string {
  return STOCK_STATUS_LABELS[status] ?? status;
}

function formatStock(quantity: number): string {
  if (quantity <= 0) return chalk.red(`${quantity} 单位（缺货）`);
  if (quantity < 30) return chalk.yellow(`${quantity} 单位（低于安全库存）`);
  return chalk.green(`${quantity} 单位（库存充足）`);
}
