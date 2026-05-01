import type {
  ChainResult,
  BreakpointSummary,
} from '../types/index.js';
import { generateBreakpointLetter, LetterConfig } from './letter-template.js';

// ============================================================
// 国谈药断点定位函 — 排版与多格式输出
//
// 将 generateBreakpointLetter() 生成的 Markdown 内容
// 再加工为排版优化的 Markdown 或纯文本（适合直接打印）。
// ============================================================

/** 支持的输出格式 */
export type OutputFormat = 'md' | 'txt';

/** 排版选项 */
export interface FormatOptions {
  /** 输出格式 */
  format: OutputFormat;
  /** 文本宽度（纯文本折行参考，默认 68） */
  lineWidth?: number;
}

// ── Markdown 排版增强 ──────────────────────────────────────

/**
 * 增强 Markdown 表格的对齐格式。
 *
 * - 确保分隔行包含至少 3 个短横（markdown 标准要求）
 * - 为每个单元格补充首尾空格（可读性）
 */
function formatTableSeparator(line: string): string {
  const cols = line.split('|').slice(1, -1);
  return '|' + cols.map((col) => {
    const trimmed = col.trim();
    if (/^-{1,}$/.test(trimmed) || /^:-{1,}-?$/.test(trimmed) || /^-{1,}:-?$/.test(trimmed)) {
      // 对齐标记：统一为居中格式或至少保证长度 ≥3
      const raw = trimmed.length < 3 ? '---' : trimmed;
      return ` ${raw} `;
    }
    return ` ${trimmed} `.replace(/\s+$/, ' ');
  }).join('|') + '|';
}

/**
 * 增强 Markdown 表格行的格式稳定性。
 * 确保每列首尾有空格，表头与分隔行格式一致。
 */
function formatTableRow(line: string): string {
  if (/^\|?[\s\-:]+\|/.test(line) && /-{2,}/.test(line)) {
    // 这是分隔行
    return formatTableSeparator(line);
  }
  // 普通数据行：补充首尾空格
  const cols = line.split('|').slice(1, -1);
  return '|' + cols.map((col) => {
    const trimmed = col.trim();
    return trimmed ? ` ${trimmed} ` : ' ';
  }).join('|') + '|';
}

/**
 * 对 Markdown 内容应用排版增强：
 *   - 表格分隔行统一为至少 3 短横
 *   - 分隔线 --- 前后空行保证
 *   - 确保标题与正文之间有空行
 */
export function formatMarkdown(content: string): string {
  const lines = content.split('\n');
  const result: string[] = [];

  let inTable = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // 表格检测：以 | 开头和结尾的行
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      // 检查是否分隔行（包含 -）
      if (/-{2,}/.test(trimmed)) {
        // 分隔行 -> 统一排版
        result.push(formatTableSeparator(trimmed));
        inTable = true;
        continue;
      }
      result.push(formatTableRow(trimmed));
      inTable = true;
      continue;
    }

    // 退出表格状态
    if (inTable && !(trimmed.startsWith('|') && trimmed.endsWith('|'))) {
      inTable = false;
    }

    // 分隔线前后空行保证
    if (/^-{3,}$/.test(trimmed)) {
      // 前面留空行
      if (result.length > 0 && result[result.length - 1] !== '') {
        result.push('');
      }
      result.push('---');
      // 后面留空行：由下一轮处理
      if (i + 1 < lines.length && lines[i + 1].trim() !== '') {
        result.push('');
      }
      continue;
    }

    // 标题前后空行保证
    if (/^#{1,3}\s/.test(trimmed)) {
      if (result.length > 0 && result[result.length - 1] !== '') {
        result.push('');
      }
      result.push(trimmed);
      // 标题后空行
      if (i + 1 < lines.length && lines[i + 1].trim() !== '' && !/^#{1,3}\s/.test(lines[i + 1].trim())) {
        result.push('');
      }
      continue;
    }

    result.push(line);
  }

  return result.join('\n');
}

// ── 纯文本格式（剥离 Markdown 标记） ────────────────────────

/** 从 Markdown 表格行提取纯文本单元格数组 */
function extractCells(line: string): string[] {
  return line
    .split('|')
    .slice(1, -1) // 去掉首尾空
    .map((cell) => cell.trim());
}

/** 计算纯文本表格各列最大宽度 */
function calcColWidths(rows: string[][]): number[] {
  const widths: number[] = [];
  for (const row of rows) {
    for (let i = 0; i < row.length; i++) {
      const len = row[i].replace(/\*\*/g, '').length; // 去掉加粗标记计算视觉宽度
      widths[i] = Math.max(widths[i] || 0, len);
    }
  }
  return widths;
}

