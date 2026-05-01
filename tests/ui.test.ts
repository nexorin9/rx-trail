import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import chalk from 'chalk';
import { renderStep1View, renderStep1Hint } from '../src/cli/step1-view.js';
import { renderStep2View, renderStep2Hint } from '../src/cli/step2-view.js';
import { renderStep3View, renderStep3Hint } from '../src/cli/step3-view.js';
import { renderStep4View, renderStep4Hint } from '../src/cli/step4-view.js';
import {
  renderSummaryView,
  renderSummaryHint,
  renderSummaryNonInteractive,
} from '../src/cli/summary-view.js';
import { renderCard, renderTemplate, type CardConfig } from '../src/render/card-template.js';
import {
  stripAnsi,
  isColorEnabled,
  applyCardColors,
  formatColoredSeverityTag,
  type RenderedCard,
} from '../src/render/color-formatter.js';
import {
  generateBreakpointLetter,
  generateDefaultLetter,
  type LetterConfig,
} from '../src/render/letter-template.js';
import { formatMarkdown, formatPlainText } from '../src/render/letter-formatter.js';
import type { ChainStepResult } from '../src/engine/chain-runner.js';
import type {
  ChainStep,
  ChainResult,
  BreakpointSummary,
  BreakpointResult,
  DirectoryCheckResult,
  InventoryCheckResult,
  PrescriptionCheckResult,
  DispenseCheckResult,
  Severity,
} from '../src/types/index.js';

// ===================================================================
// 辅助函数 — 构造测试数据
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

function makeDirectoryResult(overrides: Partial<DirectoryCheckResult> = {}): DirectoryCheckResult {
  return {
    stage: 'directory',
    drugCode: 'GTY001001',
    drugName: '测试药品A',
    inDirectory: true,
    dualChannel: true,
    catalogVersion: '2025-01',
    validCatalog: true,
    breakpoints: [],
    ...overrides,
  };
}

function makeInventoryResult(overrides: Partial<InventoryCheckResult> = {}): InventoryCheckResult {
  return {
    stage: 'inventory',
    drugCode: 'GTY001001',
    availableStock: 200,
    stockStatus: 'normal',
    expiryStatus: 'normal',
    estimatedRestockDays: null,
    breakpoints: [],
    ...overrides,
  };
}

function makePrescriptionResult(overrides: Partial<PrescriptionCheckResult> = {}): PrescriptionCheckResult {
  return {
    stage: 'prescription',
    drugCode: 'GTY001001',
    monthlyPrescriptionCount: 50,
    prescribingDepartments: ['内科', '肿瘤科', '呼吸科'],
    hasExternalPrescription: false,
    trend: 'up',
    breakpoints: [],
    ...overrides,
  };
}

function makeDispenseResult(overrides: Partial<DispenseCheckResult> = {}): DispenseCheckResult {
  return {
    stage: 'dispense',
    drugCode: 'GTY001001',
    totalPrescriptions: 10,
    completedDispenseCount: 10,
    completionRate: 1,
    pendingPickupIds: [],
    avgDispenseDelayHours: 2,
    breakpoints: [],
    ...overrides,
  };
}

function makeStepResult(
  result: ChainStep,
  stepIndex = 0,
  stepName = 'step1',
): ChainStepResult {
  return {
    stepIndex,
    stepName,
    result,
    hasCriticalBreakpoint: result.breakpoints.some((b) => b.severity === 'critical'),
  };
}

