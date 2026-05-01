import chalk from 'chalk';
import type { Chalk } from 'chalk';
import type { Severity } from '../types/index.js';

// ===================================================================
// chalk 实例的公共类型：任何打满彩色的函数
// ===================================================================

/** chalk 实例或链式方法的类型（接受字符串、返回带 ANSI 码的字符串） */
type ChalkFn = InstanceType<typeof Chalk>;

// ===================================================================
// RenderedCard — 渲染后的卡片及其元数据
// ===================================================================

export interface RenderedCard {
  /** 渲染后的行列表（可能已含 ANSI 码） */
  lines: string[];
  /** 卡片元数据 */
  metadata: {
    title: string;
    severity?: Severity;
    drugCode?: string;
    stage?: string;
    breakpointCount?: number;
  };
}

// ===================================================================
// 颜色方案接口
// ===================================================================

export interface ColorScheme {
  // 严重性
  critical: ChalkFn;
  major: ChalkFn;
  minor: ChalkFn;
  info: ChalkFn;
  // 状态
  ok: ChalkFn;
  warn: ChalkFn;
  fail: ChalkFn;
  // 文本
  title: ChalkFn;
  heading: ChalkFn;
  label: ChalkFn;
  hint: ChalkFn;
  muted: ChalkFn;
  // 高对比度背景格（用于矩阵等彩色编码区域）
  bgCritical: ChalkFn;
  bgMajor: ChalkFn;
  bgOk: ChalkFn;
  bgInfo: ChalkFn;
}

// ===================================================================
// 默认颜色方案
// ===================================================================

/**
 * 获取当前颜色方案。
 *
 * 所有颜色均基于 chalk，当 chalk.level === 0（--no-color）时
 * 所有颜色函数自动退化为无格式输出，无需额外判断。
 */
export function getColorScheme(): ColorScheme {
  return {
    // 严重性
    critical: chalk.red,
    major: chalk.yellow,
    minor: chalk.yellow,
    info: chalk.blue,
    // 状态
    ok: chalk.green,
    warn: chalk.yellow,
    fail: chalk.red,
    // 文本
    title: chalk.bold.white,
    heading: chalk.cyan,
    label: chalk.bold,
    hint: chalk.gray,
    muted: chalk.gray,
    // 背景色
    bgCritical: chalk.bgRed.white,
    bgMajor: chalk.bgYellow.black,
    bgOk: chalk.bgGreen.black,
    bgInfo: chalk.bgBlue.white,
  };
}

/**
 * 获取单个严重性对应的颜色函数。
 * 便捷版，免去每次调用 getColorScheme() 的样板代码。
 */
export function severityColor(severity: Severity): ChalkFn {
  switch (severity) {
    case 'critical': return chalk.red;
    case 'major': return chalk.yellow;
    case 'minor': return chalk.yellow;
    case 'info': return chalk.blue;
  }
}

/** 获取严重性对应的背景色函数 */
export function severityBgColor(severity: Severity): ChalkFn {
  switch (severity) {
    case 'critical': return chalk.bgRed.white;
    case 'major': return chalk.bgYellow.black;
    case 'minor': return chalk.bgYellow.black;
    case 'info': return chalk.bgBlue.white;
  }
}

/** 获取严重性对应的中文短标签 */
export function severityLabel(severity: Severity): string {
  switch (severity) {
    case 'critical': return '严重';
    case 'major': return '一般';
    case 'minor': return '轻微';
    case 'info': return '提示';
  }
}

/** 获取严重性对应的图标 */
export function severityIcon(severity: Severity): string {
  switch (severity) {
    case 'critical': return chalk.red('✗');
    case 'major': return chalk.yellow('△');
    case 'minor': return chalk.yellow('△');
    case 'info': return chalk.blue('ℹ');
    default: return ' ';
  }
}

// ===================================================================
// 是否启用颜色
// ===================================================================

/** 检查当前终端是否启用了颜色输出 */
export function isColorEnabled(): boolean {
  return chalk.level > 0;
}

/**
 * 去除字符串中的 ANSI 转义码（用于 --no-color 纯文本输出、
 * 管道重定向、打印等场景）。
 *
 * 支持剥离常见的 ANSI CSI 序列（包括 24-bit 色彩）。
 */
export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1B\[[0-?9;]*[mK]/g, '');
}

// ===================================================================
// applyCardColors — 对渲染后的卡片施加颜色
// ===================================================================

