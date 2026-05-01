import { describe, it, expect } from 'vitest';
import { checkPrescription } from '../src/engine/step3-prescription.js';
import { generatePrescriptions } from '../src/data/prescription-generator.js';
import { generateInventory } from '../src/data/inventory-generator.js';
import { generateDirectory } from '../src/data/directory-generator.js';
import { PrescriptionRecord } from '../src/types/index.js';

/**
 * 辅助函数：构建单条处方记录的简便方法
 */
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

describe('checkPrescription - 处方链路检测', () => {
  // ---------- 场景1：正常开方（多科室、有外配、趋势稳定） ----------
  it('应返回正常结果：多科室开方、有外配、趋势稳定', () => {
    const now = new Date('2026-05-01');
    const prescriptions = [
      // 近30天：3条
      makeRx({
        drugCode: 'GTY001001',
        department: '肿瘤内科',
        prescriptionDate: '2026-04-20',
        prescriptionType: 'in-hospital',
      }),
      makeRx({
        drugCode: 'GTY001001',
        department: '呼吸内科',
        prescriptionDate: '2026-04-18',
        prescriptionType: 'external',
      }),
      makeRx({
        drugCode: 'GTY001001',
        department: '肿瘤内科',
        prescriptionDate: '2026-04-10',
        prescriptionType: 'in-hospital',
      }),
      // 30-60天前：4条（稳定趋势）
      makeRx({
        drugCode: 'GTY001001',
        department: '肿瘤内科',
        prescriptionDate: '2026-03-20',
        prescriptionType: 'in-hospital',
      }),
      makeRx({
        drugCode: 'GTY001001',
        department: '呼吸内科',
        prescriptionDate: '2026-03-18',
        prescriptionType: 'external',
      }),
      makeRx({
        drugCode: 'GTY001001',
        department: '肿瘤内科',
        prescriptionDate: '2026-03-10',
        prescriptionType: 'in-hospital',
      }),
      makeRx({
        drugCode: 'GTY001001',
        department: '呼吸内科',
        prescriptionDate: '2026-03-08',
        prescriptionType: 'in-hospital',
      }),
    ];
    const result = checkPrescription('GTY001001', prescriptions, now);

    expect(result.monthlyPrescriptionCount).toBe(3);
    expect(result.prescribingDepartments).toContain('肿瘤内科');
    expect(result.prescribingDepartments).toContain('呼吸内科');
    expect(result.hasExternalPrescription).toBe(true);
    expect(result.trend).toBe('stable');
    expect(result.breakpoints).toHaveLength(0);
  });

  // ---------- 场景2：无处方记录 ----------
  it('应检测到无处方断点（critical）', () => {
    const result = checkPrescription('GTY001004', [], new Date('2026-05-01'));

    expect(result.monthlyPrescriptionCount).toBe(0);
    expect(result.prescribingDepartments).toHaveLength(0);
    expect(result.trend).toBe('none');
    expect(result.breakpoints).toHaveLength(1);
    expect(result.breakpoints[0].breakpointType).toBe('no-prescription');
    expect(result.breakpoints[0].severity).toBe('critical');
  });

  // ---------- 场景3：处方量下降（近期无处方） ----------
  it('应检测到处方量下降断点（major）', () => {
    const prescriptions = [
      makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: '2026-03-01', // 超30天前
      }),
      makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: '2026-02-15', // 超30天前
      }),
    ];
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-04-10'));

    expect(result.monthlyPrescriptionCount).toBe(0);
    expect(result.trend).toBe('down');
    const declineBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'prescription-declining',
    );
    expect(declineBp).toBeDefined();
    expect(declineBp!.severity).toBe('major');
  });

  // ---------- 场景4：处方量下降（趋势下降） ----------
  it('近期下降趋势应产生 minor 级断点', () => {
    const prescriptions = [
      // 近30天：2条
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-25' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-20' }),
      // 30-60天前：8条
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-25' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-20' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-15' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-10' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-05' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-01' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-02-25' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-02-20' }),
    ];
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-05-01'));

    expect(result.trend).toBe('down');
    const declineBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'prescription-declining',
    );
    expect(declineBp).toBeDefined();
    expect(declineBp!.severity).toBe('minor');
  });

  // ---------- 场景5：上升趋势 ----------
  it('上升趋势不应产生断点', () => {
    const prescriptions = [
      // 近30天：6条
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-28' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-25' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-20' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-15' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-10' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-05' }),
      // 30-60天前：2条
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-10' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-05' }),
    ];
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-05-01'));

    expect(result.trend).toBe('up');
    const declineBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'prescription-declining',
    );
    expect(declineBp).toBeUndefined();
  });

  // ---------- 场景6：高外配比例 ----------
  it('外配比例超过80%时应检测到仅外配断点（major）', () => {
    const prescriptions = [
      // 10条外配（近30天）
      ...Array.from({ length: 10 }, (_, i) =>
        makeRx({
          drugCode: 'GTY001001',
          prescriptionDate: `2026-04-${String(10 + i).padStart(2, '0')}`,
          prescriptionType: 'external',
        }),
      ),
      // 1条院内
      makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: '2026-04-15',
        prescriptionType: 'in-hospital',
      }),
      // 1条历史院内
      makeRx({
        drugCode: 'GTY001001',
        prescriptionDate: '2026-03-01',
        prescriptionType: 'in-hospital',
      }),
    ];
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-05-01'));

    expect(result.hasExternalPrescription).toBe(true);
    const externalBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'prescription-only-external' && bp.severity === 'major',
    );
    expect(externalBp).toBeDefined();
  });

  // ---------- 场景7：单一科室开方（信息级） ----------
  it('长期仅单一科室开方应产生 info 级提示', () => {
    const prescriptions = Array.from({ length: 12 }, (_, i) =>
      makeRx({
        drugCode: 'GTY001001',
        department: '肿瘤内科',
        prescriptionDate: `2026-04-${String(1 + i).padStart(2, '0')}`,
      }),
    );
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-05-01'));

    const infoBp = result.breakpoints.find(
      (bp) =>
        bp.breakpointType === 'prescription-only-external' && bp.severity === 'info',
    );
    expect(infoBp).toBeDefined();
    expect(infoBp!.description).toContain('肿瘤内科');
  });

  // ---------- 场景8：趋势为 stable ----------
  it('趋势稳定的药品不应产生下降断点', () => {
    const prescriptions = [
      // 近30天：4条
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-25' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-20' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-15' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-10' }),
      // 30-60天前：4条
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-25' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-20' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-15' }),
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-03-10' }),
    ];
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-05-01'));

    expect(result.trend).toBe('stable');
    const declineBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'prescription-declining',
    );
    expect(declineBp).toBeUndefined();
  });

  // ---------- 场景9：非当前药品的处方不应干扰 ----------
  it('只检测匹配 drugCode 的处方', () => {
    const prescriptions = [
      makeRx({ drugCode: 'GTY001001', prescriptionDate: '2026-04-20' }),
      makeRx({ drugCode: 'GTY002001', prescriptionDate: '2026-04-20' }), // 不同药品
      makeRx({ drugCode: 'GTY003001', prescriptionDate: '2026-04-20' }), // 不同药品
    ];
    const result = checkPrescription('GTY001001', prescriptions, new Date('2026-05-01'));

    expect(result.monthlyPrescriptionCount).toBe(1);
    expect(result.prescribingDepartments).toHaveLength(1);
  });

  // ---------- 场景10：使用真实生成器数据验证返回结构 ----------
  it('使用真实生成处方数据，验证返回结构', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);
    const result = checkPrescription('GTY001001', prescriptions);

    expect(result.stage).toBe('prescription');
    expect(result.drugCode).toBe('GTY001001');
    expect(typeof result.monthlyPrescriptionCount).toBe('number');
    expect(Array.isArray(result.prescribingDepartments)).toBe(true);
    expect(typeof result.hasExternalPrescription).toBe('boolean');
    expect(['up', 'down', 'stable', 'none']).toContain(result.trend);
    expect(Array.isArray(result.breakpoints)).toBe(true);
  });
});