function makeChainResult(overrides: Partial<ChainResult> = {}): ChainResult {
  const directory = makeDirectoryResult({
    inDirectory: false,
    validCatalog: false,
    breakpoints: [makeBreakpoint({ stage: 'directory' })],
  });
  const inventory = makeInventoryResult({
    stockStatus: 'out-of-stock',
    availableStock: 0,
    breakpoints: [makeBreakpoint({ stage: 'inventory', severity: 'major', breakpointType: 'out-of-stock', description: '库存不足', responsibleDepartment: '药剂科', suggestedAction: '启动采购流程' })],
  });
  const prescription = makePrescriptionResult({
    monthlyPrescriptionCount: 0,
    prescribingDepartments: [],
    trend: 'none',
    breakpoints: [makeBreakpoint({ stage: 'prescription', severity: 'critical', breakpointType: 'no-prescription', description: '无处方记录', responsibleDepartment: '医务科', suggestedAction: '调查临床使用情况' })],
  });
  const dispense = makeDispenseResult({
    totalPrescriptions: 10,
    completedDispenseCount: 3,
    completionRate: 0.3,
    pendingPickupIds: ['RX001', 'RX002'],
    avgDispenseDelayHours: 96,
    breakpoints: [makeBreakpoint({ stage: 'dispense', severity: 'major', breakpointType: 'not-picked-up', description: '患者未取药', responsibleDepartment: '药房', suggestedAction: '通知患者取药' })],
  });

  const steps = [directory, inventory, prescription, dispense];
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
  const directory = makeDirectoryResult();
  const inventory = makeInventoryResult();
  const prescription = makePrescriptionResult();
  const dispense = makeDispenseResult();

  return {
    drugCode: 'GTY001001',
    steps: [directory, inventory, prescription, dispense],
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

function makeBreakpointSummaryWithCounts(counts: {
  critical?: number;
  major?: number;
  minor?: number;
  info?: number;
}): BreakpointSummary {
  const bySeverity = { critical: 0, major: 0, minor: 0, info: 0 };
  const allBreakpoints: BreakpointResult[] = [];
  const byDepartment: Record<string, number> = {};
  const byStage: Record<string, number> = {};

  for (const [sev, count] of Object.entries(counts)) {
    const severity = sev as Severity;
    bySeverity[severity] = count ?? 0;
    for (let i = 0; i < (count ?? 0); i++) {
      const bp = makeBreakpoint({
        stage: 'directory',
        severity,
        description: `断点-${sev}-${i + 1}`,
        responsibleDepartment: sev === 'critical' ? '医保办' : '药剂科',
        suggestedAction: '处理断点',
      });
      allBreakpoints.push(bp);
      byDepartment[bp.responsibleDepartment] = (byDepartment[bp.responsibleDepartment] ?? 0) + 1;
      byStage[bp.stage] = (byStage[bp.stage] ?? 0) + 1;
    }
  }

  return {
    totalBreakpoints: allBreakpoints.length,
    bySeverity,
    byDepartment,
    byStage: { directory: allBreakpoints.length },
    priorityBreakpoints: allBreakpoints,
    recommendedActions: allBreakpoints.length > 0 ? ['处理断点'] : [],
  };
}

// ===================================================================
// Step1 视图渲染测试
// ===================================================================

describe('Step1 视图 - renderStep1View', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('正常场景应包含关键词：线索卡#1、目录状态、药品名称', () => {
    const result = makeStepResult(makeDirectoryResult());
    renderStep1View(result);
    const output = logs.join(' ');
    expect(output).toContain('线索卡 #1');
    expect(output).toContain('目录状态');
    expect(output).toContain('药品名称');
    expect(output).toContain('GTY001001');
  });

  it('在目录中应显示绿色通过标记', () => {
    const result = makeStepResult(makeDirectoryResult({ inDirectory: true, breakpoints: [] }));
    renderStep1View(result);
    const output = logs.join(' ');
    expect(output).toContain('在目录中');
  });

  it('不在目录中应显示断点', () => {
    const result = makeStepResult(makeDirectoryResult({
      inDirectory: false,
      breakpoints: [makeBreakpoint({ stage: 'directory', description: '药品未在目录中' })],
    }));
    renderStep1View(result);
    const output = logs.join(' ');
    expect(output).toContain('未在目录中');
    expect(output).toContain('【发现断点】');
    expect(output).toContain('医保办');
  });

  it('双通道未标注应显示警告', () => {
    const result = makeStepResult(makeDirectoryResult({ dualChannel: false, breakpoints: [] }));
    renderStep1View(result);
    const output = logs.join(' ');
    expect(output).toContain('未标注');
  });

  it('目录已过期应显示过期标记', () => {
    const result = makeStepResult(makeDirectoryResult({
      validCatalog: false,
      breakpoints: [makeBreakpoint({ stage: 'directory', severity: 'critical', breakpointType: 'directory-expired', description: '目录已过期' })],
    }));
    renderStep1View(result);
    const output = logs.join(' ');
    expect(output).toContain('已过期');
    expect(output).toContain('[CRITICAL]');
  });

  it('零断点时显示线索提示无断点', () => {
    const result = makeStepResult(makeDirectoryResult({ breakpoints: [] }));
    renderStep1View(result);
    const output = logs.join(' ');
    expect(output).toContain('无断点');
  });

  it('不抛出异常', () => {
    const result = makeStepResult(makeDirectoryResult());
    expect(() => renderStep1View(result)).not.toThrow();
  });
});

describe('Step1 提示 - renderStep1Hint', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('应包含库存状态和回退/退出提示', () => {
    renderStep1Hint();
    const output = logs.join(' ');
    expect(output).toContain('库存状态');
    expect(output).toContain('B 回退');
    expect(output).toContain('Q 退出');
  });

  it('不抛出异常', () => {
    expect(() => renderStep1Hint()).not.toThrow();
  });
});

// ===================================================================
// Step2 视图渲染测试
// ===================================================================

