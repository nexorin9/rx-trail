import chalk from 'chalk';

// ===================================================================
// 共享 ASCII 边框原语
// 视图层可直接导入使用，避免在每个 step-view 中重复定义
// ===================================================================

export const H = '─';
export const V = '│';
export const TL = '┌';
export const TR = '┐';
export const BL = '└';
export const BR = '┘';
export const LT = '├';
export const RT = '┤';

/** 卡片内容宽度（不含左右边框） */
export const CONTENT_WIDTH = 49;

/** 在终端宽度上画一条横线 */
export function line(char = H): string {
  return char.repeat(CONTENT_WIDTH);
}

/** 带左右边框的文本行 */
export function row(text: string, padSide: 'left' | 'right' = 'left'): string {
  const padded =
    padSide === 'left' ? `  ${text}` : `${text}  `;
  const remaining = CONTENT_WIDTH - padded.length;
  if (remaining <= 0) return `${V} ${padded.slice(0, CONTENT_WIDTH - 1)} ${V}`;
  return `${V}${padded}${' '.repeat(remaining)}${V}`;
}

/** 空行（带边框） */
export function emptyRow(): string {
  return `${V}${' '.repeat(CONTENT_WIDTH)}${V}`;
}

/** 卡片顶部边框 + 标题行 */
export function cardTop(title: string): string[] {
  return [
    `${TL}${H.repeat(CONTENT_WIDTH)}${TR}`,
    row(title),
    `${LT}${H.repeat(CONTENT_WIDTH)}${RT}`,
  ];
}

/** 卡片底部边框 */
export function cardBottom(): string {
  return `${BL}${H.repeat(CONTENT_WIDTH)}${BR}`;
}

/** 卡片内部分隔线 */
export function sectionDivider(): string {
  return `${LT}${H.repeat(CONTENT_WIDTH)}${RT}`;
}

/** 状态标记 */
export const STATUS_OK = chalk.green('✓');
export const STATUS_WARN = chalk.yellow('△');
export const STATUS_FAIL = chalk.red('✗');

// ===================================================================
// 模板引擎 — 变量替换、条件区块、循环
// ===================================================================

export interface TemplateContext {
  [key: string]: unknown;
}

/**
 * 对模板字符串执行变量替换、条件区块和循环。
 *
 * 支持语法：
 *   {{variable}}                 — 变量替换（自动转字符串）
 *   {{#if variable}}...{{/if}}   — 条件区块（空/undefined/false 时不渲染）
 *   {{#if variable}}A{{else}}B{{/if}} — 条件 + 否则分支
 *   {{#each list}}...{{/each}}   — 迭代列表，当前项用 {{this}} 引用
 */