/** 渲染纯文本分隔行 */
function renderTextSep(widths: number[], left: string, sep: string, right: string, cross: string): string {
  return left + widths.map((w) => sep.repeat(w + 2)).join(cross) + right;
}

/** 渲染纯文本表格行 */
function renderTextRow(cells: string[], widths: number[], padChar: string): string {
  return '│ ' + cells.map((c, i) => {
    const plain = c.replace(/\*\*/g, '');
    const pad = widths[i] - plain.length;
    return plain + padChar.repeat(pad);
  }).join(' │ ') + ' │';
}

/**
 * 将 Markdown 段落转换为纯文本。
 */
function mdToPlainText(md: string): string {
  const lines = md.split('\n');
  const result: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 表格处理
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const tableRows: string[][] = [];
      const rawRows: string[] = [];

      // 收集整个表格
      while (i < lines.length) {
        const l = lines[i].trim();
        if (!l.startsWith('|') || !l.endsWith('|')) break;
        // 跳过分隔行
        if (/-{2,}/.test(l) && !/[^|\-\s:]/.test(l.replace(/:/g, ''))) {
          i++;
          continue;
        }
        rawRows.push(l);
        tableRows.push(extractCells(l));
        i++;
      }

      if (tableRows.length > 0) {
        const widths = calcColWidths(tableRows);
        result.push(renderTextSep(widths, '┌', '─', '┐', '┬'));
        for (let r = 0; r < tableRows.length; r++) {
          result.push(renderTextRow(tableRows[r], widths, ' '));
          if (r < tableRows.length - 1) {
            result.push(renderTextSep(widths, '├', '─', '┤', '┼'));
          }
        }
        result.push(renderTextSep(widths, '└', '─', '┘', '┴'));
        result.push('');
      }
      continue;
    }

    // 标题处理
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].replace(/\*\*/g, '');
      // 一级标题用 === 包裹，二级用 ---，三级用缩进
      if (level === 1) {
        result.push('');
        result.push('='.repeat(Math.min(text.length + 4, 64)));
        result.push(`  ${text}`);
        result.push('='.repeat(Math.min(text.length + 4, 64)));
        result.push('');
      } else if (level === 2) {
        result.push('');
        result.push(`  ${text}`);
        result.push('  ' + '-'.repeat(Math.min(text.length, 48)));
        result.push('');
      } else {
        result.push(`    ${text}`);
      }
      i++;
      continue;
    }

    // 分隔线
    if (/^-{3,}$/.test(trimmed)) {
      result.push('');
      result.push('-'.repeat(56));
      result.push('');
      i++;
      continue;
    }

    // 引用块
    const quoteMatch = trimmed.match(/^>\s+(.*)/);
    if (quoteMatch) {
      result.push(`  ${quoteMatch[1]}`);
      i++;
      continue;
    }

    // 列表项
    const listMatch = trimmed.match(/^(\s*[-*]\s+)(.*)/);
    if (listMatch) {
      const indent = listMatch[1].length > 2 ? '    ' : '';
      result.push(`${indent}${listMatch[2]}`);
      i++;
      continue;
    }

    // 普通文本（去除加粗标记）
    const plainText = trimmed.replace(/\*\*/g, '').replace(/\*/g, '');
    if (plainText) {
      result.push(plainText);
    } else if (result.length > 0 && result[result.length - 1] !== '') {
      result.push('');
    }

    i++;
  }

  return result.join('\n').replace(/\n{3,}/g, '\n\n');
}

/**
 * 将 Markdown 格式的函件转换为纯文本。
 * 剥离 Markdown 标记，表格转为 ASCII 边框表格，标题转为分隔线样式。
 */
export function formatPlainText(content: string): string {
  return mdToPlainText(content);
}

// ── 统一输出接口 ──────────────────────────────────────────

/**
 * 生成并格式化断点定位函。
 *
 * @param chainResult  链式检测结果
 * @param summary      断点汇总分析
 * @param config       函件配置
 * @param options      排版选项（格式 + 宽度）
 * @returns 格式化后的文字内容
 */
export function formatLetter(
  chainResult: ChainResult,
  summary: BreakpointSummary,
  config: LetterConfig,
  options: FormatOptions = { format: 'md' },
): string {
  const markdown = generateBreakpointLetter(chainResult, summary, config);

  switch (options.format) {
    case 'txt':
      return formatPlainText(markdown);
    case 'md':
    default:
      return formatMarkdown(markdown);
  }
}

// ── 文件输出 ─────────────────────────────────────────────

/**
 * 将格式化后的内容写入文件。
 *
 * @param filePath  输出文件路径
 * @param content   写入内容
 */
export async function writeLetterFile(filePath: string, content: string): Promise<void> {
  const fs = await import('fs/promises');
  await fs.writeFile(filePath, content, 'utf-8');
}