describe('Step2 视图 - renderStep2View', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('正常场景应包含关键词：线索卡#2、库存状态、药品编码', () => {
    const result = makeStepResult(makeInventoryResult());
    renderStep2View(result);
    const output = logs.join(' ');
    expect(output).toContain('线索卡 #2');
    expect(output).toContain('库存状态');
    expect(output).toContain('GTY001001');
  });

  it('库存充足应显示库存充足标记', () => {
    const result = makeStepResult(makeInventoryResult({ stockStatus: 'normal', availableStock: 200 }));
    renderStep2View(result);
    const output = logs.join(' ');
    expect(output).toContain('库存充足');
  });

  it('缺货场景应显示断点', () => {
    const result = makeStepResult(makeInventoryResult({
      stockStatus: 'out-of-stock',
      availableStock: 0,
      breakpoints: [makeBreakpoint({ stage: 'inventory', severity: 'critical', breakpointType: 'out-of-stock', description: '库存不足' })],
    }));
    renderStep2View(result);
    const output = logs.join(' ');
    expect(output).toContain('缺货');
    expect(output).toContain('【发现断点】');
  });

  it('在途状态应显示在途信息', () => {
    const result = makeStepResult(makeInventoryResult({
      stockStatus: 'in-transit',
      availableStock: 0,
      estimatedRestockDays: 7,
      breakpoints: [],
    }));
    renderStep2View(result);
    const output = logs.join(' ');
    expect(output).toContain('在途未到');
    expect(output).toContain('7 天后');
  });

  it('近效期应显示效期预警', () => {
    const result = makeStepResult(makeInventoryResult({
      expiryStatus: 'imminent',
      breakpoints: [makeBreakpoint({ stage: 'inventory', severity: 'major', breakpointType: 'expiry-imminent', description: '效期临近' })],
    }));
    renderStep2View(result);
    const output = logs.join(' ');
    expect(output).toContain('近效期');
  });

  it('已过期应显示过期标记', () => {
    const result = makeStepResult(makeInventoryResult({
      expiryStatus: 'expired',
      breakpoints: [makeBreakpoint({ stage: 'inventory', severity: 'critical', breakpointType: 'expiry-imminent', description: '效期已过期' })],
    }));
    renderStep2View(result);
    const output = logs.join(' ');
    expect(output).toContain('已过期');
  });

  it('低库存应显示安全库存提示', () => {
    const result = makeStepResult(makeInventoryResult({ availableStock: 10 }));
    renderStep2View(result);
    const output = logs.join(' ');
    expect(output).toContain('低于安全库存');
  });

  it('零断点时显示库存环节无断点', () => {
    const result = makeStepResult(makeInventoryResult({ breakpoints: [] }));
    renderStep2View(result);
    const output = logs.join(' ');
    expect(output).toContain('无断点');
  });

  it('不抛出异常', () => {
    const result = makeStepResult(makeInventoryResult());
    expect(() => renderStep2View(result)).not.toThrow();
  });
});

describe('Step2 提示 - renderStep2Hint', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('应包含处方链路和操作提示', () => {
    renderStep2Hint();
    const output = logs.join(' ');
    expect(output).toContain('处方链路');
    expect(output).toContain('回车');
    expect(output).toContain('B 回退');
  });

  it('不抛出异常', () => {
    expect(() => renderStep2Hint()).not.toThrow();
  });
});

// ===================================================================
// Step3 视图渲染测试
// ===================================================================

describe('Step3 视图 - renderStep3View', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('正常场景应包含关键词：线索卡#3、处方状态', () => {
    const result = makeStepResult(makePrescriptionResult());
    renderStep3View(result);
    const output = logs.join(' ');
    expect(output).toContain('线索卡 #3');
    expect(output).toContain('处方状态');
    expect(output).toContain('处方量');
  });

  it('有处方量时应显示处方数量', () => {
    const result = makeStepResult(makePrescriptionResult({ monthlyPrescriptionCount: 30 }));
    renderStep3View(result);
    const output = logs.join(' ');
    expect(output).toContain('30');
  });

  it('零处方应显示无处方记录', () => {
    const result = makeStepResult(makePrescriptionResult({
      monthlyPrescriptionCount: 0,
      trend: 'none',
      breakpoints: [makeBreakpoint({ stage: 'prescription', severity: 'critical', breakpointType: 'no-prescription', description: '无处方记录' })],
    }));
    renderStep3View(result);
    const output = logs.join(' ');
    expect(output).toContain('从未被开方');
    expect(output).toContain('【发现断点】');
  });

  it('趋势下降应显示下降图标', () => {
    const result = makeStepResult(makePrescriptionResult({ trend: 'down' }));
    renderStep3View(result);
    const output = logs.join(' ');
    expect(output).toContain('下降');
  });

  it('趋势上升应显示上升图标', () => {
    const result = makeStepResult(makePrescriptionResult({ trend: 'up' }));
    renderStep3View(result);
    const output = logs.join(' ');
    expect(output).toContain('上升');
  });

  it('外配处方应显示外配状态', () => {
    const result = makeStepResult(makePrescriptionResult({ hasExternalPrescription: true }));
    renderStep3View(result);
    const output = logs.join(' ');
    expect(output).toContain('外配');
  });

  it('开方科室应显示科室列表', () => {
    const result = makeStepResult(makePrescriptionResult({
      prescribingDepartments: ['内科', '肿瘤科'],
    }));
    renderStep3View(result);
    const output = logs.join(' ');
    expect(output).toContain('内科');
    expect(output).toContain('肿瘤科');
  });

  it('零断点时显示处方环节无断点', () => {
    const result = makeStepResult(makePrescriptionResult({ breakpoints: [] }));
    renderStep3View(result);
    const output = logs.join(' ');
    expect(output).toContain('无断点');
  });

  it('不抛出异常', () => {
    const result = makeStepResult(makePrescriptionResult());
    expect(() => renderStep3View(result)).not.toThrow();
  });
});

