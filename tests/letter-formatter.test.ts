import { describe, it, expect } from 'vitest';
import {
  formatMarkdown,
  formatPlainText,
  formatLetter,
  type OutputFormat,
  type FormatOptions,
} from '../src/render/letter-formatter.js';
import {
  generateBreakpointLetter,
  type LetterConfig,
} from '../src/render/letter-template.js';
import type {
  ChainResult,
  BreakpointSummary,
  ChainStep,
  BreakpointResult,
} from '../src/types/index.js';

// ===================================================================
// 测试辅助 — 构造最小 ChainResult / BreakpointSummary
// ===================================================================

function makeBreakpoint(
  overrides: Partial<BreakpointResult> & { stage: BreakpointResult['stage'] },
): BreakpointResult {
  return {
    breakpointType: 'directory-missing',
    severity: 'critical',
    description: '药品未在目录中',
    responsibleDepartment: '医保办',
    suggestedAction: '核实编码并录入目录',
    ...overrides,
  };
}

function makeChainResult(overrides: Partial<ChainResult> = {}): ChainResult {
  const steps: ChainStep[] = [
    {
      stage: 'directory',
      drugCode: 'GTY001001',
      drugName: '测试药品A',
      inDirectory: false,
      dualChannel: false,
      catalogVersion: '2025-01',
      validCatalog: false,
      breakpoints: [makeBreakpoint({ stage: 'directory', breakpointType: 'directory-missing', severity: 'critical', description: '药品未在目录中', responsibleDepartment: '医保办', suggestedAction: '核实编码并录入目录' })],
    },
    {
      stage: 'inventory',
      drugCode: 'GTY001001',
      availableStock: 0,
      stockStatus: 'out-of-stock',
      expiryStatus: 'normal',
      estimatedRestockDays: 7,
      breakpoints: [makeBreakpoint({ stage: 'inventory', breakpointType: 'out-of-stock', severity: 'major', description: '库存不足', responsibleDepartment: '药剂科', suggestedAction: '启动采购流程' })],
    },
    {
      stage: 'prescription',
      drugCode: 'GTY001001',
      monthlyPrescriptionCount: 0,
      prescribingDepartments: [],
      hasExternalPrescription: false,
      trend: 'none',
      breakpoints: [makeBreakpoint({ stage: 'prescription', breakpointType: 'no-prescription', severity: 'critical', description: '无处方记录', responsibleDepartment: '医务科', suggestedAction: '调查临床使用情况' })],
    },
    {
      stage: 'dispense',
      drugCode: 'GTY001001',
      totalPrescriptions: 10,
      completedDispenseCount: 3,
      completionRate: 0.3,
      pendingPickupIds: ['RX001', 'RX002'],
      avgDispenseDelayHours: 96,
      breakpoints: [makeBreakpoint({ stage: 'dispense', breakpointType: 'not-picked-up', severity: 'major', description: '患者未取药', responsibleDepartment: '药房', suggestedAction: '通知患者取药' })],
    },
  ];

  const allBreakpoints = steps.flatMap((s) => s.breakpoints);

  return {
    drugCode: 'GTY001001',
    steps,
    allBreakpoints,
    severityCounts: {
      critical: allBreakpoints.filter((b) => b.severity === 'critical').length,
      major: allBreakpoints.filter((b) => b.severity === 'major').length,
      minor: allBreakpoints.filter((b) => b.severity === 'minor').length,
      info: allBreakpoints.filter((b) => b.severity === 'info').length,
    },
    durationMs: 42,
    ...overrides,
  };
}

function makeEmptyChainResult(overrides: Partial<ChainResult> = {}): ChainResult {
  const steps: ChainStep[] = [
    {
      stage: 'directory',
      drugCode: 'GTY001001',
      drugName: '测试药品A',
      inDirectory: true,
      dualChannel: true,
      catalogVersion: '2025-01',
      validCatalog: true,
      breakpoints: [],
    },
    {
      stage: 'inventory',
      drugCode: 'GTY001001',
      availableStock: 100,
      stockStatus: 'normal',
      expiryStatus: 'normal',
      estimatedRestockDays: null,
      breakpoints: [],
    },
    {
      stage: 'prescription',
      drugCode: 'GTY001001',
      monthlyPrescriptionCount: 20,
      prescribingDepartments: ['内科', '外科'],
      hasExternalPrescription: false,
      trend: 'stable',
      breakpoints: [],
    },
    {
      stage: 'dispense',
      drugCode: 'GTY001001',
      totalPrescriptions: 20,
      completedDispenseCount: 20,
      completionRate: 1,
      pendingPickupIds: [],
      avgDispenseDelayHours: 2,
      breakpoints: [],
    },
  ];

  return {
    drugCode: 'GTY001001',
    steps,
    allBreakpoints: [],
    severityCounts: { critical: 0, major: 0, minor: 0, info: 0 },
    durationMs: 15,
    ...overrides,
  };
}

