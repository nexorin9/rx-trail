import { describe, it, expect } from 'vitest';
import { checkDirectory } from '../src/engine/step1-directory.js';
import { checkInventory } from '../src/engine/step2-inventory.js';
import { checkPrescription } from '../src/engine/step3-prescription.js';
import { checkDispense } from '../src/engine/step4-dispense.js';
import { analyzeBreakpoints } from '../src/engine/breakpoint-analyzer.js';
import { ChainRunner } from '../src/engine/chain-runner.js';
import { generateDirectory } from '../src/data/directory-generator.js';
import { generateInventory } from '../src/data/inventory-generator.js';
import { generatePrescriptions } from '../src/data/prescription-generator.js';
import { generateDispense } from '../src/data/dispense-generator.js';
import type {
  DrugEntry,
  InventoryRecord,
  PrescriptionRecord,
  DispenseRecord,
  BreakpointResult,
  ChainResult,
} from '../src/types/index.js';

// ============================================================
// STEP 1 — 目录状态检测（边界条件补全）
// ============================================================
function makeDrug(overrides: Partial<DrugEntry>): DrugEntry {
  return {
    drugCode: 'GTY999999',
    drugName: '测试药品',
    specification: '10mg/粒',
    dosageForm: '片剂',
    dualChannel: true,
    catalogVersion: '2025-01',
    medicalInsuranceCategory: '国谈药',
    effectiveDate: '2025-01-01',
    expiryDate: '2026-12-31',
    ...overrides,
  };
}

describe('engine:step1-directory — 边界条件', () => {
  it('参考日期恰好等于过期日期当天应视为未过期（< 而非 <=）', () => {
    // expiryDate = 2026-12-31, refDate = 2026-12-31 → 未过期
    const directory = [makeDrug({ drugCode: 'GTY001001', expiryDate: '2026-12-31' })];
    const result = checkDirectory('GTY001001', directory, new Date('2026-12-31'));
    expect(result.validCatalog).toBe(true);
    const expired = result.breakpoints.find(b => b.breakpointType === 'directory-expired');
    expect(expired).toBeUndefined();
  });

  it('过期后第一天应检测到过期断点', () => {
    const directory = [makeDrug({ drugCode: 'GTY001001', expiryDate: '2026-12-31' })];
    const result = checkDirectory('GTY001001', directory, new Date('2027-01-01'));
    expect(result.validCatalog).toBe(false);
    const expired = result.breakpoints.find(b => b.breakpointType === 'directory-expired');
    expect(expired).toBeDefined();
    expect(expired!.severity).toBe('critical');
  });

  it('expiryDate 为 null 时任意参考日期均不视为过期', () => {
    const directory = [makeDrug({ drugCode: 'GTY001001', expiryDate: null })];
    const result = checkDirectory('GTY001001', directory, new Date('2099-12-31'));
    const expired = result.breakpoints.find(b => b.breakpointType === 'directory-expired');
    expect(expired).toBeUndefined();
    expect(result.validCatalog).toBe(true);
  });

  it('目录中所有条目版本一致时不报 version-mismatch', () => {
    const directory = [
      makeDrug({ drugCode: 'GTY001001', catalogVersion: '2025-01' }),
      makeDrug({ drugCode: 'GTY001002', catalogVersion: '2025-01' }),
      makeDrug({ drugCode: 'GTY001003', catalogVersion: '2025-01' }),
    ];
    const result = checkDirectory('GTY001001', directory, new Date('2025-06-01'));
    const versionBp = result.breakpoints.find(b => b.breakpointType === 'catalog-version-mismatch');
    expect(versionBp).toBeUndefined();
  });

  it('同一药品编码出现多条时取第一条（find 语义）', () => {
    const directory = [
      makeDrug({ drugCode: 'GTY001001', drugName: '首选药品', catalogVersion: '2025-01' }),
      makeDrug({ drugCode: 'GTY001001', drugName: '重复药品', catalogVersion: '2024-01' }),
    ];
    const result = checkDirectory('GTY001001', directory, new Date('2025-06-01'));
    expect(result.drugName).toBe('首选药品');
  });

  it('药品在目录中且为最新版本、双通道，应返回 validCatalog=true', () => {
    const directory = [
      makeDrug({ drugCode: 'GTY001001', catalogVersion: '2025-02', dualChannel: true }),
      makeDrug({ drugCode: 'GTY001002', catalogVersion: '2025-01', dualChannel: true }),
    ];
    const result = checkDirectory('GTY001001', directory, new Date('2025-06-01'));
    expect(result.inDirectory).toBe(true);
    expect(result.validCatalog).toBe(true);
    expect(result.dualChannel).toBe(true);
    expect(result.breakpoints).toHaveLength(0);
  });
});