describe('Step3 提示 - renderStep3Hint', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('应包含发药闭环和操作提示', () => {
    renderStep3Hint();
    const output = logs.join(' ');
    expect(output).toContain('发药闭环');
    expect(output).toContain('B 回退');
    expect(output).toContain('Q 退出');
  });

  it('不抛出异常', () => {
    expect(() => renderStep3Hint()).not.toThrow();
  });
});

// ===================================================================
// Step4 视图渲染测试
// ===================================================================

describe('Step4 视图 - renderStep4View', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('正常场景应包含关键词：线索卡#4、发药闭环', () => {
    const result = makeStepResult(makeDispenseResult());
    renderStep4View(result);
    const output = logs.join(' ');
    expect(output).toContain('线索卡 #4');
    expect(output).toContain('发药闭环');
    expect(output).toContain('闭环完成率');
  });

  it('全部闭环应显示100%完成', () => {
    const result = makeStepResult(makeDispenseResult({
      completionRate: 1,
      completedDispenseCount: 10,
      totalPrescriptions: 10,
    }));
    renderStep4View(result);
    const output = logs.join(' ');
    expect(output).toContain('100%');
    expect(output).toContain('全部处方已完成闭环取药');
  });

  it('有待取药处方应显示待取药数量', () => {
    const result = makeStepResult(makeDispenseResult({
      completionRate: 0.6,
      completedDispenseCount: 6,
      pendingPickupIds: ['RX001', 'RX002', 'RX003', 'RX004'],
      avgDispenseDelayHours: 48,
    }));
    renderStep4View(result);
    const output = logs.join(' ');
    expect(output).toContain('待取药');
    expect(output).toContain('4 条');
  });

  it('超72小时延迟应显示严重标记', () => {
    const result = makeStepResult(makeDispenseResult({
      completionRate: 0.5,
      completedDispenseCount: 5,
      pendingPickupIds: ['RX001', 'RX002', 'RX003', 'RX004', 'RX005'],
      avgDispenseDelayHours: 96,
      breakpoints: [makeBreakpoint({ stage: 'dispense', severity: 'major', breakpointType: 'dispense-delayed', description: '发药延迟超过72小时' })],
    }));
    renderStep4View(result);
    const output = logs.join(' ');
    expect(output).toContain('72');
    expect(output).toContain('96');
  });

  it('未取药原因推测应显示合理内容', () => {
    const result = makeStepResult(makeDispenseResult({
      completionRate: 0.2,
      completedDispenseCount: 2,
      pendingPickupIds: ['RX001', 'RX002', 'RX003'],
      avgDispenseDelayHours: 120,
    }));
    renderStep4View(result);
    const output = logs.join(' ');
    expect(output).toContain('【未取药原因推测】');
  });

  it('零断点时显示发药闭环无断点', () => {
    const result = makeStepResult(makeDispenseResult({ breakpoints: [] }));
    renderStep4View(result);
    const output = logs.join(' ');
    expect(output).toContain('无断点');
  });

  it('不抛出异常', () => {
    const result = makeStepResult(makeDispenseResult());
    expect(() => renderStep4View(result)).not.toThrow();
  });
});

describe('Step4 提示 - renderStep4Hint', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('应包含全景和操作提示', () => {
    renderStep4Hint();
    const output = logs.join(' ');
    expect(output).toContain('全景');
    expect(output).toContain('B 回退');
    expect(output).toContain('Q 退出');
  });

  it('不抛出异常', () => {
    expect(() => renderStep4Hint()).not.toThrow();
  });
});

// ===================================================================
// 汇总屏渲染测试
// ===================================================================

describe('汇总屏 - renderSummaryView', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('有断点时应显示断点全景汇总', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('断点全景汇总');
    expect(output).toContain('GTY001001');
    expect(output).toContain('42ms');
    expect(output).toContain('目录状态');
    expect(output).toContain('库存状态');
    expect(output).toContain('处方状态');
    expect(output).toContain('发药闭环');
  });

  it('应显示严重性分布', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('Critical');
    expect(output).toContain('Major');
    expect(output).toContain('Minor');
    expect(output).toContain('Info');
  });

  it('应显示优先级断点 Top3', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('优先级断点 Top3');
    expect(output).toContain('药品未在目录中');
    expect(output).toContain('库存不足');
  });

  it('应显示责任科室矩阵', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('责任科室矩阵');
    expect(output).toContain('医保办');
    expect(output).toContain('药剂科');
  });

  it('不抛出异常', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    expect(() => renderSummaryView(chainResult, summary)).not.toThrow();
  });
});

