import { describe, it, expect } from 'vitest';
import {
  mapResponsibility,
  formatResponsibilityMatrix,
  BREAKPOINT_DEPARTMENT_MAP,
} from '../src/engine/responsibility-mapper.js';
import {
  BreakpointResult,
  ResponsibilityMap,
} from '../src/types/index.js';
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
 * 验证 ResponsibilityMap 结构完整性
 */
function validateMapStructure(map: ResponsibilityMap): void {
  expect(map).toHaveProperty('items');
  expect(Array.isArray(map.items)).toBe(true);

  for (const item of map.items) {
    expect(item).toHaveProperty('department');
    expect(typeof item.department).toBe('string');
    expect(Array.isArray(item.breakpoints)).toBe(true);
    expect(Array.isArray(item.suggestedActions)).toBe(true);
    expect(item.department.length).toBeGreaterThan(0);

    // 每个 item 的断点应属于该科室
    for (const bp of item.breakpoints) {
      expect(bp.responsibleDepartment).toBe(item.department);
    }

    // suggestedActions 不应有重复
    const uniqueActions = new Set(item.suggestedActions);
    expect(uniqueActions.size).toBe(item.suggestedActions.length);
  }
}

describe('mapResponsibility - 责任科室映射', () => {
  // ---------- 场景1：空断点 ----------
  it('空断点列表应返回空责任矩阵', () => {
    const result = mapResponsibility([]);

    expect(result.items).toHaveLength(0);
    validateMapStructure(result);
  });

  // ---------- 场景2：单个科室 ----------
  it('同一科室的多个断点应归为一组', () => {
    const breakpoints = [
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        severity: 'critical',
        description: '库存不足',
      }),
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        severity: 'major',
        description: '效期临近',
      }),
    ];
    const result = mapResponsibility(breakpoints);

    expect(result.items).toHaveLength(1);
    expect(result.items[0].department).toBe('药剂科');
    expect(result.items[0].breakpoints).toHaveLength(2);
    validateMapStructure(result);
  });

  // ---------- 场景3：多个科室分组 ----------
  it('不同科室的断点应正确分组', () => {
    const breakpoints = [
      makeBreakpoint({ responsibleDepartment: '医保办', severity: 'critical' }),
      makeBreakpoint({ responsibleDepartment: '药剂科', severity: 'major' }),
      makeBreakpoint({ responsibleDepartment: '医保办', severity: 'major' }),
      makeBreakpoint({ responsibleDepartment: '信息科', severity: 'minor' }),
      makeBreakpoint({ responsibleDepartment: '药房', severity: 'info' }),
      makeBreakpoint({ responsibleDepartment: '医务科', severity: 'critical' }),
    ];
    const result = mapResponsibility(breakpoints);

    expect(result.items).toHaveLength(5);

    // 验证各科室存在
    const depts = result.items.map((i) => i.department);
    expect(depts).toContain('医保办');
    expect(depts).toContain('药剂科');
    expect(depts).toContain('信息科');
    expect(depts).toContain('药房');
    expect(depts).toContain('医务科');

    // 医保办应有2个断点
    const 医保办 = result.items.find((i) => i.department === '医保办')!;
    expect(医保办.breakpoints).toHaveLength(2);

    validateMapStructure(result);
  });

  // ---------- 场景4：组内建议动作去重 ----------
  it('同一科室组内的重复建议动作应去重', () => {
    const breakpoints = [
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        suggestedAction: '启动采购流程',
      }),
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        suggestedAction: '启动采购流程', // 重复
      }),
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        suggestedAction: '联系供应商',
      }),
    ];
    const result = mapResponsibility(breakpoints);

    const 药剂科 = result.items.find((i) => i.department === '药剂科')!;
    expect(药剂科.suggestedActions).toHaveLength(2);
    expect(药剂科.suggestedActions).toContain('启动采购流程');
    expect(药剂科.suggestedActions).toContain('联系供应商');
    validateMapStructure(result);
  });

  // ---------- 场景5：组内按严重性排序 ----------
  it('同一科室组内的断点应按严重性降序排列', () => {
    const breakpoints = [
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        severity: 'info',
        description: '提示信息',
      }),
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        severity: 'critical',
        description: '紧急断点',
      }),
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        severity: 'major',
        description: '一般断点',
      }),
    ];
    const result = mapResponsibility(breakpoints);

    const 药剂科 = result.items.find((i) => i.department === '药剂科')!;
    expect(药剂科.breakpoints[0].severity).toBe('critical');
    expect(药剂科.breakpoints[1].severity).toBe('major');
    expect(药剂科.breakpoints[2].severity).toBe('info');
    validateMapStructure(result);
  });

  // ---------- 场景6：科室排序（含 critical 的排前面） ----------
  it('含 critical 断点的科室应排在只有 minor 的科室前面', () => {
    const breakpoints = [
      makeBreakpoint({
        responsibleDepartment: '医务科',
        severity: 'minor',
        description: '轻微问题',
      }),
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        severity: 'critical',
        description: '紧急问题',
      }),
    ];
    const result = mapResponsibility(breakpoints);

    expect(result.items[0].department).toBe('药剂科'); // critical 优先
    expect(result.items[1].department).toBe('医务科');
    validateMapStructure(result);
  });

  // ---------- 场景7：空建议动作 ----------
  it('应正确处理 suggestedAction 为空的断点', () => {
    const breakpoints = [
      makeBreakpoint({
        responsibleDepartment: '医保办',
        suggestedAction: '',
        severity: 'critical',
      }),
      makeBreakpoint({
        responsibleDepartment: '医保办',
        suggestedAction: '',
        severity: 'major',
      }),
    ];
    const result = mapResponsibility(breakpoints);

    const 医保办 = result.items.find((i) => i.department === '医保办')!;
    expect(医保办.suggestedActions).toHaveLength(0);
    validateMapStructure(result);
  });

  // ---------- 场景8：formatResponsibilityMatrix 输出 ----------
  it('formatResponsibilityMatrix 应包含科室名称和关键信息', () => {
    const breakpoints = [
      makeBreakpoint({
        responsibleDepartment: '医保办',
        severity: 'critical',
        description: '药品不在目录中',
        suggestedAction: '更新目录',
      }),
      makeBreakpoint({
        responsibleDepartment: '药剂科',
        severity: 'major',
        description: '库存不足',
        suggestedAction: '启动采购',
      }),
    ];
    const result = mapResponsibility(breakpoints);
    const output = formatResponsibilityMatrix(result);

    expect(output).toContain('医保办');
    expect(output).toContain('药剂科');
    expect(output).toContain('药品不在目录中');
    expect(output).toContain('库存不足');
    expect(output).toContain('更新目录');
    expect(output).toContain('启动采购');
  });

  // ---------- 场景9：空矩阵格式化 ----------
  it('空断点矩阵的格式化应输出特定文本', () => {
    const result = mapResponsibility([]);
    const output = formatResponsibilityMatrix(result);

    expect(output).toContain('无断点');
  });

  // ---------- 场景10：BREAKPOINT_DEPARTMENT_MAP 完整性 ----------
  it('BREAKPOINT_DEPARTMENT_MAP 应覆盖所有 BreakpointType', () => {
    const allBreakpointTypes: string[] = [
      'directory-missing',
      'directory-expired',
      'not-dual-channel',
      'catalog-version-mismatch',
      'out-of-stock',
      'expiry-imminent',
      'in-transit-delayed',
      'no-prescription',
      'prescription-declining',
      'prescription-only-external',
      'dispense-delayed',
      'not-picked-up',
      'partial-dispense',
      'chain-break',
    ];

    for (const type of allBreakpointTypes) {
      expect(BREAKPOINT_DEPARTMENT_MAP).toHaveProperty(type);
      expect(BREAKPOINT_DEPARTMENT_MAP[type as keyof typeof BREAKPOINT_DEPARTMENT_MAP].primary).toBeTruthy();
      expect(BREAKPOINT_DEPARTMENT_MAP[type as keyof typeof BREAKPOINT_DEPARTMENT_MAP].description).toBeTruthy();
    }
  });

  // ---------- 场景11：使用真实 ChainRunner 集成验证 ----------
  it('使用 ChainRunner 生成的完整结果验证责任映射', () => {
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
    const result = mapResponsibility(chainResult.allBreakpoints);

    validateMapStructure(result);

    // 至少应有一些科室
    expect(result.items.length).toBeGreaterThan(0);

    // 所有断点都应被分配到某个科室
    const mappedCount = result.items.reduce(
      (sum, item) => sum + item.breakpoints.length,
      0,
    );
    expect(mappedCount).toBe(chainResult.allBreakpoints.length);
  });

  // ---------- 场景12：多药品多场景验证 ----------
  it('对不同药品的各种场景均能正确映射', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);

    const testCases = [
      { drugCode: 'GTY001001', scenario: 'chain-break' },
      { drugCode: 'GTY001002', scenario: 'out-of-stock' },
      { drugCode: 'GTY002002', scenario: 'not-picked-up' },
    ];

    for (const { drugCode, scenario } of testCases) {
      const { records: dispenses } = generateDispense(prescriptions, scenario);

      const runner = new ChainRunner({
        drugCode,
        directory,
        inventory,
        prescriptions,
        dispenses,
      });
      const chainResult = runner.run();
      const result = mapResponsibility(chainResult.allBreakpoints);

      validateMapStructure(result);

      // 所有断点均分配到科室
      const mappedCount = result.items.reduce(
        (sum, item) => sum + item.breakpoints.length,
        0,
      );
      expect(mappedCount).toBe(chainResult.allBreakpoints.length);

      // 每个科室的建议动作应非空（当有断点时）
      for (const item of result.items) {
        if (item.breakpoints.some((bp) => bp.suggestedAction)) {
          expect(item.suggestedActions.length).toBeGreaterThan(0);
        }
      }
    }
  });
});
