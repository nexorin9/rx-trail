import { describe, it, expect } from 'vitest';
import { analyzeBreakpoints } from '../src/engine/breakpoint-analyzer.js';
import { ChainResult, BreakpointResult, Severity } from '../src/types/index.js';
import { ChainRunner } from '../src/engine/chain-runner.js';
import { generateDirectory } from '../src/data/directory-generator.js';
import { generateInventory } from '../src/data/inventory-generator.js';
import { generatePrescriptions } from '../src/data/prescription-generator.js';
import { generateDispense } from '../src/data/dispense-generator.js';

/**
 * 辅助函数：快速构建单条断点
 */
function makeBreakpoint(overrides: Partial<BreakpointResult>): BreakpointResult {
  return {
    stage: 'directory',
    breakpointType: 'directory-missing',
    severity: 'critical',
    description: '测试断点',
    responsibleDepartment: '医保办',
    suggestedAction: '更新目录',
    ...overrides,
  };
}

/**
 * 辅助函数：构建 ChainResult 用于测试
 */
function makeChainResult(breakpoints: BreakpointResult[]): ChainResult {
  const severityCounts: Record<Severity, number> = {
    critical: 0,
    major: 0,
    minor: 0,
    info: 0,
  };
  for (const bp of breakpoints) {
    severityCounts[bp.severity]++;
  }

  return {
    drugCode: 'GTY001001',
    steps: [],
    allBreakpoints: breakpoints,
    severityCounts,
    durationMs: 100,
  };
}