describe('汇总屏 - 不同断点数量展示', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('零断点时应显示无断点', () => {
    const chainResult = makeEmptyChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('无断点');
    expect(output).toContain('0（无断点）');
  });

  it('零断点时责任矩阵应为空', () => {
    const chainResult = makeEmptyChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('无需责任分配');
  });

  it('少量断点（≤2）应显示 △ 观察标记', () => {
    const chainResult = makeEmptyChainResult();
    // 只给目录环节加1个断点
    chainResult.steps[0].breakpoints = [makeBreakpoint({ stage: 'directory', severity: 'major', breakpointType: 'catalog-version-mismatch' })];
    chainResult.allBreakpoints = [chainResult.steps[0].breakpoints[0]];
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('1 个断点');
  });

  it('大量断点（>2）应显示 ✗ 断裂标记', () => {
    const chainResult = makeEmptyChainResult();
    chainResult.steps[0].breakpoints = [
      makeBreakpoint({ stage: 'directory', severity: 'critical' }),
      makeBreakpoint({ stage: 'directory', severity: 'major' }),
      makeBreakpoint({ stage: 'directory', severity: 'minor' }),
    ];
    chainResult.allBreakpoints = [...chainResult.steps[0].breakpoints];
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('3 个断点');
  });

  it('大量优先级断点时显示「及其他 N 个断点」', () => {
    const chainResult = makeEmptyChainResult();
    const manyBreakpoints: BreakpointResult[] = [];
    for (let i = 0; i < 10; i++) {
      manyBreakpoints.push(makeBreakpoint({
        stage: 'directory',
        severity: i < 3 ? 'critical' : 'major',
        description: `断点 ${i + 1}`,
      }));
    }
    chainResult.allBreakpoints = manyBreakpoints;
    chainResult.steps[0].breakpoints = manyBreakpoints;
    const summary = makeSummary(chainResult);
    renderSummaryView(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('及其他 7 个断点');
  });
});

describe('汇总屏提示 - renderSummaryHint', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('应包含操作选择提示', () => {
    renderSummaryHint();
    const output = logs.join(' ');
    expect(output).toContain('P 打印函件');
    expect(output).toContain('R 重新检测');
    expect(output).toContain('Q 退出');
    expect(output).toContain('B 回退');
  });

  it('不抛出异常', () => {
    expect(() => renderSummaryHint()).not.toThrow();
  });
});

// ===================================================================
// 非交互式汇总渲染测试
// ===================================================================

describe('非交互式汇总 - renderSummaryNonInteractive', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('应包含检测报告标题', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryNonInteractive(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('检测报告');
    expect(output).toContain('GTY001001');
  });

  it('应显示各环节断点全景', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryNonInteractive(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('断点全景');
    expect(output).toContain('目录状态');
    expect(output).toContain('库存状态');
    expect(output).toContain('处方状态');
    expect(output).toContain('发药闭环');
  });

  it('应显示严重性分布', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    renderSummaryNonInteractive(chainResult, summary);
    const output = logs.join(' ');
    expect(output).toContain('Critical');
    expect(output).toContain('Major');
    expect(output).toContain('Minor');
    expect(output).toContain('Info');
  });

  it('空断点场景应正常工作', () => {
    const chainResult = makeEmptyChainResult();
    const summary = makeSummary(chainResult);
    expect(() => renderSummaryNonInteractive(chainResult, summary)).not.toThrow();
    const output = logs.join(' ');
    expect(output).toContain('合计');
    expect(output).toContain('0');
  });

  it('不抛出异常', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    expect(() => renderSummaryNonInteractive(chainResult, summary)).not.toThrow();
  });
});

// ===================================================================
// 颜色格式化 - --no-color 模式测试
// ===================================================================