export function renderTemplate(template: string, context: TemplateContext): string {
  let result = template;

  // Step 1: {{#each list}}...{{/each}}
  const eachRegex = /\{\{#each\s+(\w+)\}\}([\s\S]*?)\{\{\/each\}\}/g;
  result = result.replace(eachRegex, (_match, listName: string, body: string) => {
    const list = context[listName];
    if (!Array.isArray(list) || list.length === 0) return '';
    // 去除 body 首尾空白，避免 join 时双层换行
    const trimmedBody = body.trim();
    return list
      .map((item) => {
        const itemStr = String(item);
        return trimmedBody.replace(/\{\{this\}\}/g, itemStr);
      })
      .join('\n');
  });

  // Step 2: {{#if condition}}...{{else}}...{{/if}}
  const ifElseRegex = /\{\{#if\s+(\w+)\}\}([\s\S]*?)\{\{else\}\}([\s\S]*?)\{\{\/if\}\}/g;
  result = result.replace(ifElseRegex, (_match, varName: string, thenBody: string, elseBody: string) => {
    const val = context[varName];
    if (val !== undefined && val !== false && val !== '' && val !== 0) {
      return thenBody;
    }
    return elseBody;
  });

  // Step 3: {{#if condition}}...{{/if}} (no else)
  const ifRegex = /\{\{#if\s+(\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g;
  result = result.replace(ifRegex, (_match, varName: string, body: string) => {
    const val = context[varName];
    if (val !== undefined && val !== false && val !== '' && val !== 0) {
      return body;
    }
    return '';
  });

  // Step 4: {{variable}} simple replacement
  const varRegex = /\{\{(\w+)\}\}/g;
  result = result.replace(varRegex, (_match, varName: string) => {
    const val = context[varName];
    if (val === undefined || val === null) return '';
    return String(val);
  });

  return result;
}

// ===================================================================
// 卡片模板类型定义
// ===================================================================

/** 卡片配置 — 渲染一张完整的线索卡所需的全部信息 */
export interface CardConfig {
  /** 卡片标题（如「线索卡 #1 — 目录状态」） */
  title: string;
  /** 卡片各区块 */
  sections: CardSection[];
  /** 底部按键提示（可选） */
  hint?: string;
}

/** 区块联合类型 */
export type CardSection =
  | HeadingSection
  | FieldSection
  | DividerSection
  | EmptySection
  | ClueSection
  | ListSection;

/** 标题区块 */
export interface HeadingSection {
  type: 'heading';
  level: 1 | 2 | 3;
  text: string;
}

/** 字段行区块（如「药品名称: xxx」） */
export interface FieldSection {
  type: 'field';
  label: string;
  value: string;
}

/** 分隔线 */
export interface DividerSection {
  type: 'divider';
}

/** 空行 */
export interface EmptySection {
  type: 'empty';
}

/** 线索提示区块 */
export interface ClueSection {
  type: 'clue';
  text: string;
  /** 可选的严重性，用于颜色编码 */
  severity?: 'critical' | 'major' | 'minor' | 'info';
}

/** 列表区块 */
export interface ListSection {
  type: 'list';
  /** 列表项 */
  items: string[];
  /** 可选的前缀标签 */
  label?: string;
}

// ===================================================================
// 卡片渲染器
// ===================================================================

/** 严重性 → chalk 颜色映射 */
function severityColor(severity?: 'critical' | 'major' | 'minor' | 'info') {
  switch (severity) {
    case 'critical': return chalk.red;
    case 'major': return chalk.yellow;
    case 'minor': return chalk.yellow;
    case 'info': return chalk.blue;
    default: return chalk.reset;
  }
}

/** 严重性 → 图标映射 */
function severityIcon(severity?: 'critical' | 'major' | 'minor' | 'info'): string {
  switch (severity) {
    case 'critical': return STATUS_FAIL;
    case 'major': return STATUS_WARN;
    case 'minor': return STATUS_WARN;
    case 'info': return chalk.blue('ℹ');
    default: return ' ';
  }
}

/** 标题级别 → 渲染样式 */
function renderHeading(text: string, level: 1 | 2 | 3): string {
  if (level === 1) return chalk.cyan(`【${text}】`);
  if (level === 2) return chalk.bold.white(` ${text}`);
  return chalk.bold(`  ${text}`);
}

/** 字段行渲染 */
function renderField(label: string, value: string): string {
  return `${chalk.bold(label)}: ${value}`;
}

/** 线索行渲染 */
function renderClue(text: string, severity?: 'critical' | 'major' | 'minor' | 'info'): string[] {
  const color = severityColor(severity);
  const icon = severityIcon(severity);
  return [
    row(color(`${icon} 【线索提示】`)),
    row(color(`  ${text}`)),
  ];
}

/** 列表区块渲染 */
function renderList(items: string[], label?: string): string[] {
  const lines: string[] = [];
  if (label) lines.push(row(chalk.gray(label)));
  for (const item of items) {
    lines.push(row(`  ${chalk.gray('•')} ${item}`));
  }
  return lines;
}

/**
 * 根据卡片配置渲染完整的 ASCII 边框线索卡。
 *
 * 返回字符串数组（行列表），调用方可通过 join('\n') 输出。
 *
 * @example
 * ```typescript
 * const card = renderCard({
 *   title: chalk.bold.white('线索卡 #1 — 目录状态'),
 *   sections: [
 *     { type: 'heading', level: 1, text: '基本信息' },
 *     { type: 'field', label: '药品名称', value: '某药品' },
 *     { type: 'field', label: '药品编码', value: 'GTY001001' },
 *     { type: 'empty' },
 *     { type: 'clue', text: '该环节无断点', severity: 'info' },
 *   ],
 * });
 * console.log(card.join('\n'));
 * ```
 */
export function renderCard(config: CardConfig): string[] {
  const lines: string[] = [];

  // 顶部边框 + 标题
  const topLines = cardTop(config.title);
  lines.push(...topLines);

  // 各区块
  for (const section of config.sections) {
    switch (section.type) {
      case 'heading': {
        lines.push(row(renderHeading(section.text, section.level)));
        break;
      }
      case 'field': {
        lines.push(row(renderField(section.label, section.value)));
        break;
      }
      case 'divider': {
        lines.push(sectionDivider());
        break;
      }
      case 'empty': {
        lines.push(emptyRow());
        break;
      }
      case 'clue': {
        lines.push(...renderClue(section.text, section.severity));
        break;
      }
      case 'list': {
        lines.push(...renderList(section.items, section.label));
        break;
      }
    }
  }

  // 底部
  if (config.hint) {
    lines.push(sectionDivider());
    lines.push(row(chalk.gray(config.hint)));
  }
  lines.push(cardBottom());

  return lines;
}

/**
 * 便捷版 — 直接渲染并打印卡片。
 * 适合 CLI 一步到位的调用场景。
 */
export function printCard(config: CardConfig): void {
  const lines = renderCard(config);
  console.log(lines.join('\n'));
}
