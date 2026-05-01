import { describe, it, expect } from 'vitest';
import {
  validateDrugCode,
  validateScenario,
  validateOutputFormat,
  validateDataSources,
  checkScenarioConsistency,
  formatAvailableDrugCodes,
  formatValidationResult,
  VALID_SCENARIOS,
  VALID_OUTPUT_FORMATS,
} from '../src/cli/validation.js';
import type { DrugEntry, InventoryRecord, PrescriptionRecord, DispenseRecord } from '../src/types/index.js';

describe('validateDrugCode', () => {
  // ========== 合法编码 ==========
  it('接受标准药品编码 GTY001001', () => {
    const result = validateDrugCode('GTY001001');
    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it('接受 GTY999999', () => {
    const result = validateDrugCode('GTY999999');
    expect(result.valid).toBe(true);
  });

  it('接受各治疗领域编码', () => {
    const codes = ['GTY001001', 'GTY002001', 'GTY003001', 'GTY004001', 'GTY005001', 'GTY006001', 'GTY007001'];
    for (const code of codes) {
      expect(validateDrugCode(code).valid).toBe(true);
    }
  });

  // ========== 空/边界 ==========
  it('拒绝空字符串', () => {
    const result = validateDrugCode('');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('不能为空');
    expect(result.suggestion).toBeTruthy();
  });

  it('拒绝 null/undefined（通过空字符串模拟）', () => {
    const result = validateDrugCode('');
    expect(result.valid).toBe(false);
  });

  it('拒绝仅空格的字符串', () => {
    const result = validateDrugCode('   ');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('不能为空');
  });

  // ========== 长度异常 ==========
  it('拒绝过短的编码 GTY001', () => {
    const result = validateDrugCode('GTY001');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('长度不正确');
    expect(result.suggestion).toContain('不足9位');
  });

  it('拒绝过长的编码 GTY00100100', () => {
    const result = validateDrugCode('GTY00100100');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('长度不正确');
    expect(result.suggestion).toContain('超过9位');
  });

  it('拒绝恰好8位的编码 GTY00100', () => {
    const result = validateDrugCode('GTY00100');
    expect(result.valid).toBe(false);
  });

  it('拒绝恰好10位的编码 GTY0010011', () => {
    const result = validateDrugCode('GTY0010011');
    expect(result.valid).toBe(false);
  });

  // ========== 前缀异常 ==========
  it('拒绝不以GTY开头的编码 ABC001001', () => {
    const result = validateDrugCode('ABC001001');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('GTY');
  });

  it('拒绝小写前缀 gty001001', () => {
    const result = validateDrugCode('gty001001');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('GTY');
  });

  it('拒绝部分匹配前缀 GT001001（长度不足优先捕获）', () => {
    const result = validateDrugCode('GT001001');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('长度不正确');
  });

  // ========== 非法字符 ==========
  it('拒绝包含字母的编码 GTY00A001', () => {
    const result = validateDrugCode('GTY00A001');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('非法字符');
  });

  it('拒绝包含特殊符号的编码 GTY00@001', () => {
    const result = validateDrugCode('GTY00@001');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('非法字符');
  });

  it('拒绝包含中文的编码 GTY国谈001（JS长度中文字符占1位，长度优先捕获）', () => {
    const result = validateDrugCode('GTY国谈001');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('长度不正确');
  });

  it('拒绝包含空格的编码 GTY00 1001', () => {
    const result = validateDrugCode('GTY00 1001');
    expect(result.valid).toBe(false);
  });

  // ========== 修剪空格 ==========
  it('自动trim前后空格后验证通过', () => {
    const result = validateDrugCode('GTY001001 ');
    expect(result.valid).toBe(true);
  });

  it('自动trim前后空格后验证通过（前后均有空格）', () => {
    const result = validateDrugCode('  GTY001001  ');
    expect(result.valid).toBe(true);
  });
});

describe('validateScenario', () => {
  it('接受所有预定义场景ID', () => {
    for (const scenario of VALID_SCENARIOS) {
      const result = validateScenario(scenario);
      expect(result.valid).toBe(true);
    }
  });

  it('接受 mixed（默认场景）', () => {
    const result = validateScenario('mixed');
    expect(result.valid).toBe(true);
  });

  it('拒绝空字符串', () => {
    const result = validateScenario('');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('不能为空');
  });

  it('拒绝未知场景ID', () => {
    const result = validateScenario('unknown-scenario');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('未知');
    expect(result.suggestion).toContain('mixed');
  });

  it('拒绝包含特殊字符的场景ID', () => {
    const result = validateScenario('out-of-stock!');
    expect(result.valid).toBe(false);
  });

  it('拒绝数字场景ID', () => {
    const result = validateScenario('123');
    expect(result.valid).toBe(false);
  });

  // 大小写不敏感
  it('接受大小写变体 Mixed', () => {
    const result = validateScenario('Mixed');
    expect(result.valid).toBe(true);
  });

  it('接受全大写 OUT_OF_STOCK', () => {
    // 注意：场景ID中包含连字符，全大写会破坏连字符
    const result = validateScenario('OUT_OF_STOCK');
    expect(result.valid).toBe(false);
  });

  it('接受全大写 MIXED', () => {
    const result = validateScenario('MIXED');
    expect(result.valid).toBe(true);
  });
});

describe('validateOutputFormat', () => {
  it('接受所有预定义输出格式', () => {
    for (const fmt of VALID_OUTPUT_FORMATS) {
      const result = validateOutputFormat(fmt);
      expect(result.valid).toBe(true);
    }
  });

  it('返回标准化小写格式', () => {
    expect(validateOutputFormat('JSON').normalizedFormat).toBe('json');
    expect(validateOutputFormat('Md').normalizedFormat).toBe('md');
    expect(validateOutputFormat('TXT').normalizedFormat).toBe('txt');
  });

  it('拒绝空字符串', () => {
    const result = validateOutputFormat('');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('不能为空');
  });

  it('拒绝不支持的格式 html', () => {
    const result = validateOutputFormat('html');
    expect(result.valid).toBe(false);
    expect(result.suggestion).toContain('可选格式');
  });

  it('拒绝数字格式', () => {
    const result = validateOutputFormat('123');
    expect(result.valid).toBe(false);
  });

  it('模糊匹配建议：jsonn → json', () => {
    const result = validateOutputFormat('jsonn');
    expect(result.valid).toBe(false);
    expect(result.suggestion).toContain('json');
  });

  it('模糊匹配建议：m → md', () => {
    const result = validateOutputFormat('m');
    expect(result.valid).toBe(false);
    expect(result.suggestion).toContain('md');
  });
});

describe('validateDataSources', () => {
  const makeDrug = (code: string, name?: string): DrugEntry => ({
    drugCode: code,
    drugName: name || `${code}-drug`,
    specification: '10mg',
    dosageForm: '片剂',
    dualChannel: true,
    catalogVersion: '2025-01',
    medicalInsuranceCategory: '国谈药',
    effectiveDate: '2025-01-01',
    expiryDate: '2026-12-31',
  });

  const makeInventory = (drugCode: string, qty?: number): InventoryRecord => ({
    drugCode,
    drugName: `${drugCode}-drug`,
    stockQuantity: qty ?? 100,
    batchNumber: 'BATCH001',
    expirationDate: '2026-12-31',
    purchaseDate: '2026-01-01',
    inTransitQuantity: 0,
    expectedArrivalDate: null,
    stockStatus: 'normal',
  });

  const makePrescription = (drugCode: string, date?: string): PrescriptionRecord => ({
    prescriptionId: `PRESC-${drugCode}-001`,
    drugCode,
    patientId: 'PAT001',
    department: '肿瘤科',
    doctor: '张医生',
    prescriptionDate: date || '2026-04-15',
    prescriptionType: 'in-hospital',
    quantity: 10,
    status: 'active',
  });

  const makeDispense = (prescriptionId: string, pickupStatus?: string, pickupDate?: string | null): DispenseRecord => ({
    prescriptionId,
    dispenseDate: '2026-04-15',
    pharmacy: '门诊药房',
    dispenser: '李药师',
    pickupStatus: (pickupStatus || 'picked-up') as 'picked-up' | 'pending' | 'not-picked',
    pickupDate: pickupDate === undefined ? '2026-04-15' : pickupDate,
  });

  // ========== 正常数据 ==========
  it('正常数据通过验证（无错误无警告）', () => {
    const result = validateDataSources(
      [makeDrug('GTY001001')],
      [makeInventory('GTY001001')],
      [makePrescription('GTY001001')],
      [makeDispense('PRESC-GTY001001-001')],
    );
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.warnings).toHaveLength(0);
  });

  // ========== 目录异常 ==========
  it('空目录报告错误', () => {
    const result = validateDataSources([], [makeInventory('GTY001001')], [makePrescription('GTY001001')], [makeDispense('P1')]);
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('目录为空');
  });

  it('null目录报告错误', () => {
    const result = validateDataSources(
      null as unknown as DrugEntry[],
      [makeInventory('GTY001001')],
      [makePrescription('GTY001001')],
      [makeDispense('P1')],
    );
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('药品目录为空，无法进行检测');
  });

  it('目录中存在不完整记录触发警告', () => {
    const incompleteDrug = makeDrug('GTY001001', '测试药');
    (incompleteDrug as any).drugCode = undefined;
    const result = validateDataSources(
      [incompleteDrug],
      [makeInventory('GTY001001')],
      [makePrescription('GTY001001')],
      [makeDispense('P1')],
    );
    expect(result.warnings.some((w) => w.includes('不完整'))).toBe(true);
  });

  it('目录存在重复编码触发警告', () => {
    const result = validateDataSources(
      [makeDrug('GTY001001'), makeDrug('GTY001001')],
      [makeInventory('GTY001001')],
      [makePrescription('GTY001001')],
      [makeDispense('P1')],
    );
    expect(result.warnings.some((w) => w.includes('重复'))).toBe(true);
  });

  // ========== 库存异常 ==========
  it('空库存台账触发警告', () => {
    const result = validateDataSources([makeDrug('GTY001001')], [], [makePrescription('GTY001001')], [makeDispense('P1')]);
    expect(result.valid).toBe(true); // 无致命错误
    expect(result.warnings.some((w) => w.includes('库存台账为空'))).toBe(true);
  });

  it('负数库存报告错误', () => {
    const badInv = makeInventory('GTY001001', -50);
    const result = validateDataSources([makeDrug('GTY001001')], [badInv], [makePrescription('GTY001001')], [makeDispense('P1')]);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('负数') && e.includes('GTY001001'))).toBe(true);
  });

  it('零库存不触发错误（零是有效值）', () => {
    const zeroInv = makeInventory('GTY001001', 0);
    const result = validateDataSources([makeDrug('GTY001001')], [zeroInv], [makePrescription('GTY001001')], [makeDispense('P1')]);
    expect(result.errors.some((e) => e.includes('负数'))).toBe(false);
  });

  it('缺少批次号触发警告', () => {
    const noBatch = makeInventory('GTY001001');
    (noBatch as any).batchNumber = '';
    const result = validateDataSources([makeDrug('GTY001001')], [noBatch], [makePrescription('GTY001001')], [makeDispense('P1')]);
    expect(result.warnings.some((w) => w.includes('批次号'))).toBe(true);
  });

  // ========== 处方异常 ==========
  it('空处方数据触发警告', () => {
    const result = validateDataSources([makeDrug('GTY001001')], [makeInventory('GTY001001')], [], [makeDispense('P1')]);
    expect(result.valid).toBe(true);
    expect(result.warnings.some((w) => w.includes('处方数据为空'))).toBe(true);
  });

  it('未来日期处方触发警告', () => {
    const future = '2030-01-01';
    const result = validateDataSources([makeDrug('GTY001001')], [makeInventory('GTY001001')], [makePrescription('GTY001001', future)], [makeDispense('P1')]);
    expect(result.warnings.some((w) => w.includes('未来时间'))).toBe(true);
  });

  it('缺少处方编号触发警告', () => {
    const orphan = makePrescription('GTY001001');
    (orphan as any).prescriptionId = '';
    const result = validateDataSources([makeDrug('GTY001001')], [makeInventory('GTY001001')], [orphan], [makeDispense('P1')]);
    expect(result.warnings.some((w) => w.includes('缺少处方编号'))).toBe(true);
  });

  // ========== 发药异常 ==========
  it('空发药记录触发警告', () => {
    const result = validateDataSources([makeDrug('GTY001001')], [makeInventory('GTY001001')], [makePrescription('GTY001001')], []);
    expect(result.valid).toBe(true);
    expect(result.warnings.some((w) => w.includes('发药记录为空'))).toBe(true);
  });

  it('已取药但缺少取药时间触发警告', () => {
    const result = validateDataSources(
      [makeDrug('GTY001001')],
      [makeInventory('GTY001001')],
      [makePrescription('GTY001001')],
      [makeDispense('P1', 'picked-up', null)],
    );
    expect(result.warnings.some((w) => w.includes('已取药') && w.includes('缺少取药时间'))).toBe(true);
  });

  it('长期待取药（>7天）触发警告', () => {
    const oldDispense = makeDispense('P1', 'pending');
    oldDispense.dispenseDate = '2020-01-01';
    const result = validateDataSources(
      [makeDrug('GTY001001')],
      [makeInventory('GTY001001')],
      [makePrescription('GTY001001')],
      [oldDispense],
    );
    expect(result.warnings.some((w) => w.includes('待取药') && w.includes('超过7天'))).toBe(true);
  });
});