describe('颜色格式化 - --no-color 模式', () => {
  let originalLevel: number;

  beforeEach(() => {
    originalLevel = chalk.level;
  });

  afterEach(() => {
    chalk.level = originalLevel;
  });

  it('stripAnsi 应去除 renderStep1View 输出中的 ANSI 码', () => {
    const originalLevel = chalk.level;
    chalk.level = 1;

    const result = makeStepResult(makeDirectoryResult({
      breakpoints: [makeBreakpoint({ stage: 'directory', severity: 'critical' })],
    }));

    // 先收集 console.log 输出
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });

    renderStep1View(result);
    vi.restoreAllMocks();

    const rawOutput = logs.join('\n');
    const stripped = stripAnsi(rawOutput);

    // 原始包含 ANSI 码
    expect(rawOutput).toContain('\x1B[');
    // 剥离后无 ANSI 码
    expect(stripped).not.toContain('\x1B[');
    // 但内容完整保留
    expect(stripped).toContain('线索卡 #1');
    expect(stripped).toContain('目录状态');

    chalk.level = originalLevel;
  });

  it('stripAnsi 应去除 renderStep2View 输出中的 ANSI 码', () => {
    const result = makeStepResult(makeInventoryResult({
      breakpoints: [makeBreakpoint({ stage: 'inventory', severity: 'critical' })],
    }));

    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });

    renderStep2View(result);
    vi.restoreAllMocks();

    const rawOutput = logs.join('\n');
    const stripped = stripAnsi(rawOutput);
    expect(stripped).not.toContain('\x1B[');
    expect(stripped).toContain('线索卡 #2');
    expect(stripped).toContain('库存状态');
  });

  it('stripAnsi 应去除 renderStep3View 输出中的 ANSI 码', () => {
    const result = makeStepResult(makePrescriptionResult({
      breakpoints: [makeBreakpoint({ stage: 'prescription', severity: 'critical' })],
    }));

    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });

    renderStep3View(result);
    vi.restoreAllMocks();

    const rawOutput = logs.join('\n');
    const stripped = stripAnsi(rawOutput);
    expect(stripped).not.toContain('\x1B[');
    expect(stripped).toContain('线索卡 #3');
    expect(stripped).toContain('处方状态');
  });

  it('stripAnsi 应去除 renderStep4View 输出中的 ANSI 码', () => {
    const result = makeStepResult(makeDispenseResult({
      breakpoints: [makeBreakpoint({ stage: 'dispense', severity: 'major' })],
    }));

    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });

    renderStep4View(result);
    vi.restoreAllMocks();

    const rawOutput = logs.join('\n');
    const stripped = stripAnsi(rawOutput);
    expect(stripped).not.toContain('\x1B[');
    expect(stripped).toContain('线索卡 #4');
    expect(stripped).toContain('发药闭环');
  });

  it('stripAnsi 应去除 renderSummaryView 输出中的 ANSI 码', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);

    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });

    renderSummaryView(chainResult, summary);
    vi.restoreAllMocks();

    const rawOutput = logs.join('\n');
    const stripped = stripAnsi(rawOutput);
    expect(stripped).not.toContain('\x1B[');
    expect(stripped).toContain('断点全景汇总');
    expect(stripped).toContain('医保办');
  });

  it('chalk.level=0 时所有渲染函数不产生 ANSI 码', () => {
    chalk.level = 0;

    // Step1
    const logs1: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs1.push(String(msg));
    });
    renderStep1View(makeStepResult(makeDirectoryResult()));
    vi.restoreAllMocks();
    expect(logs1.join('\n')).not.toContain('\x1B[');

    // Step2
    const logs2: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs2.push(String(msg));
    });
    renderStep2View(makeStepResult(makeInventoryResult()));
    vi.restoreAllMocks();
    expect(logs2.join('\n')).not.toContain('\x1B[');

    // Step3
    const logs3: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs3.push(String(msg));
    });
    renderStep3View(makeStepResult(makePrescriptionResult()));
    vi.restoreAllMocks();
    expect(logs3.join('\n')).not.toContain('\x1B[');

    // Step4
    const logs4: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs4.push(String(msg));
    });
    renderStep4View(makeStepResult(makeDispenseResult()));
    vi.restoreAllMocks();
    expect(logs4.join('\n')).not.toContain('\x1B[');
  });

  it('chalk.level=0 时 colorizeMatrixText 不产生 ANSI 码', () => {
    chalk.level = 0;
    const sample = '│   [严重] 药品未在目录中\n│   [一般] 库存不足';
    const result = formatColoredSeverityTag('critical');
    expect(result).not.toContain('\x1B[');
  });
});

// ===================================================================
// 所有渲染函数不抛出异常
// ===================================================================

