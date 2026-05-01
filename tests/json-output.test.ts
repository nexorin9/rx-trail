import { describe, it, expect } from 'vitest';
import { ChainResult, BreakpointSummary } from '../src/types/index.js';
import { formatAsJson, parseJsonOutput, JsonOutput, JsonStep } from '../src/cli/json-output.js';

function makeChainResult(overrides?: Partial<ChainResult>): ChainResult {
  return {
    drugCode: 'GTY001001',
    steps: [
      {
        stage: 'directory',
        drugCode: 'GTY001001',
        drugName: '帕博利珠单抗',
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
        monthlyPrescriptionCount: 45,
        prescribingDepartments: ['肿瘤科', '呼吸科'],
        hasExternalPrescription: false,
        trend: 'stable',
        breakpoints: [],
      },
      {
        stage: 'dispense',
        totalPrescriptions: 40,
        completedDispenseCount: 38,
        completionRate: 0.95,
        pendingPickupIds: ['RX002', 'RX015'],
        avgDispenseDelayHours: 18,
        breakpoints: [],
      },
    ],
    allBreakpoints: [],
    severityCounts: { critical: 0, major: 0, minor: 0, info: 0 },
    durationMs: 123,
    ...overrides,
  };
}

function makeBreakpointSummary(overrides?: Partial<BreakpointSummary>): BreakpointSummary {
  return {
    totalBreakpoints: 0,
    bySeverity: { critical: 0, major: 0, minor: 0, info: 0 },
    byDepartment: {},
    byStage: {},
    priorityBreakpoints: [],
    recommendedActions: [],
    ...overrides,
  };
}