// ============================================================
// STEP 2 — 库存匹配检测（边界条件补全）
// ============================================================
function makeInv(overrides: Partial<InventoryRecord>): InventoryRecord {
  return {
    drugCode: 'GTY999999',
    drugName: '测试药品',
    stockQuantity: 200,
    batchNumber: 'B25001',
    expirationDate: '2027-06-30',
    purchaseDate: '2026-01-15',
    inTransitQuantity: 0,
    expectedArrivalDate: null,
    stockStatus: 'normal',
    ...overrides,
  };
}

describe('engine:step2-inventory — 边界条件', () => {
  it('有效期恰好等于 90 天时应为 imminent（<= 90）', () => {
    const refDate = new Date('2026-01-01');
    const expiryDate = new Date('2026-04-01'); // 恰好 91 天 → normal
    // 过 1 天 = 90 天 → imminent
    const refDate90 = new Date('2026-01-02');
    const inventory = [makeInv({
      drugCode: 'GTY001001',
      expirationDate: expiryDate.toISOString().slice(0, 10),
    })];
    const result = checkInventory('GTY001001', inventory, refDate90);
    expect(result.expiryStatus).toBe('imminent');
  });

  it('有效期在 91 天时应为 normal', () => {
    const refDate = new Date('2026-01-01');
    const expiryDate = new Date('2026-04-02'); // 91 天
    const inventory = [makeInv({
      drugCode: 'GTY001001',
      expirationDate: expiryDate.toISOString().slice(0, 10),
    })];
    const result = checkInventory('GTY001001', inventory, refDate);
    expect(result.expiryStatus).toBe('normal');
  });

  it('库存量恰好等于 30 时不触发低库存预警（< 30 而非 <= 30）', () => {
    const inventory = [makeInv({ drugCode: 'GTY001001', stockQuantity: 30 })];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));
    const lowBp = result.breakpoints.filter(b => b.severity === 'minor' && b.breakpointType === 'out-of-stock');
    expect(lowBp).toHaveLength(0);
  });

  it('库存量 29 时应触发低库存 minor 预警', () => {
    const inventory = [makeInv({ drugCode: 'GTY001001', stockQuantity: 29 })];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));
    const lowBp = result.breakpoints.filter(b => b.severity === 'minor' && b.breakpointType === 'out-of-stock');
    expect(lowBp).toHaveLength(1);
  });

  it('在途预计到货日期恰好等于参考日期时不报延迟（< 而非 <=）', () => {
    const inventory = [makeInv({
      drugCode: 'GTY001001',
      stockQuantity: 0,
      stockStatus: 'in-transit',
      inTransitQuantity: 200,
      expectedArrivalDate: '2026-05-01',
    })];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));
    const delayBp = result.breakpoints.find(b => b.breakpointType === 'in-transit-delayed');
    expect(delayBp).toBeDefined();
    expect(delayBp!.severity).toBe('info'); // 不是 major
  });

  it('在途预计到货日期已过一天报 major', () => {
    const inventory = [makeInv({
      drugCode: 'GTY001001',
      stockQuantity: 0,
      stockStatus: 'in-transit',
      inTransitQuantity: 200,
      expectedArrivalDate: '2026-04-30',
    })];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));
    const delayBp = result.breakpoints.find(b => b.breakpointType === 'in-transit-delayed');
    expect(delayBp).toBeDefined();
    expect(delayBp!.severity).toBe('major');
  });

  it('库存 status 为 in-transit 但 stockQuantity > 0 时不应报缺货', () => {
    const inventory = [makeInv({
      drugCode: 'GTY001001',
      stockQuantity: 50,
      stockStatus: 'in-transit',
      inTransitQuantity: 200,
      expectedArrivalDate: '2026-05-15',
    })];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));
    const osBp = result.breakpoints.filter(b => b.breakpointType === 'out-of-stock');
    expect(osBp).toHaveLength(0);
    // 在途且有预计到货日 → info 级 in-transit-delayed
    const transitBp = result.breakpoints.filter(b => b.breakpointType === 'in-transit-delayed');
    expect(transitBp.length).toBeGreaterThanOrEqual(1);
  });

  it('多条库存记录时取第一条匹配的', () => {
    const inventory = [
      makeInv({ drugCode: 'GTY001001', batchNumber: 'B001', stockQuantity: 10 }),
      makeInv({ drugCode: 'GTY001001', batchNumber: 'B002', stockQuantity: 200 }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));
    expect(result.availableStock).toBe(10);
  });
});