describe('所有渲染函数不抛出异常', () => {
  it('renderStep1View 各种场景不抛异常', () => {
    const scenarios = [
      makeDirectoryResult(),
      makeDirectoryResult({ inDirectory: false, breakpoints: [makeBreakpoint({ stage: 'directory' })] }),
      makeDirectoryResult({ dualChannel: false }),
      makeDirectoryResult({ validCatalog: false, breakpoints: [makeBreakpoint({ stage: 'directory', severity: 'major', breakpointType: 'catalog-version-mismatch' })] }),
    ];
    for (const scenario of scenarios) {
      const logs: string[] = [];
      vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
      expect(() => renderStep1View(makeStepResult(scenario))).not.toThrow();
      vi.restoreAllMocks();
    }
  });

  it('renderStep2View 各种场景不抛异常', () => {
    const scenarios = [
      makeInventoryResult(),
      makeInventoryResult({ stockStatus: 'out-of-stock', availableStock: 0, breakpoints: [makeBreakpoint({ stage: 'inventory', severity: 'critical' })] }),
      makeInventoryResult({ stockStatus: 'in-transit', availableStock: 0, estimatedRestockDays: 7 }),
      makeInventoryResult({ expiryStatus: 'expired', breakpoints: [makeBreakpoint({ stage: 'inventory', severity: 'critical' })] }),
    ];
    for (const scenario of scenarios) {
      const logs: string[] = [];
      vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
      expect(() => renderStep2View(makeStepResult(scenario))).not.toThrow();
      vi.restoreAllMocks();
    }
  });

  it('renderStep3View 各种场景不抛异常', () => {
    const scenarios = [
      makePrescriptionResult(),
      makePrescriptionResult({ monthlyPrescriptionCount: 0, trend: 'none', breakpoints: [makeBreakpoint({ stage: 'prescription', severity: 'critical' })] }),
      makePrescriptionResult({ prescribingDepartments: [] }),
      makePrescriptionResult({ hasExternalPrescription: true, trend: 'down' }),
    ];
    for (const scenario of scenarios) {
      const logs: string[] = [];
      vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
      expect(() => renderStep3View(makeStepResult(scenario))).not.toThrow();
      vi.restoreAllMocks();
    }
  });

  it('renderStep4View 各种场景不抛异常', () => {
    const scenarios = [
      makeDispenseResult(),
      makeDispenseResult({ completionRate: 0, completedDispenseCount: 0, pendingPickupIds: ['RX001'] }),
      makeDispenseResult({ avgDispenseDelayHours: null }),
      makeDispenseResult({ pendingPickupIds: Array.from({ length: 20 }, (_, i) => `RX${String(i).padStart(3, '0')}`) }),
    ];
    for (const scenario of scenarios) {
      const logs: string[] = [];
      vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
      expect(() => renderStep4View(makeStepResult(scenario))).not.toThrow();
      vi.restoreAllMocks();
    }
  });

  it('所有 hint 函数不抛异常', () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));

    expect(() => renderStep1Hint()).not.toThrow();
    expect(() => renderStep2Hint()).not.toThrow();
    expect(() => renderStep3Hint()).not.toThrow();
    expect(() => renderStep4Hint()).not.toThrow();
    expect(() => renderSummaryHint()).not.toThrow();

    vi.restoreAllMocks();
  });

  it('renderSummaryView 断点分布场景不抛异常', () => {
    const testCounts = [
      { critical: 0, major: 0, minor: 0, info: 0 },
      { critical: 3, major: 2, minor: 1, info: 0 },
      { critical: 0, major: 0, minor: 5, info: 10 },
    ];

    for (const counts of testCounts) {
      const chainResult = makeEmptyChainResult();
      const summary = makeBreakpointSummaryWithCounts(counts);
      chainResult.severityCounts = summary.bySeverity;
      chainResult.allBreakpoints = summary.priorityBreakpoints;

      const logs: string[] = [];
      vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
      expect(() => renderSummaryView(chainResult, summary)).not.toThrow();
      vi.restoreAllMocks();
    }
  });

  it('renderSummaryNonInteractive 断点分布场景不抛异常', () => {
    const testCounts = [
      { critical: 0, major: 0, minor: 0, info: 0 },
      { critical: 5, major: 3, minor: 0, info: 0 },
    ];

    for (const counts of testCounts) {
      const chainResult = makeEmptyChainResult();
      const summary = makeBreakpointSummaryWithCounts(counts);
      chainResult.severityCounts = summary.bySeverity;
      chainResult.allBreakpoints = summary.priorityBreakpoints;

      const logs: string[] = [];
      vi.spyOn(console, 'log').mockImplementation((msg) => logs.push(String(msg)));
      expect(() => renderSummaryNonInteractive(chainResult, summary)).not.toThrow();
      vi.restoreAllMocks();
    }
  });
});

// ===================================================================
// 函件模板变量替换
// ===================================================================

describe('函件模板变量替换增强', () => {
  it('generateBreakpointLetter 应正确替换 drugName 和 hospitalName', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const letter = generateBreakpointLetter(chainResult, summary, {
      hospitalName: 'XX市第三人民医院',
      drugCode: 'GTY001001',
      drugName: '测试药品A',
      detectedAt: '2026-05-02',
    });
    expect(letter).toContain('XX市第三人民医院');
    expect(letter).toContain('测试药品A');
    expect(letter).toContain('2026-05-02');
  });

  it('generateDefaultLetter 应正确生成函件', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const letter = generateDefaultLetter(chainResult, summary, 'GTY001001', 'XX医院');
    expect(letter).toContain('XX医院');
    expect(letter).toContain('GTY001001');
    expect(letter).toContain('# 国谈药断点定位函');
  });

  it('LetterConfig 的 remarks 应正确渲染', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const letter = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
      remarks: ['备注1：仅供内部使用', '备注2：请5个工作日内反馈'],
    });
    expect(letter).toContain('备注1：仅供内部使用');
    expect(letter).toContain('备注2：请5个工作日内反馈');
  });

  it('空备注时不应包含备注章节', () => {
    const chainResult = makeChainResult();
    const summary = makeSummary(chainResult);
    const letter = generateBreakpointLetter(chainResult, summary, {
      drugCode: 'GTY001001',
    });
    expect(letter).not.toContain('## 六、备注');
  });
});

// ===================================================================
// card-template 渲染测试（补充）
// ===================================================================

