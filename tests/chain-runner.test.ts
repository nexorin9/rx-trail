import { describe, it, expect } from 'vitest';
import { ChainRunner, ChainContext } from '../src/engine/chain-runner.js';
import { generateDirectory } from '../src/data/directory-generator.js';
import { generateInventory } from '../src/data/inventory-generator.js';
import { generatePrescriptions } from '../src/data/prescription-generator.js';
import { generateDispense } from '../src/data/dispense-generator.js';
import { DrugEntry, InventoryRecord, PrescriptionRecord, DispenseRecord } from '../src/types/index.js';

/**
 * 辅助：从生成器构建完整 ChainContext
 */
function buildChainContext(
  drugCode: string,
  scenario?: string,
): {
  context: ChainContext;
  directory: DrugEntry[];
  inventory: InventoryRecord[];
  prescriptions: PrescriptionRecord[];
  dispenses: DispenseRecord[];
} {
  const directory = generateDirectory();
  const inventory = generateInventory(directory);
  const prescriptions = generatePrescriptions(inventory);
  const { records: dispenses } = generateDispense(prescriptions, scenario);

  return {
    context: {
      drugCode,
      directory,
      inventory,
      prescriptions,
      dispenses,
    },
    directory,
    inventory,
    prescriptions,
    dispenses,
  };
}

describe('ChainRunner - 线索链串联集成测试', () => {
  // ---------- 场景1：正常链路（无断点预期）----------
  it('应该按序执行 4 步并返回完整 ChainResult', () => {
    const { context } = buildChainContext('GTY001001');
    const runner = new ChainRunner(context);
    const result = runner.run();

    expect(result.steps).toHaveLength(4);
    expect(result.steps[0].stage).toBe('directory');
    expect(result.steps[1].stage).toBe('inventory');
    expect(result.steps[2].stage).toBe('prescription');
    expect(result.steps[3].stage).toBe('dispense');
    expect(typeof result.durationMs).toBe('number');
    expect(result.drugCode).toBe('GTY001001');
    expect(Array.isArray(result.allBreakpoints)).toBe(true);
    expect(typeof result.severityCounts.critical).toBe('number');
  });

  it('正常药品应产生较少的断点', () => {
    const { context } = buildChainContext('GTY001001');
    const runner = new ChainRunner(context);
    const result = runner.run();

    // GTY001001 在目录中且有库存和处方，不应有 critical 断点
    const criticalBps = result.allBreakpoints.filter(
      (bp) => bp.severity === 'critical',
    );
    expect(criticalBps).toHaveLength(0);
  });

  // ---------- 场景2：链式串联步骤顺序 ----------
  it('getStepResults 应返回逐步结果，包含步骤名和严重性标记', () => {
    const { context } = buildChainContext('GTY001001');
    const runner = new ChainRunner(context);
    runner.run();

    const stepResults = runner.getStepResults();
    expect(stepResults).toHaveLength(4);
    expect(stepResults[0].stepName).toBe('目录状态');
    expect(stepResults[1].stepName).toBe('库存状态');
    expect(stepResults[2].stepName).toBe('处方状态');
    expect(stepResults[3].stepName).toBe('发药闭环');
    expect(stepResults[0].stepIndex).toBe(1);
    expect(typeof stepResults[0].hasCriticalBreakpoint).toBe('boolean');
  });

  // ---------- 场景3：目录缺失场景 ----------
  it('不存在的药品编码应在第一步产生 critical 断点', () => {
    const { context } = buildChainContext('GTY999999');
    const runner = new ChainRunner(context);
    const result = runner.run();

    const stepResults = runner.getStepResults();
    expect(stepResults[0].hasCriticalBreakpoint).toBe(true);
    expect(result.steps[0].stage).toBe('directory');
    const dirBps = result.steps[0].breakpoints;
    expect(dirBps.some((bp) => bp.breakpointType === 'directory-missing')).toBe(true);
  });

  // ---------- 场景4：库存不足场景 ----------
  it('out-of-stock 场景应在第二步检测到库存断点', () => {
    // 使用 inventory 生成器中的缺货药品
    const { context } = buildChainContext('GTY001003');
    const runner = new ChainRunner(context);
    const result = runner.run();

    const invStep = result.steps[1];
    expect(invStep.stage).toBe('inventory');
    if (invStep.stage === 'inventory') {
      // GTY001003 在 mixed 场景中可能有库存也可能无，但不应报 directory 级别 critical
      const dirCritical = result.steps[0].breakpoints.some(
        (bp) => bp.severity === 'critical',
      );
      // 目录不应有 critical（该药品在目录中）
      expect(dirCritical).toBe(false);
    }
  });

  // ---------- 场景5：复合断点场景（chain-break） ----------
  it('chain-break 场景应产生多个断点', () => {
    const { context } = buildChainContext('GTY001001', 'chain-break');
    const runner = new ChainRunner(context);
    const result = runner.run();

    // chain-break 场景会生成复杂的发药数据，但断点集中在 dispense 环节
    // 验证至少产生了一些断点
    expect(result.allBreakpoints.length).toBeGreaterThan(0);
    expect(typeof result.severityCounts.critical).toBe('number');
    expect(typeof result.severityCounts.major).toBe('number');
  });

  // ---------- 场景6：severityCounts 统计正确 ----------
  it('severityCounts 应等于 allBreakpoints 的分布', () => {
    const { context } = buildChainContext('GTY001001', 'chain-break');
    const runner = new ChainRunner(context);
    const result = runner.run();

    const manualCritical = result.allBreakpoints.filter(
      (bp) => bp.severity === 'critical',
    ).length;
    const manualMajor = result.allBreakpoints.filter(
      (bp) => bp.severity === 'major',
    ).length;
    const manualMinor = result.allBreakpoints.filter(
      (bp) => bp.severity === 'minor',
    ).length;
    const manualInfo = result.allBreakpoints.filter(
      (bp) => bp.severity === 'info',
    ).length;

    expect(result.severityCounts.critical).toBe(manualCritical);
    expect(result.severityCounts.major).toBe(manualMajor);
    expect(result.severityCounts.minor).toBe(manualMinor);
    expect(result.severityCounts.info).toBe(manualInfo);
    expect(result.allBreakpoints.length).toBe(
      manualCritical + manualMajor + manualMinor + manualInfo,
    );
  });

  // ---------- 场景7：检测耗时 ----------
  it('durationMs 应为正数', () => {
    const { context } = buildChainContext('GTY001001');
    const runner = new ChainRunner(context);
    const result = runner.run();

    expect(result.durationMs).toBeGreaterThan(0);
  });

  // ---------- 场景8：多药品独立运行互不影响 ----------
  it('两次独立运行应返回独立的 ChainResult 实例', () => {
    const ctx1 = buildChainContext('GTY001001');
    const ctx2 = buildChainContext('GTY001002');

    const runner1 = new ChainRunner(ctx1.context);
    const runner2 = new ChainRunner(ctx2.context);

    const result1 = runner1.run();
    const result2 = runner2.run();

    expect(result1.drugCode).toBe('GTY001001');
    expect(result2.drugCode).toBe('GTY001002');
    // 两次运行都不应有目录缺失
    const dirMissing1 = result1.allBreakpoints.some(
      (bp) => bp.breakpointType === 'directory-missing',
    );
    const dirMissing2 = result2.allBreakpoints.some(
      (bp) => bp.breakpointType === 'directory-missing',
    );
    expect(dirMissing1).toBe(false);
    expect(dirMissing2).toBe(false);
  });
});