describe('checkScenarioConsistency', () => {
  it('out-of-stock 场景检测到无缺货记录时报告不一致', () => {
    const drug: DrugEntry = {
      drugCode: 'GTY001001',
      drugName: '测试药',
      specification: '10mg',
      dosageForm: '片剂',
      dualChannel: true,
      catalogVersion: '2025-01',
      medicalInsuranceCategory: '国谈药',
      effectiveDate: '2025-01-01',
      expiryDate: '2026-12-31',
    };
    const inventory: InventoryRecord = {
      drugCode: 'GTY001001',
      drugName: '测试药',
      stockQuantity: 100,
      batchNumber: 'B001',
      expirationDate: '2026-12-31',
      purchaseDate: '2026-01-01',
      inTransitQuantity: 0,
      expectedArrivalDate: null,
      stockStatus: 'normal',
    };

    const result = checkScenarioConsistency('out-of-stock', [drug], [inventory]);
    expect(result.consistent).toBe(false);
    expect(result.mismatches.length).toBeGreaterThan(0);
  });

  it('out-of-stock 场景有缺货记录时一致', () => {
    const drug: DrugEntry = {
      drugCode: 'GTY001001',
      drugName: '测试药',
      specification: '10mg',
      dosageForm: '片剂',
      dualChannel: true,
      catalogVersion: '2025-01',
      medicalInsuranceCategory: '国谈药',
      effectiveDate: '2025-01-01',
      expiryDate: '2026-12-31',
    };
    const inventory: InventoryRecord = {
      drugCode: 'GTY001001',
      drugName: '测试药',
      stockQuantity: 0,
      batchNumber: 'B001',
      expirationDate: '2026-12-31',
      purchaseDate: '2026-01-01',
      inTransitQuantity: 0,
      expectedArrivalDate: null,
      stockStatus: 'out-of-stock',
    };

    const result = checkScenarioConsistency('out-of-stock', [drug], [inventory]);
    expect(result.consistent).toBe(true);
    expect(result.mismatches).toHaveLength(0);
  });

  it('默认场景（mixed）不检查', () => {
    const result = checkScenarioConsistency('mixed', [], []);
    expect(result.consistent).toBe(true);
  });

  it('all-empty 场景不检查（由调用方验证）', () => {
    const result = checkScenarioConsistency('all-empty', [], []);
    expect(result.consistent).toBe(true);
  });
});