describe('formatAsJson', () => {
  it('should produce valid JSON string', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary);
    expect(() => JSON.parse(json)).not.toThrow();
  });

  it('should include drugCode and detectedAt', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.drugCode).toBe('GTY001001');
    expect(parsed.detectedAt).toBeTruthy();
    expect(() => new Date(parsed.detectedAt)).not.toThrow();
  });

  it('should include durationMs', () => {
    const result = makeChainResult({ durationMs: 456 });
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.durationMs).toBe(456);
  });

  it('should include 4 steps with correct stepNames', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.steps).toHaveLength(4);
    expect(parsed.steps[0].stepName).toBe('目录状态');
    expect(parsed.steps[1].stepName).toBe('库存状态');
    expect(parsed.steps[2].stepName).toBe('处方状态');
    expect(parsed.steps[3].stepName).toBe('发药闭环');
  });

  it('should include stage field in each step', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.steps[0].stage).toBe('directory');
    expect(parsed.steps[1].stage).toBe('inventory');
    expect(parsed.steps[2].stage).toBe('prescription');
    expect(parsed.steps[3].stage).toBe('dispense');
  });

  it('should set status to 正常 when no breakpoints', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    for (const step of parsed.steps) {
      expect(step.status).toBe('正常');
    }
  });

  it('should set status to 异常 when non-critical breakpoints exist', () => {
    const result = makeChainResult();
    result.steps[1] = {
      ...result.steps[1] as any,
      breakpoints: [
        {
          stage: 'inventory' as const,
          breakpointType: 'low-stock' as any,
          severity: 'minor' as const,
          description: '库存量低于安全库存',
          responsibleDepartment: '药剂科',
          suggestedAction: '启动采购',
        },
      ],
    };
    result.allBreakpoints = [...result.steps.flatMap((s: any) => s.breakpoints)];
    result.severityCounts = { critical: 0, major: 0, minor: 1, info: 0 };
    const summary = makeBreakpointSummary({
      totalBreakpoints: 1,
      bySeverity: { critical: 0, major: 0, minor: 1, info: 0 },
    });
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.steps[0].status).toBe('正常');
    expect(parsed.steps[1].status).toBe('异常');
    expect(parsed.steps[2].status).toBe('正常');
    expect(parsed.steps[3].status).toBe('正常');
  });

  it('should set status to 严重 when critical breakpoints exist', () => {
    const result = makeChainResult();
    result.steps[0] = {
      ...result.steps[0] as any,
      breakpoints: [
        {
          stage: 'directory' as const,
          breakpointType: 'directory-missing',
          severity: 'critical' as const,
          description: '药品不在目录中',
          responsibleDepartment: '医保办',
          suggestedAction: '更新目录',
        },
      ],
    };
    result.allBreakpoints = [...result.steps.flatMap((s: any) => s.breakpoints)];
    result.severityCounts = { critical: 1, major: 0, minor: 0, info: 0 };
    const summary = makeBreakpointSummary({
      totalBreakpoints: 1,
      bySeverity: { critical: 1, major: 0, minor: 0, info: 0 },
    });
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.steps[0].status).toBe('严重');
  });

  it('should include breakpoint details with all fields', () => {
    const bp = {
      stage: 'inventory' as const,
      breakpointType: 'out-of-stock',
      severity: 'critical' as const,
      description: '库存不足',
      responsibleDepartment: '药剂科',
      suggestedAction: '启动紧急采购',
    };
    const result = makeChainResult();
    result.steps[1] = { ...result.steps[1] as any, breakpoints: [bp] };
    result.allBreakpoints = [bp];
    result.severityCounts = { critical: 1, major: 0, minor: 0, info: 0 };
    const summary = makeBreakpointSummary({
      totalBreakpoints: 1,
      bySeverity: { critical: 1, major: 0, minor: 0, info: 0 },
    });
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    const stepBp = parsed.steps[1].breakpoints[0];
    expect(stepBp.breakpointType).toBe('out-of-stock');
    expect(stepBp.severity).toBe('critical');
    expect(stepBp.description).toBe('库存不足');
    expect(stepBp.responsibleDepartment).toBe('药剂科');
    expect(stepBp.suggestedAction).toBe('启动紧急采购');
  });

  it('should include summary with total, bySeverity, byDepartment', () => {
    const result = makeChainResult({
      severityCounts: { critical: 1, major: 2, minor: 3, info: 4 },
    });
    const summary = makeBreakpointSummary({
      totalBreakpoints: 10,
      bySeverity: { critical: 1, major: 2, minor: 3, info: 4 },
      byDepartment: { 药剂科: 3, 医保办: 2, 医务科: 1 },
    });
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.summary.total).toBe(10);
    expect(parsed.summary.bySeverity).toEqual({ critical: 1, major: 2, minor: 3, info: 4 });
    expect(parsed.summary.byDepartment).toEqual({ 药剂科: 3, 医保办: 2, 医务科: 1 });
  });

  it('should handle empty department mapping', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary({ byDepartment: {} });
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.summary.byDepartment).toEqual({});
  });

  it('should support pretty printing with indentation', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary, true);
    // Pretty-printed JSON has newlines between fields
    expect(json).toContain('\n');
    expect(json).toContain('  ');
  });

  it('should be compact by default (no pretty)', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary, false);
    // Compact JSON has no extra whitespace
    const compact = JSON.stringify(JSON.parse(json));
    expect(json).toBe(compact);
  });

  it('should handle steps with multiple breakpoints', () => {
    const bps = [
      {
        stage: 'directory' as const,
        breakpointType: 'not-dual-channel',
        severity: 'major' as const,
        description: '未标注双通道',
        responsibleDepartment: '医保办',
        suggestedAction: '更新标识',
      },
      {
        stage: 'directory' as const,
        breakpointType: 'catalog-version-mismatch',
        severity: 'minor' as const,
        description: '目录版本不匹配',
        responsibleDepartment: '信息科',
        suggestedAction: '更新版本',
      },
    ];
    const result = makeChainResult();
    result.steps[0] = { ...result.steps[0] as any, breakpoints: bps };
    result.allBreakpoints = bps;
    result.severityCounts = { critical: 0, major: 1, minor: 1, info: 0 };
    const summary = makeBreakpointSummary({
      totalBreakpoints: 2,
      bySeverity: { critical: 0, major: 1, minor: 1, info: 0 },
    });
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.steps[0].breakpoints).toHaveLength(2);
    expect(parsed.steps[0].status).toBe('异常');
  });

  it('should not throw on empty breakpoints list', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    expect(() => formatAsJson(result, summary)).not.toThrow();
  });

  it('should include empty breakpoints array for steps without issues', () => {
    const result = makeChainResult();
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    for (const step of parsed.steps) {
      expect(Array.isArray(step.breakpoints)).toBe(true);
      expect(step.breakpoints).toHaveLength(0);
    }
  });

  it('should use stage name fallback for unknown stage', () => {
    const result = makeChainResult();
    (result.steps[0] as any).stage = 'unknown-stage';
    const summary = makeBreakpointSummary();
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.steps[0].stepName).toBe('unknown-stage');
  });
});

describe('parseJsonOutput', () => {
  it('should round-trip formatAsJson output', () => {
    const result = makeChainResult({
      severityCounts: { critical: 1, major: 0, minor: 0, info: 0 },
    });
    const summary = makeBreakpointSummary({
      totalBreakpoints: 1,
      bySeverity: { critical: 1, major: 0, minor: 0, info: 0 },
      byDepartment: { 药剂科: 1 },
    });
    const json = formatAsJson(result, summary);
    const parsed = parseJsonOutput(json);
    expect(parsed.drugCode).toBe(result.drugCode);
    expect(parsed.steps).toHaveLength(result.steps.length);
    expect(parsed.summary.total).toBe(summary.totalBreakpoints);
  });

  it('should throw on invalid JSON input', () => {
    expect(() => parseJsonOutput('not-json')).toThrow();
  });
});