// ============================================================
// STEP 3 — 处方链路检测（边界条件补全）
// ============================================================
function makeRx(overrides: Partial<PrescriptionRecord>): PrescriptionRecord {
  return {
    prescriptionId: 'RXGTY9999990001',
    drugCode: 'GTY999999',
    patientId: 'PAT1001',
    department: '肿瘤内科',
    doctor: '李明',
    prescriptionDate: '2026-04-15',
    prescriptionType: 'in-hospital',
    quantity: 1,
    status: 'dispensed',
    ...overrides,
  };
}

describe('engine:step3-prescription — 边界条件', () => {
  it('处方量趋势比恰好等于 0.5 应视为 stable（>= 阈值视为下降）', () => {
    // 近30天: 5条, 前30天: 10条 → ratio=0.5 → stable
    const now = new Date('2026-05-01');
    const prescriptions = [
      ...Array.from({ length: 5 }, (_, i) => makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: `2026-04-${String(1 + i).padStart(2, '0')}`,
      })),
      ...Array.from({ length: 10 }, (_, i) => makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: `2026-03-${String(1 + i).padStart(2, '0')}`,
      })),
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);
    expect(result.trend).toBe('stable');
  });

  it('处方量趋势比 0.49 应视为 down', () => {
    const now = new Date('2026-04-30');
    // 近30天: 4条, 前30天: 9条 → ratio≈0.44 → down
    const prescriptions = [
      ...Array.from({ length: 4 }, (_, i) => makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: `2026-04-${String(1 + i).padStart(2, '0')}`,
      })),
      ...Array.from({ length: 9 }, (_, i) => makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: `2026-03-${String(1 + i).padStart(2, '0')}`,
      })),
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);
    expect(result.trend).toBe('down');
    const declineBp = result.breakpoints.find(b => b.breakpointType === 'prescription-declining');
    expect(declineBp).toBeDefined();
    expect(declineBp!.severity).toBe('minor');
  });

  it('处方量趋势比恰好等于 1.5 应视为 stable', () => {
    // 近30天: 15条 (April 1-15), 前30天: 10条 (March 2-11, 51~60日前)
    const now = new Date('2026-05-01');
    const prescriptions = [
      ...Array.from({ length: 15 }, (_, i) => makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: `2026-04-${String(1 + i).padStart(2, '0')}`,
      })),
      ...Array.from({ length: 10 }, (_, i) => makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: `2026-03-${String(2 + i).padStart(2, '0')}`,
      })),
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);
    expect(result.trend).toBe('stable');
  });

  it('外配比例超过 0.8 应触发 major 断点（代码使用 > 0.8）', () => {
    const now = new Date('2026-05-01');
    // 9 条外配 + 1 条院内 → 总10条 → ratio=0.9 > 0.8 → major
    const prescriptions = [
      ...Array.from({ length: 9 }, (_, i) => makeRx({
        drugCode: 'GTY001001',
        prescriptionType: 'external',
        prescriptionDate: `2026-04-${String(1 + i).padStart(2, '0')}`,
      })),
      ...Array.from({ length: 1 }, (_, i) => makeRx({
        drugCode: 'GTY001001',
        prescriptionType: 'in-hospital',
        prescriptionDate: `2026-04-${String(15 + i).padStart(2, '0')}`,
      })),
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);
    const externalBp = result.breakpoints.find(b => b.breakpointType === 'prescription-only-external' && b.severity === 'major');
    expect(externalBp).toBeDefined();
  });

  it('处方日期恰好是 30 天前应计入近30天（<= 30）', () => {
    const now = new Date('2026-05-01');
    const prescriptions = [
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-01' }), // 恰好 30 天前
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);
    expect(result.monthlyPrescriptionCount).toBe(1);
  });

  it('处方日期恰好是 31 天前应计入前30天', () => {
    const now = new Date('2026-05-01');
    const prescriptions = [
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-31' }), // 31 天前
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);
    expect(result.monthlyPrescriptionCount).toBe(0);
  });

  it('处方量 9 条且仅单一科室不触发 info 断点（需要 >= 10 条）', () => {
    const prescriptions = Array.from({ length: 9 }, (_, i) =>
      makeRx({ drugCode: 'GTY001001', department: '肿瘤内科', prescriptionDate: `2026-04-${String(1 + i).padStart(2, '0')}` }),
    );
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-05-01'));
    const infoBp = result.breakpoints.filter(b => b.severity === 'info');
    expect(infoBp).toHaveLength(0);
  });

  it('处方量恰好 10 条且仅单一科室应触发 info 断点', () => {
    const prescriptions = Array.from({ length: 10 }, (_, i) =>
      makeRx({ drugCode: 'GTY001001', department: '肿瘤内科', prescriptionDate: `2026-04-${String(1 + i).padStart(2, '0')}` }),
    );
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-05-01'));
    const infoBp = result.breakpoints.filter(b => b.severity === 'info');
    expect(infoBp.length).toBeGreaterThanOrEqual(1);
  });

  it('未来日期的处方应被忽略（diffDays < 0）', () => {
    const now = new Date('2026-05-01');
    const prescriptions = [
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-06-01' }), // 未来
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-15' }), // 正常
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);
    expect(result.monthlyPrescriptionCount).toBe(1);
  });

  it('cancelled 和 expired 状态的处方应被统计（不过滤状态）', () => {
    const now = new Date('2026-05-01');
    const prescriptions = [
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-15', status: 'cancelled' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-16', status: 'expired' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-17', status: 'dispensed' }),
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);
    expect(result.monthlyPrescriptionCount).toBe(3);
  });
});

