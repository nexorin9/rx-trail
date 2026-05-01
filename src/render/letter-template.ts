import type {
  ChainResult,
  BreakpointSummary,
  BreakpointResult,
  Severity,
} from '../types/index.js';
import { mapResponsibility } from '../engine/responsibility-mapper.js';

// ============================================================
// 国谈药断点定位函 — Markdown 模板
//
// 该模块将检测结果渲染为正式公文格式的 Markdown 函件，
// 可用于打印、盖章、科室流转。
// ============================================================

/** 函件配置选项 */
export interface LetterConfig {
  /** 医院名称（函件抬头） */
  hospitalName?: string;
  /** 药品编码 */
  drugCode: string;
  /** 药品名称（可选，自动从检测结果提取） */
  drugName?: string;
  /** 检测日期（YYYY-MM-DD，默认当天） */
  detectedAt?: string;
  /** 文号前缀（默认 "国谈药断点"） */
  docPrefix?: string;
  /** 文号序号（默认按日期自动生成） */
  docNumber?: string;
  /** 附加备注（可选） */
  remarks?: string[];
}

/** 环节中文名映射 */
const STAGE_LABELS: Record<string, string> = {
  directory: '目录状态',
  inventory: '库存状态',
  prescription: '处方状态',
  dispense: '发药闭环',
};

/** 严重性中文名 */
function sevLabel(severity: Severity): string {
  switch (severity) {
    case 'critical': return '严重';
    case 'major': return '一般';
    case 'minor': return '轻微';
    case 'info': return '提示';
  }
}

/** 严重性英文缩写 */
function sevAbbr(severity: Severity): string {
  switch (severity) {
    case 'critical': return 'CRI';
    case 'major': return 'MAJ';
    case 'minor': return 'MIN';
    case 'info': return 'INF';
  }
}

/** 环节状态中文描述 */
function stageStatusLabel(count: number): string {
  if (count === 0) return '✓ 正常';
  if (count > 2) return '✗ 断裂';
  return '⚠ 观察';
}

/** 生成文号（基于日期） */
function defaultDocNumber(prefix: string, date: string): string {
  const dateStr = date.replace(/-/g, '');
  return `${prefix}〔${dateStr}〕第1号`;
}

/**
 * 生成「国谈药断点定位函」完整 Markdown 内容。
 *
 * 函件结构：
 *   1. 函件标题与文号
 *   2. 致函单位及基本信息
 *   3. 药品基本信息表
 *   4. 断点全景总览（表格）
 *   5. 各环节断点明细（表格，按环节分节）
 *   6. 责任科室矩阵（表格）
 *   7. 建议动作汇总
 *   8. 备注（可选）
 *   9. 盖章签收栏
 *
 * @param chainResult  链式检测结果
 * @param summary      断点汇总分析
 * @param config       函件配置
 * @returns 完整 Markdown 字符串
 */
