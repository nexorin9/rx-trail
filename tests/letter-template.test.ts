import { describe, it, expect } from 'vitest';
import {
  generateBreakpointLetter,
  generateDefaultLetter,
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
      availableStock: 200,
      stockStatus: 'normal',
      expiryStatus: 'normal',
      estimatedRestockDays: null,
      breakpoints: [],
    },
    {
      stage: 'prescription',
      drugCode: 'GTY001001',
      monthlyPrescriptionCount: 50,
      prescribingDepartments: ['内科', '肿瘤科'],
      hasExternalPrescription: true,
      trend: 'up',
      breakpoints: [],
    },
    {
      stage: 'dispense',
      drugCode: 'GTY001001',
      totalPrescriptions: 10,
      completedDispenseCount: 10,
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
  const bySeverity = { critical: 0, major: 0, minor: 0, info: 0 };
  const byDepartment: Record<string, number> = {};
  const byStage: Record<string, number> = {};

  for (const bp of chainResult.allBreakpoints) {
    bySeverity[bp.severity]++;
    byDepartment[bp.responsibleDepartment] = (byDepartment[bp.responsibleDepartment] ?? 0) + 1;
    byStage[bp.stage] = (byStage[bp.stage] ?? 0) + 1;
  }

  return {
    totalBreakpoints: chainResult.allBreakpoints.length,
    bySeverity,
    byDepartment,
    byStage,
    priorityBreakpoints: chainResult.allBreakpoints,
    recommendedActions: Array.from(new Set(chainResult.allBreakpoints.map((b) => b.suggestedAction).filter(Boolean))),
  };
}

// ===================================================================
// 测试用例
// ===================================================================

describe('generateBreakpointLetter', () => {
  const chainResult = makeChainResult();
  const summary = makeSummary(chainResult);

  it('应生成包含函件标题的 Markdown', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
      hospitalName: 'XX市人民医院',
    });
    expect(md).toContain('# 国谈药断点定位函');
    expect(md).toContain('XX市人民医院');
    expect(md).toContain('**文号**');
  });

  it('应包含药品基本信息表', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('药品基本信息');
    expect(md).toContain('| 药品编码');
    expect(md).toContain('`GTY001001`');
    expect(md).toContain('断点总数');
    expect(md).toContain('| 检测耗时');
  });

  it('应包含断点全景总览表', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('## 二、断点全景总览');
    expect(md).toContain('| 环节 | 状态 | 断点数 |');
    expect(md).toContain('目录状态');
    expect(md).toContain('库存状态');
    expect(md).toContain('处方状态');
    expect(md).toContain('发药闭环');
  });

  it('应包含严重性分布表', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('Critical（严重）');
    expect(md).toContain('Major（一般）');
    expect(md).toContain('Minor（轻微）');
    expect(md).toContain('Info（提示）');
  });

  it('应包含各环节断点明细', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('## 三、各环节断点明细');
    expect(md).toContain('药品未在目录中');
    expect(md).toContain('库存不足');
    expect(md).toContain('无处方记录');
    expect(md).toContain('患者未取药');
  });

  it('各环节断点明细应包含严重性、责任科室、建议动作列', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('| 严重性 | 断点描述 | 责任科室 | 建议动作 |');
    expect(md).toContain('医保办');
    expect(md).toContain('药剂科');
    expect(md).toContain('医务科');
    expect(md).toContain('药房');
  });

  it('应包含责任科室矩阵', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('## 四、责任科室矩阵');
    expect(md).toContain('医保办');
    expect(md).toContain('药剂科');
    expect(md).toContain('医务科');
    expect(md).toContain('药房');
  });

  it('应包含建议动作汇总表', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('## 五、建议动作汇总');
    expect(md).toContain('| 序号 | 建议动作 |');
    expect(md).toContain('核实编码并录入目录');
    expect(md).toContain('启动采购流程');
  });

  it('应包含盖章签收栏', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('**盖章处**');
    expect(md).toContain('**签收栏**');
    expect(md).toContain('（此处加盖公章）');
    expect(md).toContain('| 科室 | 签收人 | 签收日期 | 备注 |');
    expect(md).toContain('| 医保办 |');
    expect(md).toContain('| 药剂科 |');
    expect(md).toContain('| 医务科 |');
    expect(md).toContain('| 信息科 |');
    expect(md).toContain('| 药房 |');
  });

  it('应包含备注节（当提供 remarks 时）', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
      remarks: ['本函件仅供内部流转使用', '请各科室在5个工作日内反馈'],
    });
    expect(md).toContain('## 六、备注');
    expect(md).toContain('本函件仅供内部流转使用');
    expect(md).toContain('请各科室在5个工作日内反馈');
  });

  it('默认 hospitalName 应使用占位符', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('__________ 医院');
  });

  it('应支持自定义文号', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
      docPrefix: 'XX院国谈断点',
      docNumber: 'XX院国谈断点〔20260501〕第3号',
    });
    expect(md).toContain('XX院国谈断点〔20260501〕第3号');
  });

  it('应包含检测科室信息', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('**出具科室**');
    expect(md).toContain('信息科 / 医保办');
  });
});