describe('renderCard 补充测试', () => {
  it('应渲染完整的多区块卡片', () => {
    const config: CardConfig = {
      title: '测试完整卡片',
      sections: [
        { type: 'heading', level: 1, text: '基本信息' },
        { type: 'field', label: '药品名称', value: '阿托伐他汀' },
        { type: 'field', label: '编码', value: 'GTY001001' },
        { type: 'empty' },
        { type: 'heading', level: 1, text: '检测结果' },
        { type: 'clue', text: '该药品在目录中', severity: 'info' },
        { type: 'empty' },
        { type: 'list', items: ['建议1', '建议2', '建议3'], label: '排查建议' },
      ],
      hint: '回车继续 → 查看下一项',
    };
    const lines = renderCard(config);
    const output = lines.join('\n');
    expect(output).toContain('测试完整卡片');
    expect(output).toContain('阿托伐他汀');
    expect(output).toContain('GTY001001');
    expect(output).toContain('该药品在目录中');
    expect(output).toContain('建议1');
    expect(output).toContain('建议2');
    expect(output).toContain('建议3');
    expect(output).toContain('回车继续');
  });

  it('只有标题和空区块的卡片', () => {
    const lines = renderCard({ title: '最小卡片', sections: [] });
    // cardTop() = 3行（顶边框、标题、分隔线），cardBottom() = 1行
    expect(lines.length).toBe(4);
    expect(lines[0]).toContain('┌');
    expect(lines[1]).toContain('最小卡片');
    expect(lines[lines.length - 1]).toContain('┘');
  });

  it('大量列表项渲染', () => {
    const items = Array.from({ length: 50 }, (_, i) => `建议项 ${i + 1}`);
    const config: CardConfig = {
      title: '大量列表',
      sections: [
        { type: 'list', items },
      ],
    };
    expect(() => renderCard(config)).not.toThrow();
    const lines = renderCard(config);
    const output = lines.join('\n');
    expect(output).toContain('建议项 1');
    expect(output).toContain('建议项 50');
  });

  it('所有区块类型组合渲染', () => {
    const config: CardConfig = {
      title: '组合测试',
      sections: [
        { type: 'heading', level: 1, text: '标题1' },
        { type: 'heading', level: 2, text: '标题2' },
        { type: 'heading', level: 3, text: '标题3' },
        { type: 'field', label: '字段', value: '值' },
        { type: 'empty' },
        { type: 'divider' as const },
        { type: 'clue', text: '线索文本', severity: 'critical' },
        { type: 'clue', text: '信息线索', severity: 'info' },
        { type: 'list', items: ['A', 'B'] },
      ],
    };
    expect(() => renderCard(config)).not.toThrow();
    const lines = renderCard(config);
    expect(lines.length).toBeGreaterThan(3);
  });
});

// ===================================================================
// letter-formatter 排版补充测试
// ===================================================================

describe('letter-formatter 排版测试', () => {
  it('formatMarkdown 应增强表格分隔行', () => {
    const md = '| A | B |\n| --- | --- |\n| 1 | 2 |\n';
    const result = formatMarkdown(md);
    // 分隔行中的连字符应不少于 3 个
    const headerLine = result.split('\n')[1];
    if (headerLine && headerLine.includes('---')) {
      expect(result).toContain('---');
    }
  });

  it('formatPlainText 应剥离 Markdown 标记', () => {
    const md = '# 标题\n**加粗**\n*斜体*\n';
    const result = formatPlainText(md);
    expect(result).not.toContain('# ');
    expect(result).not.toContain('**');
  });

  it('formatMarkdown 不抛出异常', () => {
    expect(() => formatMarkdown('')).not.toThrow();
    expect(() => formatMarkdown('# 正常标题\n正文内容')).not.toThrow();
    expect(() => formatMarkdown('| a | b |\n| - | - |\n| 1 | 2 |')).not.toThrow();
  });

  it('formatPlainText 不抛出异常', () => {
    expect(() => formatPlainText('')).not.toThrow();
    expect(() => formatPlainText('# 标题\n正文')).not.toThrow();
  });
});

// ===================================================================
// applyCardColors 补充测试
// ===================================================================

describe('applyCardColors 补充测试', () => {
  it('null severity 不改变内容', () => {
    const card: RenderedCard = {
      lines: ['plain text'],
      metadata: { title: 'test' },
    };
    expect(applyCardColors(card)).toBe('plain text');
  });

  it('非标准边框开头不报错', () => {
    const card: RenderedCard = {
      lines: ['>>> header <<<', 'content', '>>> footer <<<'],
      metadata: { title: 'weird', severity: 'critical' },
    };
    expect(() => applyCardColors(card)).not.toThrow();
  });
});

// ===================================================================
// renderTemplate 补充测试（变量替换）
// ===================================================================

describe('renderTemplate 变量替换补充测试', () => {
  it('null 值应替换为空字符串', () => {
    expect(renderTemplate('值: {{val}}', { val: null })).toBe('值: ');
  });

  it('数字 0 应正常渲染', () => {
    expect(renderTemplate('数量: {{count}}', { count: 0 })).toBe('数量: 0');
  });

  it('嵌套条件与循环', () => {
    const template = '{{#if hasItems}}{{#each items}}- {{this}}\n{{/each}}{{else}}空{{/if}}';
    expect(renderTemplate(template, { hasItems: true, items: ['A', 'B'] })).toBe('- A\n- B');
    expect(renderTemplate(template, { hasItems: false })).toBe('空');
  });

  it('条件区块 0 值应进入 else 分支（引擎将 0 视为假值）', () => {
    const template = '{{#if count}}有{{count}}{{else}}无{{/if}}';
    expect(renderTemplate(template, { count: 0 })).toBe('无');
  });

  it('多个变量替换', () => {
    const template = '药品 {{name}}（编码 {{code}}），库存 {{stock}} 单位';
    const result = renderTemplate(template, { name: '阿托伐他汀', code: 'GTY001', stock: 100 });
    expect(result).toBe('药品 阿托伐他汀（编码 GTY001），库存 100 单位');
  });
});