describe('formatAvailableDrugCodes', () => {
  it('格式化药品编码列表', () => {
    const drugs: DrugEntry[] = [
      {
        drugCode: 'GTY001001',
        drugName: '帕博利珠单抗注射液',
        specification: '100mg',
        dosageForm: '注射剂',
        dualChannel: true,
        catalogVersion: '2025-01',
        medicalInsuranceCategory: '国谈药',
        effectiveDate: '2025-01-01',
        expiryDate: '2026-12-31',
      },
      {
        drugCode: 'GTY002001',
        drugName: '阿达木单抗注射液',
        specification: '40mg',
        dosageForm: '注射剂',
        dualChannel: true,
        catalogVersion: '2025-01',
        medicalInsuranceCategory: '国谈药',
        effectiveDate: '2025-01-01',
        expiryDate: '2026-12-31',
      },
    ];
    const result = formatAvailableDrugCodes(drugs);
    expect(result).toContain('GTY001001');
    expect(result).toContain('帕博利珠单抗注射液');
    expect(result).toContain('GTY002001');
    expect(result).toContain('阿达木单抗注射液');
  });

  it('空目录时返回占位符', () => {
    const result = formatAvailableDrugCodes([]);
    expect(result).toContain('无可用药品编码');
  });

  it('null目录时返回占位符', () => {
    const result = formatAvailableDrugCodes(null as unknown as DrugEntry[]);
    expect(result).toContain('无可用药品编码');
  });
});

describe('formatValidationResult', () => {
  it('格式化错误和警告', () => {
    const result = formatValidationResult({
      valid: false,
      errors: ['药品目录为空，无法进行检测'],
      warnings: ['库存台账为空（可能无任何药品库存数据）'],
    });
    expect(result).toContain('数据错误');
    expect(result).toContain('药品目录为空');
    expect(result).toContain('数据警告');
    expect(result).toContain('库存台账为空');
  });

  it('仅有警告时仍显示警告区块', () => {
    const result = formatValidationResult({
      valid: true,
      errors: [],
      warnings: ['库存台账为空（可能无任何药品库存数据）'],
    });
    expect(result).not.toContain('数据错误');
    expect(result).toContain('数据警告');
  });

  it('无错误无警告时返回空字符串', () => {
    const result = formatValidationResult({
      valid: true,
      errors: [],
      warnings: [],
    });
    expect(result).toBe('');
  });
});