export function generateBreakpointLetter(
  chainResult: ChainResult,
  summary: BreakpointSummary,
  config: LetterConfig,
): string {
  const lines: string[] = [];

  const now = config.detectedAt ?? new Date().toISOString().slice(0, 10);
  const hospital = config.hospitalName ?? '__________ 医院';
  const prefix = config.docPrefix ?? '国谈药断点';
  const docNum = config.docNumber ?? defaultDocNumber(prefix, now);
  const drugName = config.drugName ?? '';

  // ── 函件标题 ──
  lines.push('# 国谈药断点定位函');
  lines.push('');
  lines.push(`**文号**: ${docNum}`);
  lines.push('');
  lines.push(`**致**: ${hospital}`);
  lines.push('');
  lines.push(`**检测日期**: ${now}`);
  lines.push('');
  lines.push(`---`);
  lines.push('');

  // ── 药品基本信息表 ──
  lines.push('## 一、药品基本信息');
  lines.push('');
  lines.push('| 字段 | 内容 |');
  lines.push('|------|------|');
  lines.push(`| 药品编码 | \`${config.drugCode}\` |`);
  if (drugName) {
    lines.push(`| 药品名称 | ${drugName} |`);
  }
  lines.push(`| 检测日期 | ${now} |`);
  lines.push(`| 检测耗时 | ${chainResult.durationMs}ms |`);
  lines.push(`| 断点总数 | ${summary.totalBreakpoints} |`);
  lines.push('');

  // ── 断点全景总览 ──
  lines.push('## 二、断点全景总览');
  lines.push('');
  lines.push('| 环节 | 状态 | 断点数 |');
  lines.push('|------|------|--------|');

  for (const step of chainResult.steps) {
    const count = step.breakpoints.length;
    const stageName = STAGE_LABELS[step.stage] ?? step.stage;
    const status = stageStatusLabel(count);
    lines.push(`| ${stageName} | ${status} | ${count} |`);
  }
  lines.push('');

  // 严重性分布
  lines.push('**严重性分布**:');
  lines.push('');
  lines.push('| 等级 | 数量 |');
  lines.push('|------|------|');
  lines.push(`| Critical（严重） | ${summary.bySeverity.critical} |`);
  lines.push(`| Major（一般） | ${summary.bySeverity.major} |`);
  lines.push(`| Minor（轻微） | ${summary.bySeverity.minor} |`);
  lines.push(`| Info（提示） | ${summary.bySeverity.info} |`);
  lines.push('');

  // ── 各环节断点明细 ──
  lines.push('## 三、各环节断点明细');
  lines.push('');

  for (const step of chainResult.steps) {
    const stageName = STAGE_LABELS[step.stage] ?? step.stage;
    const count = step.breakpoints.length;
    lines.push(`### ${count > 0 ? '✗' : '✓'} ${stageName}（${count} 个断点）`);
    lines.push('');

    if (count === 0) {
      lines.push('> 该环节未检测到断点，流程正常。');
      lines.push('');
      continue;
    }

    lines.push('| 严重性 | 断点描述 | 责任科室 | 建议动作 |');
    lines.push('|--------|----------|----------|----------|');
    for (const bp of step.breakpoints) {
      const sev = sevLabel(bp.severity);
      const dept = bp.responsibleDepartment;
      const action = bp.suggestedAction || '—';
      lines.push(`| **${sev}** | ${bp.description} | ${dept} | ${action} |`);
    }
    lines.push('');
  }

  // ── 责任科室矩阵 ──
  lines.push('## 四、责任科室矩阵');
  lines.push('');

  const respMap = mapResponsibility(chainResult.allBreakpoints);

  if (respMap.items.length === 0) {
    lines.push('> 无断点，无需责任分配。');
    lines.push('');
  } else {
    for (const item of respMap.items) {
      const bpCount = item.breakpoints.length;
      lines.push(`### ${item.department}（${bpCount} 个断点）`);
      lines.push('');

      lines.push('| 严重性 | 环节 | 断点描述 | 建议动作 |');
      lines.push('|--------|------|----------|----------|');
      for (const bp of item.breakpoints) {
        const sev = sevLabel(bp.severity);
        const stageName = STAGE_LABELS[bp.stage] ?? bp.stage;
        const action = bp.suggestedAction || '—';
        lines.push(`| **${sev}** | ${stageName} | ${bp.description} | ${action} |`);
      }
      lines.push('');
    }
  }

  // ── 建议动作汇总 ──
  lines.push('## 五、建议动作汇总');
  lines.push('');

  if (summary.recommendedActions.length === 0) {
    lines.push('> 无待执行建议动作。');
    lines.push('');
  } else {
    lines.push('| 序号 | 建议动作 |');
    lines.push('|------|----------|');
    summary.recommendedActions.forEach((action, i) => {
      lines.push(`| ${i + 1} | ${action} |`);
    });
    lines.push('');
  }

  // ── 备注 ──
  if (config.remarks && config.remarks.length > 0) {
    lines.push('## 六、备注');
    lines.push('');
    for (const remark of config.remarks) {
      lines.push(`- ${remark}`);
    }
    lines.push('');
  }

  // ── 盖章签收栏 ──
  lines.push('---');
  lines.push('');
  lines.push('**出具科室**: 信息科 / 医保办');
  lines.push('');
  lines.push('**盖章处**:');
  lines.push('');
  lines.push('> （此处加盖公章）');
  lines.push('');
  lines.push('**签收栏**:');
  lines.push('');
  lines.push('| 科室 | 签收人 | 签收日期 | 备注 |');
  lines.push('|------|--------|----------|------|');
  lines.push('| 医保办 | | | |');
  lines.push('| 药剂科 | | | |');
  lines.push('| 医务科 | | | |');
  lines.push('| 信息科 | | | |');
  lines.push('| 药房 | | | |');

  return lines.join('\n');
}

/**
 * 便捷函数 — 使用默认配置生成函件。
 *
 * @param chainResult 检测结果
 * @param summary 断点汇总
 * @param drugCode 药品编码
 * @param hospitalName 医院名称（可选）
 * @returns Markdown 字符串
 */
export function generateDefaultLetter(
  chainResult: ChainResult,
  summary: BreakpointSummary,
  drugCode: string,
  hospitalName?: string,
): string {
  return generateBreakpointLetter(chainResult, summary, {
    hospitalName,
    drugCode,
  });
}