function makeSummary(chainResult: ChainResult): BreakpointSummary {
  const all = chainResult.allBreakpoints;
  return {
    totalBreakpoints: all.length,
    bySeverity: {
      critical: all.filter((b) => b.severity === 'critical').length,
      major: all.filter((b) => b.severity === 'major').length,
      minor: all.filter((b) => b.severity === 'minor').length,
      info: all.filter((b) => b.severity === 'info').length,
    },
    byDepartment: {} as Record<string, number>,
    byStage: {} as Record<string, number>,
    priorityBreakpoints: all.slice(0, 3),
    recommendedActions: ['核实编码并录入目录', '启动采购流程'],
  };
}

// ===================================================================
// 测试
// ===================================================================

describe('formatMarkdown', () => {
  it('应保留 Markdown 标题层级', () => {
    const md = '# 一级标题\n\n## 二级标题\n\n### 三级标题';
    const result = formatMarkdown(md);
    expect(result).toContain('# 一级标题');
    expect(result).toContain('## 二级标题');
    expect(result).toContain('### 三级标题');
  });

  it('应在标题前后添加空行', () => {
    const md = '前文\n# 标题\n后文';
    const result = formatMarkdown(md);
    expect(result).toMatch(/# 标题\n\n后文/);
  });

  it('应增强表格分隔行格式', () => {
    const md = '| 字段 | 内容 |\n|---|---|\n| 药品编码 | GTY001001 |';
    const result = formatMarkdown(md);
    // 分隔行应该被增强为至少 3 短横
    expect(result).toContain(' --- ');
    // 数据行应有首尾空格
    expect(result).toContain(' 字段 ');
    expect(result).toContain(' 内容 ');
  });

  it('应处理分隔线---前后空行', () => {
    const md = '上\n---\n下';
    const result = formatMarkdown(md);
    // 分隔线前后应该有空行
    expect(result).toContain('上\n\n---\n\n下');
  });

  it('应保持空行不变', () => {
    const md = '行1\n\n行2\n\n行3';
    const result = formatMarkdown(md);
    expect(result).toBe(md);
  });

  it('应处理大量表格行的内容', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const config: LetterConfig = { drugCode: 'GTY001001', drugName: '测试药品A', hospitalName: '测试医院' };
    const md = generateBreakpointLetter(chainResult, summary, config);
    const result = formatMarkdown(md);
    // 表格分隔行应包含 ---
    const lines = result.split('\n');
    const sepLines = lines.filter((l) => /^\|?\s*-{2,}\s*\|/.test(l));
    expect(sepLines.length).toBeGreaterThan(0);
    // 输出应包含标题
    expect(result).toContain('# 国谈药断点定位函');
    expect(result).toContain('## 一、药品基本信息');
  });
});