describe('analyzeBreakpoints - 断点汇总与严重性分级', () => {
  // ---------- 场景1：空断点列表 ----------
  it('空断点列表应返回全零统计', () => {
    const result = analyzeBreakpoints(makeChainResult([]));

    expect(result.totalBreakpoints).toBe(0);
    expect(result.bySeverity).toEqual({
      critical: 0,
      major: 0,
      minor: 0,
      info: 0,
    });
    expect(result.byDepartment).toEqual({});
    expect(result.byStage).toEqual({});
    expect(result.priorityBreakpoints).toHaveLength(0);
    expect(result.recommendedActions).toHaveLength(0);
  });

  // ---------- 场景2：严重性分布统计 ----------
  it('应正确统计各严重级别的断点数量', () => {
    const breakpoints = [
      makeBreakpoint({ severity: 'critical', breakpointType: 'directory-missing' }),
      makeBreakpoint({ severity: 'critical', breakpointType: 'out-of-stock' }),
      makeBreakpoint({ severity: 'major', breakpointType: 'not-dual-channel' }),
      makeBreakpoint({ severity: 'major', breakpointType: 'dispense-delayed' }),
      makeBreakpoint({ severity: 'major', breakpointType: 'in-transit-delayed' }),
      makeBreakpoint({ severity: 'minor', breakpointType: 'prescription-declining' }),
      makeBreakpoint({ severity: 'info', breakpointType: 'catalog-version-mismatch' }),
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));

    expect(result.totalBreakpoints).toBe(7);
    expect(result.bySeverity).toEqual({
      critical: 2,
      major: 3,
      minor: 1,
      info: 1,
    });
  });

  // ---------- 场景3：按责任科室归类 ----------
  it('应正确统计各责任科室的断点分布', () => {
    const breakpoints = [
      makeBreakpoint({ responsibleDepartment: '医保办', severity: 'critical' }),
      makeBreakpoint({ responsibleDepartment: '医保办', severity: 'major' }),
      makeBreakpoint({ responsibleDepartment: '药剂科', severity: 'critical' }),
      makeBreakpoint({ responsibleDepartment: '药剂科', severity: 'major' }),
      makeBreakpoint({ responsibleDepartment: '药剂科', severity: 'minor' }),
      makeBreakpoint({ responsibleDepartment: '信息科', severity: 'info' }),
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));

    expect(result.byDepartment).toEqual({
      '医保办': 2,
      '药剂科': 3,
      '信息科': 1,
    });
  });

  // ---------- 场景4：按检测环节统计 ----------
  it('应正确统计各环节的断点分布', () => {
    const breakpoints = [
      makeBreakpoint({ stage: 'directory', severity: 'critical' }),
      makeBreakpoint({ stage: 'directory', severity: 'major' }),
      makeBreakpoint({ stage: 'inventory', severity: 'critical' }),
      makeBreakpoint({ stage: 'prescription', severity: 'major' }),
      makeBreakpoint({ stage: 'prescription', severity: 'minor' }),
      makeBreakpoint({ stage: 'dispense', severity: 'info' }),
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));

    expect(result.byStage).toEqual({
      directory: 2,
      inventory: 1,
      prescription: 2,
      dispense: 1,
    });
  });

  // ---------- 场景5：优先级排序 ----------
  it('优先级断点应按 severity 严重程度降序排列', () => {
    const bpMinor = makeBreakpoint({ severity: 'minor', description: 'minor bp' });
    const bpMajor = makeBreakpoint({ severity: 'major', description: 'major bp' });
    const bpCritical = makeBreakpoint({ severity: 'critical', description: 'critical bp' });
    const bpInfo = makeBreakpoint({ severity: 'info', description: 'info bp' });

    // 故意乱序输入
    const breakpoints = [bpInfo, bpMajor, bpCritical, bpMinor];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));

    expect(result.priorityBreakpoints).toHaveLength(4);
    expect(result.priorityBreakpoints[0].severity).toBe('critical');
    expect(result.priorityBreakpoints[1].severity).toBe('major');
    expect(result.priorityBreakpoints[2].severity).toBe('minor');
    expect(result.priorityBreakpoints[3].severity).toBe('info');
  });

  // ---------- 场景6：同级别断点保持原始顺序 ----------
  it('同严重级别的断点应保持原始输入顺序', () => {
    const bp1 = makeBreakpoint({ severity: 'major', description: '第一项' });
    const bp2 = makeBreakpoint({ severity: 'major', description: '第二项' });
    const bp3 = makeBreakpoint({ severity: 'major', description: '第三项' });

    const result = analyzeBreakpoints(makeChainResult([bp1, bp2, bp3]));

    expect(result.priorityBreakpoints[0].description).toBe('第一项');
    expect(result.priorityBreakpoints[1].description).toBe('第二项');
    expect(result.priorityBreakpoints[2].description).toBe('第三项');
  });

  // ---------- 场景7：建议动作去重 ----------
  it('建议动作应去重，相同动作只保留一条', () => {
    const breakpoints = [
      makeBreakpoint({
        severity: 'critical',
        suggestedAction: '立即更新医保目录',
      }),
      makeBreakpoint({
        severity: 'major',
        suggestedAction: '立即更新医保目录', // 重复
      }),
      makeBreakpoint({
        severity: 'minor',
        suggestedAction: '关注库存变化',
      }),
      makeBreakpoint({
        severity: 'info',
        suggestedAction: '记录观察', // 无重复
      }),
      makeBreakpoint({
        severity: 'major',
        suggestedAction: '关注库存变化', // 重复
      }),
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));

    expect(result.recommendedActions).toHaveLength(3);
    expect(result.recommendedActions).toContain('立即更新医保目录');
    expect(result.recommendedActions).toContain('关注库存变化');
    expect(result.recommendedActions).toContain('记录观察');
  });

  // ---------- 场景8：全空字段断点 ----------
  it('应正确处理 suggestedAction 为空的断点', () => {
    const breakpoints = [
      makeBreakpoint({ severity: 'critical', suggestedAction: '' }),
      makeBreakpoint({ severity: 'major', suggestedAction: '' }),
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));

    expect(result.totalBreakpoints).toBe(2);
    expect(result.recommendedActions).toHaveLength(0);
  });

  // ---------- 场景9：使用真实 ChainRunner 集成验证 ----------
  it('使用 ChainRunner 生成的完整结果验证断点汇总', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);
    const { records: dispenses } = generateDispense(prescriptions, 'chain-break');

    const runner = new ChainRunner({
      drugCode: 'GTY001001',
      directory,
      inventory,
      prescriptions,
      dispenses,
    });
    const chainResult = runner.run();
    const result = analyzeBreakpoints(chainResult);

    // 汇总应与 ChainResult 中的一致
    expect(result.totalBreakpoints).toBe(chainResult.allBreakpoints.length);
    expect(result.bySeverity).toEqual(chainResult.severityCounts);

    // 按环节统计应覆盖所有环节
    const stageSum = Object.values(result.byStage).reduce((a, b) => a + b, 0);
    expect(stageSum).toBe(result.totalBreakpoints);

    // 按科室统计应覆盖所有断点
    const deptSum = Object.values(result.byDepartment).reduce((a, b) => a + b, 0);
    expect(deptSum).toBe(result.totalBreakpoints);

    // 优先级断点应与汇总总数一致
    expect(result.priorityBreakpoints).toHaveLength(result.totalBreakpoints);

    // 建议动作不应为空
    expect(result.recommendedActions.length).toBeGreaterThan(0);
  });

  // ---------- 场景10：多药品多场景验证 ----------
  it('对不同药品的 chain-break 场景均能正确汇总', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);
    const { records: dispenses } = generateDispense(prescriptions, 'chain-break');

    const drugCodes = ['GTY001001', 'GTY002002', 'GTY003001'];
    for (const drugCode of drugCodes) {
      const runner = new ChainRunner({
        drugCode,
        directory,
        inventory,
        prescriptions,
        dispenses,
      });
      const chainResult = runner.run();
      const result = analyzeBreakpoints(chainResult);

      // 基本结构验证
      expect(result.totalBreakpoints).toBeGreaterThanOrEqual(0);
      expect(typeof result.bySeverity.critical).toBe('number');
      expect(typeof result.bySeverity.major).toBe('number');

      // 总数一致性
      const severitySum =
        result.bySeverity.critical +
        result.bySeverity.major +
        result.bySeverity.minor +
        result.bySeverity.info;
      expect(severitySum).toBe(result.totalBreakpoints);

      // 优先级列表完整性
      expect(result.priorityBreakpoints).toHaveLength(result.totalBreakpoints);
    }
  });

  // ---------- 场景11：多种断点类型的混合分布 ----------
  it('应正确处理多种断点类型的混合分布', () => {
    const breakpoints: BreakpointResult[] = [
      // 目录环节 - 2个断点
      makeBreakpoint({ stage: 'directory', breakpointType: 'directory-missing', severity: 'critical', responsibleDepartment: '医保办' }),
      makeBreakpoint({ stage: 'directory', breakpointType: 'not-dual-channel', severity: 'major', responsibleDepartment: '信息科' }),
      // 库存环节 - 3个断点
      makeBreakpoint({ stage: 'inventory', breakpointType: 'out-of-stock', severity: 'critical', responsibleDepartment: '药剂科' }),
      makeBreakpoint({ stage: 'inventory', breakpointType: 'expiry-imminent', severity: 'major', responsibleDepartment: '药剂科' }),
      makeBreakpoint({ stage: 'inventory', breakpointType: 'in-transit-delayed', severity: 'minor', responsibleDepartment: '药剂科' }),
      // 处方环节 - 1个断点
      makeBreakpoint({ stage: 'prescription', breakpointType: 'no-prescription', severity: 'critical', responsibleDepartment: '医务科' }),
      // 发药环节 - 2个断点
      makeBreakpoint({ stage: 'dispense', breakpointType: 'not-picked-up', severity: 'major', responsibleDepartment: '药房' }),
      makeBreakpoint({ stage: 'dispense', breakpointType: 'dispense-delayed', severity: 'minor', responsibleDepartment: '药房' }),
    ];

    const result = analyzeBreakpoints(makeChainResult(breakpoints));

    expect(result.totalBreakpoints).toBe(8);
    expect(result.bySeverity.critical).toBe(3);
    expect(result.bySeverity.major).toBe(3);
    expect(result.bySeverity.minor).toBe(2);
    expect(result.bySeverity.info).toBe(0);

    expect(result.byStage.directory).toBe(2);
    expect(result.byStage.inventory).toBe(3);
    expect(result.byStage.prescription).toBe(1);
    expect(result.byStage.dispense).toBe(2);

    expect(result.byDepartment['药剂科']).toBe(3);
    expect(result.byDepartment['药房']).toBe(2);
    expect(result.byDepartment['医保办']).toBe(1);
    expect(result.byDepartment['信息科']).toBe(1);
    expect(result.byDepartment['医务科']).toBe(1);

    // 前3个应为 critical
    expect(result.priorityBreakpoints[0].severity).toBe('critical');
    expect(result.priorityBreakpoints[1].severity).toBe('critical');
    expect(result.priorityBreakpoints[2].severity).toBe('critical');
  });
});