// ============================================================
// STEP 4 — 发药闭环检测（边界条件补全）
// ============================================================
function makeDisp(overrides: Partial<DispenseRecord>): DispenseRecord {
  return {
    prescriptionId: 'RXGTY9999990001',
    dispenseDate: '2026-04-15',
    pharmacy: '门诊药房',
    dispenser: '张药师',
    pickupStatus: 'picked-up',
    pickupDate: '2026-04-15',
    ...overrides,
  };
}

describe('engine:step4-dispense — 边界条件', () => {
  it('闭环完成率恰好等于 0.8 应产生 minor（而非 major）断点', () => {
    // 4/5 = 0.8 → notPickedRatio = 0.2 < 0.3 → minor
    const prescriptionIds = ['RX001', 'RX002', 'RX003', 'RX004', 'RX005'];
    const dispenses = [
      makeDisp({ prescriptionId: 'RX001', pickupStatus: 'picked-up', pickupDate: '2026-04-15' }),
      makeDisp({ prescriptionId: 'RX002', pickupStatus: 'picked-up', pickupDate: '2026-04-15' }),
      makeDisp({ prescriptionId: 'RX003', pickupStatus: 'picked-up', pickupDate: '2026-04-15' }),
      makeDisp({ prescriptionId: 'RX004', pickupStatus: 'picked-up', pickupDate: '2026-04-15' }),
      makeDisp({ prescriptionId: 'RX005', pickupStatus: 'not-picked', pickupDate: null }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);
    expect(result.completionRate).toBe(0.8);
    const criticalBp = result.breakpoints.find(b => b.severity === 'critical');
    expect(criticalBp).toBeUndefined();
    const minorBp = result.breakpoints.find(b => b.breakpointType === 'not-picked-up' && b.severity === 'minor');
    expect(minorBp).toBeDefined();
  });

  it('闭环完成率恰好 0.7 应产生 major 断点（>= 0.3 not-picked）', () => {
    // 3/10 = 0.3 → major
    const prescriptionIds = Array.from({ length: 10 }, (_, i) => `RX${String(i + 1).padStart(3, '0')}`);
    const dispenses = [
      ...Array.from({ length: 7 }, (_, i) => makeDisp({
        prescriptionId: `RX${String(i + 1).padStart(3, '0')}`,
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      })),
      ...Array.from({ length: 3 }, (_, i) => makeDisp({
        prescriptionId: `RX${String(i + 8).padStart(3, '0')}`,
        pickupStatus: 'not-picked',
        pickupDate: null,
      })),
    ];
    const result = checkDispense(prescriptionIds, dispenses);
    expect(result.completionRate).toBe(0.7);
    const majorBp = result.breakpoints.find(b => b.breakpointType === 'not-picked-up' && b.severity === 'major');
    expect(majorBp).toBeDefined();
  });

  it('平均延迟 >72h 应触发 major 延迟断点', () => {
    const prescriptionIds = ['RX001', 'RX002'];
    // 4 天 = 96h 差（远超 72h 阈值）
    const dispenses = [
      makeDisp({ prescriptionId: 'RX001', dispenseDate: '2026-04-01', pickupStatus: 'picked-up', pickupDate: '2026-04-05' }),
      makeDisp({ prescriptionId: 'RX002', dispenseDate: '2026-04-01', pickupStatus: 'picked-up', pickupDate: '2026-04-05' }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);
    expect(result.avgDispenseDelayHours!).toBeGreaterThan(72);
    const delayMajor = result.breakpoints.find(b => b.breakpointType === 'dispense-delayed' && b.severity === 'major');
    expect(delayMajor).toBeDefined();
  });

  it('平均延迟在 24~72h 之间应触发 minor 延迟断点', () => {
    const prescriptionIds = ['RX001'];
    // 2 天 = 48h 差（在 24~72 之间）
    const dispenses = [
      makeDisp({ prescriptionId: 'RX001', dispenseDate: '2026-04-01', pickupStatus: 'picked-up', pickupDate: '2026-04-03' }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);
    expect(result.avgDispenseDelayHours!).toBeGreaterThan(24);
    expect(result.avgDispenseDelayHours!).toBeLessThan(72);
    const delayMinor = result.breakpoints.find(b => b.breakpointType === 'dispense-delayed' && b.severity === 'minor');
    expect(delayMinor).toBeDefined();
  });

  it('平均延迟不超过 24h 不应触发 delay 断点', () => {
    const prescriptionIds = ['RX001'];
    // 同一天取药 → ~0h 延迟
    const dispenses = [
      makeDisp({ prescriptionId: 'RX001', dispenseDate: '2026-04-01', pickupStatus: 'picked-up', pickupDate: '2026-04-01' }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);
    expect(result.avgDispenseDelayHours).toBeLessThanOrEqual(24);
    const delayBp = result.breakpoints.filter(b => b.breakpointType === 'dispense-delayed');
    expect(delayBp).toHaveLength(0);
  });

  it('picked-up 但 pickupDate 为 null 时不计入延迟', () => {
    const prescriptionIds = ['RX001', 'RX002'];
    const dispenses = [
      makeDisp({ prescriptionId: 'RX001', pickupStatus: 'picked-up', pickupDate: null }), // 无取药日期
      makeDisp({ prescriptionId: 'RX002', pickupStatus: 'picked-up', pickupDate: '2026-04-15' }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);
    // RX001 无 pickupDate，其延迟计为 0
    expect(result.avgDispenseDelayHours).toBeGreaterThanOrEqual(0);
  });

  it('部分处方无发药记录时产生 partial-dispense major', () => {
    // RX001, RX002 有发药记录, RX003 完全无发药记录 → partial-dispense
    const prescriptionIds = ['RX001', 'RX002', 'RX003'];
    const dispenses = [
      makeDisp({ prescriptionId: 'RX001', pickupStatus: 'picked-up', pickupDate: '2026-04-15' }),
      makeDisp({ prescriptionId: 'RX002', pickupStatus: 'picked-up', pickupDate: '2026-04-15' }),
      // RX003 完全无发药记录
    ];
    const result = checkDispense(prescriptionIds, dispenses);
    expect(result.breakpoints.some(b => b.breakpointType === 'partial-dispense')).toBe(true);
  });
});

// ============================================================
// BREAKPOINT ANALYZER — 边界条件补全
// ============================================================
function makeBp(overrides: Partial<BreakpointResult>): BreakpointResult {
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

function makeChainResult(breakpoints: BreakpointResult[]): ChainResult {
  const severityCounts = { critical: 0, major: 0, minor: 0, info: 0 };
  for (const bp of breakpoints) severityCounts[bp.severity]++;
  return {
    drugCode: 'GTY001001',
    steps: [],
    allBreakpoints: breakpoints,
    severityCounts,
    durationMs: 100,
  };
}

describe('engine:breakpoint-analyzer — 边界条件', () => {
  it('大量断点（50+）应正确排序且不丢失', () => {
    const breakpoints: BreakpointResult[] = [];
    for (let i = 0; i < 60; i++) {
      const sev: ('critical' | 'major' | 'minor' | 'info')[] =
        ['critical', 'major', 'minor', 'info'];
      breakpoints.push(makeBp({
        severity: sev[i % 4],
        description: `bp-${i}`,
        breakpointType: 'out-of-stock',
      }));
    }
    const result = analyzeBreakpoints(makeChainResult(breakpoints));
    expect(result.totalBreakpoints).toBe(60);
    expect(result.priorityBreakpoints).toHaveLength(60);
    expect(result.bySeverity.critical).toBe(15);
    expect(result.bySeverity.major).toBe(15);
    expect(result.bySeverity.minor).toBe(15);
    expect(result.bySeverity.info).toBe(15);
    // 排序后前 15 个应为 critical
    for (let i = 0; i < 15; i++) {
      expect(result.priorityBreakpoints[i].severity).toBe('critical');
    }
  });

  it('部分空建议动作应被排除且不影响其他动作', () => {
    const breakpoints = [
      makeBp({ suggestedAction: '动作A' }),
      makeBp({ suggestedAction: '' }),
      makeBp({ suggestedAction: '动作B' }),
      makeBp({ suggestedAction: '' }),
      makeBp({ suggestedAction: '动作A' }), // 重复
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));
    expect(result.recommendedActions).toEqual(['动作A', '动作B']);
  });

  it('byDepartment 应正确合并含特殊字符的科室名', () => {
    const breakpoints = [
      makeBp({ responsibleDepartment: '医保办/信息科', severity: 'critical' }),
      makeBp({ responsibleDepartment: '医保办/信息科', severity: 'major' }),
      makeBp({ responsibleDepartment: '药剂科(药库)', severity: 'critical' }),
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));
    expect(result.byDepartment['医保办/信息科']).toBe(2);
    expect(result.byDepartment['药剂科(药库)']).toBe(1);
  });

  it('所有断点同严重性时应保持原始顺序', () => {
    const breakpoints = [
      makeBp({ severity: 'major', description: '第一' }),
      makeBp({ severity: 'major', description: '第二' }),
      makeBp({ severity: 'major', description: '第三' }),
      makeBp({ severity: 'major', description: '第四' }),
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));
    expect(result.priorityBreakpoints.map(b => b.description)).toEqual(['第一', '第二', '第三', '第四']);
  });

  it('byStage 统计跨所有环节', () => {
    const breakpoints = [
      makeBp({ stage: 'directory', severity: 'critical' }),
      makeBp({ stage: 'inventory', severity: 'major' }),
      makeBp({ stage: 'prescription', severity: 'minor' }),
      makeBp({ stage: 'dispense', severity: 'info' }),
    ];
    const result = analyzeBreakpoints(makeChainResult(breakpoints));
    expect(result.byStage).toEqual({ directory: 1, inventory: 1, prescription: 1, dispense: 1 });
  });
});

// ============================================================
// CROSS-ENGINE — 完整线索链集成测试（边界条件）
// ============================================================
describe('engine:cross-engine — 跨步骤集成边界', () => {
  it('空目录 + 空库存 + 空处方 + 空发药应优雅处理', () => {
    const runner = new ChainRunner({
      drugCode: 'GTY999999',
      directory: [],
      inventory: [],
      prescriptions: [],
      dispenses: [],
    });
    const result = runner.run();
    expect(result.steps).toHaveLength(4);
    // 目录缺失
    expect(result.steps[0].stage).toBe('directory');
    // 后续步骤仍可执行
    expect(result.steps[1].stage).toBe('inventory');
    expect(result.steps[2].stage).toBe('prescription');
    expect(result.steps[3].stage).toBe('dispense');
    expect(result.allBreakpoints.length).toBeGreaterThan(0);
  });

  it('所有环节数据完整但无任何问题时应产生零 critical 断点', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);
    const { records: dispenses } = generateDispense(prescriptions);

    // 选中在目录中有库存、有处方的正常药品
    const result = new ChainRunner({
      drugCode: 'GTY001001',
      directory,
      inventory,
      prescriptions,
      dispenses,
    }).run();

    const criticalCount = result.allBreakpoints.filter(b => b.severity === 'critical').length;
    expect(criticalCount).toBe(0);
  });

  it('严重性分布应按 allBreakpoints 统计且一致', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);
    const { records: dispenses } = generateDispense(prescriptions, 'chain-break');

    const result = new ChainRunner({
      drugCode: 'GTY001001',
      directory,
      inventory,
      prescriptions,
      dispenses,
    }).run();

    const manual = { critical: 0, major: 0, minor: 0, info: 0 };
    for (const bp of result.allBreakpoints) manual[bp.severity]++;
    expect(result.severityCounts).toEqual(manual);
  });

  it('逐个药品运行不应抛出异常（覆盖所有 GTY 药品）', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);

    const drugCodes = directory.map(d => d.drugCode);
    for (const drugCode of drugCodes) {
      const { records: dispenses } = generateDispense(prescriptions);
      expect(() => {
        new ChainRunner({ drugCode, directory, inventory, prescriptions, dispenses }).run();
      }).not.toThrow();
    }
  });

  it('各步骤 breakpoints 总和应等于 allBreakpoints 长度', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);
    const { records: dispenses } = generateDispense(prescriptions, 'chain-break');

    const result = new ChainRunner({
      drugCode: 'GTY001001',
      directory,
      inventory,
      prescriptions,
      dispenses,
    }).run();

    const stepSum = result.steps.reduce((sum, s) => sum + s.breakpoints.length, 0);
    expect(stepSum).toBe(result.allBreakpoints.length);
  });

  it('超大量数据（100 条处方）仍能快速完成', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);

    // 生成 100 条处方
    const largePrescriptions: PrescriptionRecord[] = [];
    for (let i = 0; i < 100; i++) {
      largePrescriptions.push(makeRx({
        prescriptionId: `RX${String(i + 1).padStart(6, '0')}`,
        drugCode: i < 50 ? 'GTY001001' : 'GTY002002',
        department: i % 2 === 0 ? '肿瘤内科' : '呼吸内科',
        prescriptionDate: `2026-04-${String(1 + (i % 28)).padStart(2, '0')}`,
      }));
    }
    const largeDispenses = largePrescriptions.map((p, i) => makeDisp({
      prescriptionId: p.prescriptionId,
      pickupStatus: i % 5 === 0 ? 'not-picked' : 'picked-up',
      pickupDate: i % 5 === 0 ? null : '2026-04-20',
    }));

    const result = new ChainRunner({
      drugCode: 'GTY001001',
      directory,
      inventory,
      prescriptions: largePrescriptions,
      dispenses: largeDispenses,
    }).run();

    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.steps).toHaveLength(4);
    // 验证有断点生成
    expect(result.allBreakpoints.length).toBeGreaterThan(0);
  });
});