describe('formatPlainText', () => {
  it('应剥离 # 标题标记', () => {
    const md = '# 国谈药断点定位函\n\n## 一、药品基本信息';
    const result = formatPlainText(md);
    expect(result).not.toContain('#');
    expect(result).toContain('国谈药断点定位函');
    expect(result).toContain('一、药品基本信息');
  });

  it('应将表格转换为 ASCII 边框表格', () => {
    const md = '| 字段 | 内容 |\n|------|------|\n| 药品编码 | GTY001001 |';
    const result = formatPlainText(md);
    // 应包含边框字符
    expect(result).toContain('┌');
    expect(result).toContain('┐');
    expect(result).toContain('└');
    expect(result).toContain('┘');
    expect(result).toContain('│');
    // 应保留内容
    expect(result).toContain('药品编码');
    expect(result).toContain('GTY001001');
  });

  it('应去掉 **加粗** 标记', () => {
    const md = '这是 **重要** 内容';
    const result = formatPlainText(md);
    expect(result).not.toContain('**');
    expect(result).toContain('重要');
  });

  it('应将分隔线 --- 转为纯文本分隔线', () => {
    const md = '上\n---\n下';
    const result = formatPlainText(md);
    expect(result).toContain('上');
    expect(result).toContain('下');
    // 应该有至少一个分隔线
    expect(result).toMatch(/-{4,}/);
  });

  it('应处理引用块格式', () => {
    const md = '> 这是一段引用';
    const result = formatPlainText(md);
    expect(result).toContain('这是一段引用');
  });

  it('应处理完整函件的纯文本转换', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const config: LetterConfig = { drugCode: 'GTY001001', drugName: '测试药品A', hospitalName: '测试医院' };
    const md = generateBreakpointLetter(chainResult, summary, config);
    const result = formatPlainText(md);
    // 纯文本应保留关键信息
    expect(result).toContain('国谈药断点定位函');
    expect(result).toContain('测试医院');
    expect(result).toContain('GTY001001');
    // 不应包含 Markdown 标题标记
    expect(result).not.toMatch(/^#{1,3}\s/m);
    // 不应包含加粗标记
    expect(result).not.toContain('**');
    // 应有表格边框
    expect(result).toContain('┌');
    expect(result).toContain('└');
  });

  it('应处理空断点函件', () => {
    const chainResult = makeEmptyChainResult();
    const summary = makeSummary(chainResult);
    const config: LetterConfig = { drugCode: 'GTY001001', drugName: '测试药品A' };
    const md = generateBreakpointLetter(chainResult, summary, config);
    const result = formatPlainText(md);
    expect(result).toContain('GTY001001');
    expect(result).toContain('测试药品A');
    expect(result).not.toContain('**');
  });
});

describe('formatLetter', () => {
  it('应输出 Markdown 格式（默认）', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const config: LetterConfig = { drugCode: 'GTY001001', drugName: '测试药品A' };
    const result = formatLetter(chainResult, summary, config);
    expect(result).toContain('# 国谈药断点定位函');
    expect(result).toContain('---');
  });

  it('应输出纯文本格式（format: txt）', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const config: LetterConfig = { drugCode: 'GTY001001', drugName: '测试药品A' };
    const result = formatLetter(chainResult, summary, config, { format: 'txt' });
    expect(result).not.toContain('# 国谈药');
    expect(result).toContain('国谈药断点定位函');
    expect(result).toContain('GTY001001');
  });

  it('应正确传递 hospitalName 参数', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const config: LetterConfig = { drugCode: 'GTY001001', drugName: '测试药品A', hospitalName: 'XX市人民医院' };
    const result = formatLetter(chainResult, summary, config);
    expect(result).toContain('XX市人民医院');
  });

  it('应支持 FormatOptions 格式', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const config: LetterConfig = { drugCode: 'GTY001001' };
    const md = formatLetter(chainResult, summary, config, { format: 'md' });
    const txt = formatLetter(chainResult, summary, config, { format: 'txt' });
    expect(md).not.toBe(txt);
    expect(md).toContain('# ');
    expect(txt).not.toContain('# ');
  });
});

describe('writeLetterFile（单元测试 — 不写入磁盘）', () => {
  it('formatLetter 在 txt 模式不包含 Markdown 语法', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const config: LetterConfig = { drugCode: 'GTY001001' };
    const result = formatLetter(chainResult, summary, config, { format: 'txt' });
    // 纯文本不应有 Markdown 表格分隔行
    const lines = result.split('\n');
    const mdSepLines = lines.filter((l) => /^\|[-| ]+\|$/.test(l));
    expect(mdSepLines.length).toBe(0);
  });

  it('formatMarkdown 不应改变有效 Markdown 语义', () => {
    const md = '# 标题\n\n文本内容\n\n| 左 | 右 |\n|----|----|\n| a | b |';
    // 两次应用应幂等
    const once = formatMarkdown(md);
    const twice = formatMarkdown(once);
    expect(twice).toBe(once);
  });

  it('formatPlainText 在空字符串时返回空字符串（仅空白）', () => {
    const result = formatPlainText('');
    expect(result.trim()).toBe('');
  });
});