/**
 * 对渲染后的卡片施加整体颜色效果。
 *
 * 根据卡片 metadata.severity 对边框、标题行进行颜色增强：
 * - critical → 红色边框 + 标题
 * - major    → 黄色边框 + 标题
 * - info     → 蓝色边框 + 标题
 * - 无严重性 → 默认（不变）
 *
 * @param card 待着色卡片
 * @returns 着色后的完整文本（行间以 \n 分隔）
 */
export function applyCardColors(card: RenderedCard): string {
  const { lines, metadata } = card;
  const { severity } = metadata;

  if (lines.length === 0) return '';

  // 无严重性 → 不处理边框，仅拼接
  if (!severity || severity === 'info') {
    return lines.join('\n');
  }

  const scheme = getColorScheme();
  const borderColor = severityColor(severity);
  const output = [...lines];

  // 第 0 行：顶边框
  if (output[0] && (output[0].startsWith('┌') || output[0].startsWith('╔'))) {
    output[0] = borderColor(output[0]);
  }

  // 第 1 行：标题行（如果包含标题文本）
  if (output[1] && metadata.title) {
    // 已经由 step-view 用 chalk 着过色，这里给边框加色
    if (output[1].startsWith('│')) {
      output[1] = borderColor(output[1]);
    }
  }

  // 最后一行：底边框
  const lastIdx = output.length - 1;
  if (output[lastIdx] && (output[lastIdx].startsWith('└') || output[lastIdx].startsWith('╚'))) {
    output[lastIdx] = borderColor(output[lastIdx]);
  }

  // 分隔线（├ ┤ 和 sectionDivider）加色
  for (let i = 0; i < output.length; i++) {
    if (output[i].startsWith('├') && output[i].endsWith('┤')) {
      output[i] = borderColor(output[i]);
    }
  }

  return output.join('\n');
}

// ===================================================================
// 彩色编码矩阵 / 标签
// ===================================================================

/**
 * 格式化彩色编码的严重性标签。
 * 使用高对比度背景色，适合在表格/矩阵中醒目显示。
 *
 * @example
 *   formatColoredSeverityTag('critical')
 *   // → 红底白字 "[严重]"
 */
export function formatColoredSeverityTag(severity: Severity): string {
  const bgFn = severityBgColor(severity);
  const label_ = severityLabel(severity);
  return bgFn(` ${label_} `);
}

/**
 * 将责任矩阵文本中的严重性标记替换为彩色编码版本。
 *
 * 输入:
 *   │   [严重] 药品未在目录中
 *   │   [一般] 库存不足
 *
 * 输出:
 *   │   [红底白字"严重"] 药品未在目录中
 *   │   [黄底黑字"一般"] 库存不足
 *
 * @param matrixText formatResponsibilityMatrix() 的原始输出
 * @returns 着色后的矩阵文本
 */
export function colorizeMatrixText(matrixText: string): string {
  // chalk 自身在 level=0 时会自动返回纯文本，无需额外检查

  // 替换 [严重] → 红底白字
  let result = matrixText.replace(
    /\[严重\]/g,
    // 使用 chalk 而非字面量，以支持 --no-color
    chalk.bgRed.white(' 严重 '),
  );

  // 替换 [一般] → 黄底黑字
  result = result.replace(
    /\[一般\]/g,
    chalk.bgYellow.black(' 一般 '),
  );

  // 替换 [轻微] → 蓝底白字
  result = result.replace(
    /\[轻微\]/g,
    chalk.bgBlue.white(' 轻微 '),
  );

  // 替换 [提示] → 蓝底白字
  result = result.replace(
    /\[提示\]/g,
    chalk.bgBlue.white(' 提示 '),
  );

  // 替换 [紧急] → 红底白字
  result = result.replace(
    /\[紧急\]/g,
    chalk.bgRed.white(' 紧急 '),
  );

  // 科室标题着色（加粗白色）
  result = result.replace(
    /(│ )(信息科|医保办|医务科|药剂科|药房)(（)/g,
    (_match, prefix: string, dept: string, suffix: string) => {
      return `${prefix}${chalk.bold.white(dept)}${suffix}`;
    },
  );

  // 「→ 建议」行着色（青色突出）
  result = result.replace(
    /(→ 建议)/g,
    chalk.cyan('→ 建议'),
  );

  return result;
}

// ===================================================================
// 全局降级辅助
// ===================================================================

/**
 * 快速判断是否需要输出纯文本。
 * 配合 cli/index.ts 的 --no-color 使用。
 *
 * 全局设置 chalk.level = 0 后，本模块所有函数自动降级。
 */
export const NO_COLOR: Readonly<boolean> = false; // chalk.level 决定实际行为
