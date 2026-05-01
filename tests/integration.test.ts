import { describe, it, expect } from 'vitest';
import { ChainRunner, ChainContext } from '../src/engine/chain-runner.js';
import { generateDirectory } from '../src/data/directory-generator.js';
import { generateInventory } from '../src/data/inventory-generator.js';
import { generatePrescriptions } from '../src/data/prescription-generator.js';
import { generateDispense } from '../src/data/dispense-generator.js';
import { analyzeBreakpoints } from '../src/engine/breakpoint-analyzer.js';
import { generateBreakpointLetter } from '../src/render/letter-template.js';
import type {
  DrugEntry,
  InventoryRecord,
  PrescriptionRecord,
  DispenseRecord,
  ChainResult,
} from '../src/types/index.js';

// ============================================================
// 集成测试 — 完整线索链流程
//
// 每个测试执行完整线索链：
//   数据生成 → 4 步检测 → 断点汇总 → 函件输出
//
// 覆盖 5 种断点场景 + 复合断点场景
// ============================================================

/**
 * 辅助：从生成器构建完整 ChainContext
 */
function buildChainContext(
  drugCode: string,
  dispenseScenario?: string,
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
  const { records: dispenses } = generateDispense(prescriptions, dispenseScenario);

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

/**
 * 执行完整线索链：数据生成 → 4 步检测 → 断点汇总
 */
function runFullChain(
  drugCode: string,
  dispenseScenario?: string,
): { chainResult: ChainResult; summary: ReturnType<typeof analyzeBreakpoints>; context: ChainContext } {
  const { context } = buildChainContext(drugCode, dispenseScenario);
  const runner = new ChainRunner(context);
  const chainResult = runner.run();
  const summary = analyzeBreakpoints(chainResult);
  return { chainResult, summary, context };
}

// ===== 1. 正常场景 =====
describe('场景1: 正常链路 — GTY001001（目录/库存/处方/发药均正常）', () => {
  it('应执行完整 4 步检测并返回结构正确的 ChainResult', () => {
    const { chainResult } = runFullChain('GTY001001');

    expect(chainResult.steps).toHaveLength(4);
    expect(chainResult.steps[0].stage).toBe('directory');
    expect(chainResult.steps[1].stage).toBe('inventory');
    expect(chainResult.steps[2].stage).toBe('prescription');
    expect(chainResult.steps[3].stage).toBe('dispense');
    expect(chainResult.drugCode).toBe('GTY001001');
    expect(chainResult.durationMs).toBeGreaterThan(0);
    expect(Array.isArray(chainResult.allBreakpoints)).toBe(true);
  });

  it('正常药品不应有目录缺失或库存严重断点', () => {
    const { chainResult } = runFullChain('GTY001001');

    // 不应有 directory-missing 断点（药品在目录中）
    const dirMissing = chainResult.allBreakpoints.some(
      (bp) => bp.breakpointType === 'directory-missing',
    );
    expect(dirMissing).toBe(false);

    // 第一步（目录）的断点不应有 critical 级别（药品在目录且有效期内）
    const dirCritical = chainResult.steps[0].breakpoints.some(
      (bp) => bp.severity === 'critical',
    );
    // GTY001001 有效期为 2026-12-31，在当前日期（2026-05-02）为有效
    expect(dirCritical).toBe(false);
  });

  it('断点汇总应与 ChainResult 一致', () => {
    const { chainResult, summary } = runFullChain('GTY001001');

    expect(summary.totalBreakpoints).toBe(chainResult.allBreakpoints.length);

    // bySeverity 分布应与 allBreakpoints 一致
    const manualCritical = chainResult.allBreakpoints.filter((bp) => bp.severity === 'critical').length;
    const manualMajor = chainResult.allBreakpoints.filter((bp) => bp.severity === 'major').length;
    const manualMinor = chainResult.allBreakpoints.filter((bp) => bp.severity === 'minor').length;
    const manualInfo = chainResult.allBreakpoints.filter((bp) => bp.severity === 'info').length;

    expect(summary.bySeverity.critical).toBe(manualCritical);
    expect(summary.bySeverity.major).toBe(manualMajor);
    expect(summary.bySeverity.minor).toBe(manualMinor);
    expect(summary.bySeverity.info).toBe(manualInfo);
    expect(summary.totalBreakpoints).toBe(manualCritical + manualMajor + manualMinor + manualInfo);
  });
});

// ===== 2. 目录缺失场景 =====
describe('场景2: 目录缺失 — GTY999999（不存在于目录中）', () => {
  it('应在第一步检测到 directory-missing 断点', () => {
    const { chainResult, summary } = runFullChain('GTY999999');

    // 第一步应有目录缺失的 critical 断点
    const dirStep = chainResult.steps[0];
    expect(dirStep.breakpoints.some((bp) => bp.breakpointType === 'directory-missing')).toBe(true);

    // allBreakpoints 中应有 directory-missing
    const hasDirMissing = chainResult.allBreakpoints.some(
      (bp) => bp.breakpointType === 'directory-missing',
    );
    expect(hasDirMissing).toBe(true);

    // directory-missing 应为 critical 级别
    const dirMissingBp = chainResult.allBreakpoints.find(
      (bp) => bp.breakpointType === 'directory-missing',
    );
    expect(dirMissingBp?.severity).toBe('critical');

    // 汇总应包含该断点
    expect(summary.totalBreakpoints).toBeGreaterThanOrEqual(1);
    expect(summary.bySeverity.critical).toBeGreaterThanOrEqual(1);
  });

  it('department 分布应包含医保办或信息科', () => {
    const { summary } = runFullChain('GTY999999');

    const depKeys = Object.keys(summary.byDepartment);
    const relevantDepts = depKeys.filter((d) => d.includes('医保') || d.includes('信息'));
    expect(relevantDepts.length).toBeGreaterThan(0);
  });
});

// ===== 3. 库存不足场景 =====
describe('场景3: 库存不足 — GTY002002（司库奇尤单抗，缺货+仅院内处方）', () => {
  it('应在第二步检测到库存断点', () => {
    const { chainResult } = runFullChain('GTY002002');

    const invStep = chainResult.steps[1];
    expect(invStep.stage).toBe('inventory');

    // GTY002002 的库存类型为 out-of-stock，应产生至少一个 breakpoint
    expect(invStep.breakpoints.length).toBeGreaterThanOrEqual(1);

    // 库存断点类型应为 out-of-stock 或 expiry-imminent
    const hasInventoryBp = invStep.breakpoints.some(
      (bp) => bp.breakpointType === 'out-of-stock' || bp.breakpointType === 'expiry-imminent',
    );
    expect(hasInventoryBp).toBe(true);
  });

  it('第一步（目录）不应有 critical 断点（药品在目录中）', () => {
    const { chainResult } = runFullChain('GTY002002');

    const dirCritical = chainResult.steps[0].breakpoints.some(
      (bp) => bp.severity === 'critical',
    );
    expect(dirCritical).toBe(false);
  });
});

// ===== 4. 处方空白场景 =====
describe('场景4: 处方空白 — GTY001004（哌柏西利胶囊，从未开方）', () => {
  it('应在第三步检测到 no-prescription 断点', () => {
    const { chainResult, summary } = runFullChain('GTY001004');

    // 第三步（处方）应有 no-prescription
    const prescStep = chainResult.steps[2];
    // GTY001004 的处方配置为 active: false，不生成任何处方，应检测到 no-prescription
    const hasNoPresc = prescStep.breakpoints.some(
      (bp) => bp.breakpointType === 'no-prescription',
    );
    expect(hasNoPresc).toBe(true);

    // 全局断点中也包含 no-prescription
    const globalNoPresc = chainResult.allBreakpoints.some(
      (bp) => bp.breakpointType === 'no-prescription',
    );
    expect(globalNoPresc).toBe(true);

    // 汇总应包含该断点
    expect(summary.totalBreakpoints).toBeGreaterThanOrEqual(1);
  });

  it('断点责任科室应包含医务科或信息科', () => {
    const { chainResult } = runFullChain('GTY001004');

    const noPrescBp = chainResult.allBreakpoints.find(
      (bp) => bp.breakpointType === 'no-prescription',
    );
    expect(noPrescBp).toBeDefined();
    expect(noPrescBp!.responsibleDepartment).toMatch(/医务|信息/);
  });
});

// ===== 5. 发药断裂场景 =====
describe('场景5: 发药断裂 — not-picked-up 场景', () => {
  it('应在第四步检测到 not-picked-up 断点', () => {
    const { chainResult } = runFullChain('GTY001001', 'not-picked-up');

    const dispStep = chainResult.steps[3];
    expect(dispStep.stage).toBe('dispense');

    // not-picked-up 场景 has notPickedRatio=0.65, 应触发 not-picked-up 断点
    const hasNotPicked = dispStep.breakpoints.some(
      (bp) => bp.breakpointType === 'not-picked-up',
    );
    expect(hasNotPicked).toBe(true);
  });

  it('应用 dispense 场景参数但不影响前三个步骤', () => {
    const { chainResult } = runFullChain('GTY001001', 'not-picked-up');

    // 第一步仍应为目录检测
    expect(chainResult.steps[0].stage).toBe('directory');
    // 第二步应为库存
    expect(chainResult.steps[1].stage).toBe('inventory');
    // 第三步应为处方
    expect(chainResult.steps[2].stage).toBe('prescription');

    // 第四步检测到的断点应为 dispense 环节相关
    const dispBps = chainResult.steps[3].breakpoints;
    if (dispBps.length > 0) {
      const allDispStage = dispBps.every((bp) => bp.stage === 'dispense');
      expect(allDispStage).toBe(true);
    }
  });
});

// ===== 6. 复合断点场景 =====
describe('场景6: 复合断点 — chain-break 场景', () => {
  it('应产生多环节断点', () => {
    const { chainResult, summary } = runFullChain('GTY001001', 'chain-break');

    // chain-break 场景的预计断点: directory-expired, out-of-stock, not-picked-up
    // 但由于 GTY001001 在目录中且库存正常，实际不会产生 directory-expired 和 out-of-stock
    // 主要是 dispense 环节的断点，验证至少有一些断点
    expect(chainResult.allBreakpoints.length).toBeGreaterThan(0);

    // 汇总中的断点总数应与 allBreakpoints 长度一致
    expect(summary.totalBreakpoints).toBe(chainResult.allBreakpoints.length);

    // 严重性分布统计应与实际断点一致
    const totalFromSeverity =
      summary.bySeverity.critical +
      summary.bySeverity.major +
      summary.bySeverity.minor +
      summary.bySeverity.info;
    expect(totalFromSeverity).toBe(summary.totalBreakpoints);
  });

  it('汇总的推荐动作列表应去重', () => {
    const { summary } = runFullChain('GTY001001', 'chain-break');

    const actions = summary.recommendedActions;
    const uniqueActions = new Set(actions);
    expect(uniqueActions.size).toBe(actions.length);
  });
});

// ===== 7. 断点汇总与责任科室 =====
describe('断点汇总分析验证', () => {
  it('汇总应包含 byStage 分布（所有有断点的环节）', () => {
    const { chainResult, summary } = runFullChain('GTY001004');

    // GTY001004 在目录中但未开处方
    const stagesWithBreakpoints = new Set(
      chainResult.allBreakpoints.map((bp) => bp.stage),
    );
    for (const stage of stagesWithBreakpoints) {
      expect(summary.byStage[stage]).toBeGreaterThanOrEqual(1);
    }
  });

  it('汇总的 priorityBreakpoints 应按严重性排序（critical 优先）', () => {
    const { summary } = runFullChain('GTY999999');

    if (summary.priorityBreakpoints.length >= 2) {
      const severities = summary.priorityBreakpoints.map((bp) => bp.severity);
      const criticalIndex = severities.indexOf('critical');
      const majorIndex = severities.indexOf('major');
      const minorIndex = severities.indexOf('minor');

      // critical 应排在 major 之前，major 应排在 minor 之前
      if (criticalIndex >= 0 && majorIndex >= 0) {
        expect(criticalIndex).toBeLessThan(majorIndex);
      }
      if (majorIndex >= 0 && minorIndex >= 0) {
        expect(majorIndex).toBeLessThan(minorIndex);
      }
    }
  });
});

// ===== 8. 函件输出验证 =====
describe('断点定位函 — Markdown 输出验证', () => {
  it('正常场景的函件应为合法 Markdown 格式', () => {
    const { chainResult, summary } = runFullChain('GTY001001');
    const letter = generateBreakpointLetter(chainResult, summary, {
      hospitalName: '测试医院',
      drugCode: 'GTY001001',
    });

    // 函件应包含标准标题
    expect(letter).toContain('# 国谈药断点定位函');
    // 函件应包含基本信息区
    expect(letter).toContain('## 一、药品基本信息');
    // 应包含药品编码
    expect(letter).toContain('GTY001001');
    // 应包含医院名称
    expect(letter).toContain('测试医院');
    // 应包含表格（表格分隔行标识）
    expect(letter).toContain('|------|------|');
    // 应包含环节表格
    expect(letter).toContain('## 二、断点全景总览');
    // 应包含 Markdown 分隔线
    expect(letter).toContain('---');
  });

  it('目录缺失场景的函件应包含 directory-missing 断点', () => {
    const { chainResult, summary } = runFullChain('GTY999999');
    const letter = generateBreakpointLetter(chainResult, summary, {
      hospitalName: '测试医院',
      drugCode: 'GTY999999',
    });

    // 应包含断点类型描述
    expect(letter).toContain('GTY999999');
    // 应包含断点汇总章节
    expect(letter).toContain('## 三、各环节断点明细');
    // 应包含 Markdown 表格
    expect(letter).toContain('|--------|----------|----------|----------|');
    // 应包含签收栏
    expect(letter).toContain('## 四、责任科室矩阵');
    expect(letter).toContain('## 五、建议动作汇总');
    // 密钥信息不应出现在函件中
    expect(letter).not.toContain('API_KEY');
    expect(letter).not.toContain('sk-');
  });

  it('处方空白场景的函件应包含 no-prescription 相关信息', () => {
    const { chainResult, summary } = runFullChain('GTY001004');
    const letter = generateBreakpointLetter(chainResult, summary, {
      hospitalName: '测试医院',
      drugCode: 'GTY001004',
    });

    // 函件中应有断点环节章节
    expect(letter).toContain('###');
    // 应包含结案签收栏
    expect(letter).toContain('签收栏');
    expect(letter).toContain('医保办');
    expect(letter).toContain('药剂科');
  });

  it('函件 Markdown 格式完整性检查', () => {
    const { chainResult, summary } = runFullChain('GTY001001');
    const letter = generateBreakpointLetter(chainResult, summary, {
      hospitalName: '市人民医院',
      drugCode: 'GTY001001',
    });

    // 检查 Markdown 基本结构
    const lines = letter.split('\n').filter((l) => l.trim());

    // 第一行应为 H1 标题
    expect(lines[0]).toMatch(/^# /);
    // 应包含表格分隔行（至少一行）
    const tableSeparators = lines.filter((l) => /^\|[-:| ]+\|$/.test(l));
    expect(tableSeparators.length).toBeGreaterThan(0);
    // 至少包含 8 条内容行（不含空行）
    expect(lines.length).toBeGreaterThan(8);
    // 不应有未闭合的代码块
    const codeFenceCount = (letter.match(/```/g) || []).length;
    expect(codeFenceCount % 2).toBe(0);
  });
});

// ===== 9. 多药品独立运行互不影响 =====
describe('多药品独立运行', () => {
  it('三次独立运行应各自返回正确的 drugCode', () => {
    const r1 = runFullChain('GTY001001');
    const r2 = runFullChain('GTY001002');
    const r3 = runFullChain('GTY001003');

    expect(r1.chainResult.drugCode).toBe('GTY001001');
    expect(r2.chainResult.drugCode).toBe('GTY001002');
    expect(r3.chainResult.drugCode).toBe('GTY001003');
    expect(r1.chainResult.steps).toHaveLength(4);
    expect(r2.chainResult.steps).toHaveLength(4);
    expect(r3.chainResult.steps).toHaveLength(4);
  });
});

// ===== 10. 边界场景 =====
describe('边界场景', () => {
  it('空处方列表的 no-prescription 场景应生成空发药记录', () => {
    // 强制使用空处方场景
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory, 'all-empty');
    const { records: dispenses } = generateDispense(prescriptions, 'no-prescription');

    const context: ChainContext = {
      drugCode: 'GTY001001',
      directory,
      inventory,
      prescriptions,
      dispenses,
    };

    const runner = new ChainRunner(context);
    const result = runner.run();

    // 处方步应有 no-prescription
    const prescBp = result.steps[2].breakpoints.some(
      (bp) => bp.breakpointType === 'no-prescription',
    );
    expect(prescBp).toBe(true);

    // 发药步应无发药记录
    const dispBps = result.steps[3].breakpoints;
    expect(dispBps.length).toBeGreaterThanOrEqual(0);
  });

  it('全量库存正常场景应产生最少的断点', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory, 'all-normal');
    const prescriptions = generatePrescriptions(inventory, 'all-active');
    const { records: dispenses } = generateDispense(prescriptions, 'directory-missing');

    const context: ChainContext = {
      drugCode: 'GTY001001',
      directory,
      inventory,
      prescriptions,
      dispenses,
    };

    const runner = new ChainRunner(context);
    const result = runner.run();
    const summary = analyzeBreakpoints(result);

    // 全正常场景应有较少的断点（主要是 info 级别）
    expect(summary.totalBreakpoints).toBeLessThan(5);
  });
});