describe('空断点场景', () => {
  const chainResult = makeEmptyChainResult();
  const summary = makeSummary(chainResult);

  it('应标记各环节为 ✓ 正常', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('该环节未检测到断点，流程正常');
    // 四个环节各有一句
    const normalCount = (md.match(/该环节未检测到断点，流程正常。/g) || []).length;
    expect(normalCount).toBe(4);
  });

  it('无断点时建议动作汇总应为空', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('> 无待执行建议动作。');
    // 空断点时显示 quote 提示，不显示序号表格
    expect(md).not.toContain('| 序号 | 建议动作 |');
  });

  it('无断点时责任矩阵应为空', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('> 无断点，无需责任分配。');
  });

  it('断点总数为 0', () => {
    const md = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(md).toContain('| 断点总数 | 0 |');
  });
});

describe('generateDefaultLetter', () => {
  const chainResult = makeChainResult();
  const summary = makeSummary(chainResult);

  it('应生成函件（便捷函数）', () => {
    const md = generateDefaultLetter(chainResult, summary, 'GTY001001', 'XX医院');
    expect(md).toContain('# 国谈药断点定位函');
    expect(md).toContain('XX医院');
    expect(md).toContain('GTY001001');
  });

  it('不传 hospitalName 时使用占位符', () => {
    const md = generateDefaultLetter(chainResult, summary, 'GTY001001');
    expect(md).toContain('__________ 医院');
  });
});

describe('边界情况', () => {
  it('单断点场景不应抛异常', () => {
    const chainResult = makeChainResult();
    // 只保留一个断点
    chainResult.allBreakpoints = [chainResult.allBreakpoints[0]];
    chainResult.severityCounts = { critical: 1, major: 0, minor: 0, info: 0 };
    const summary = makeSummary(chainResult);
    expect(() =>
      generateBreakpointLetter(chainResult, summary, { drugCode: 'GTY001001' }),
    ).not.toThrow();
  });

  it('大量断点场景不应抛异常', () => {
    const chainResult = makeEmptyChainResult();
    const manyBreakpoints: BreakpointResult[] = [];
    for (let i = 0; i < 20; i++) {
      manyBreakpoints.push(
        makeBreakpoint({
          stage: 'directory',
          description: `测试断点 ${i + 1}`,
          responsibleDepartment: i % 2 === 0 ? '医保办' : '药剂科',
        }),
      );
    }
    chainResult.allBreakpoints = manyBreakpoints;
    chainResult.steps[0].breakpoints = manyBreakpoints;
    chainResult.severityCounts = {
      critical: manyBreakpoints.filter((b) => b.severity === 'critical').length,
      major: manyBreakpoints.filter((b) => b.severity === 'major').length,
      minor: 0,
      info: 0,
    };
    const summary = makeSummary(chainResult);
    expect(() =>
      generateBreakpointLetter(chainResult, summary, { drugCode: 'GTY001001' }),
    ).not.toThrow();
    const md = generateBreakpointLetter(chainResult, summary, { drugCode: 'GTY001001' });
    expect(md).toContain('测试断点 20');
  });
});
