import { describe, it, expect } from 'vitest';
import { checkDispense } from '../src/engine/step4-dispense.js';
import { generateDispense } from '../src/data/dispense-generator.js';
import { generatePrescriptions } from '../src/data/prescription-generator.js';
import { generateInventory } from '../src/data/inventory-generator.js';
import { generateDirectory } from '../src/data/directory-generator.js';
import { DispenseRecord } from '../src/types/index.js';

/**
 * 辅助函数：构建单条发药记录的简便方法
 */
function makeDispense(overrides: Partial<DispenseRecord>): DispenseRecord {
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

describe('checkDispense - 发药闭环检测', () => {
  // ---------- 场景1：全部正常闭环（所有处方已取药） ----------
  it('全部处方已完成闭环，不应产生断点', () => {
    const prescriptionIds = ['RX001', 'RX002', 'RX003'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX002',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX003',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    expect(result.totalPrescriptions).toBe(3);
    expect(result.completedDispenseCount).toBe(3);
    expect(result.completionRate).toBe(1);
    expect(result.pendingPickupIds).toHaveLength(0);
    expect(result.breakpoints).toHaveLength(0);
  });

  // ---------- 场景2：无处方需检测（空列表） ----------
  it('空处方列表应返回全零结果，无断点', () => {
    const result = checkDispense([], []);

    expect(result.totalPrescriptions).toBe(0);
    expect(result.completedDispenseCount).toBe(0);
    expect(result.completionRate).toBe(0);
    expect(result.pendingPickupIds).toHaveLength(0);
    expect(result.avgDispenseDelayHours).toBeNull();
    expect(result.breakpoints).toHaveLength(0);
  });

  // ---------- 场景3：无任何发药记录 ----------
  it('有处方但无发药记录应产生 critical 断点', () => {
    const prescriptionIds = ['RX001', 'RX002'];
    const result = checkDispense(prescriptionIds, []);

    expect(result.totalPrescriptions).toBe(2);
    expect(result.completedDispenseCount).toBe(0);
    expect(result.completionRate).toBe(0);
    expect(result.pendingPickupIds).toHaveLength(2);
    expect(result.avgDispenseDelayHours).toBeNull();
    expect(result.breakpoints).toHaveLength(1);
    expect(result.breakpoints[0].breakpointType).toBe('partial-dispense');
    expect(result.breakpoints[0].severity).toBe('critical');
  });

  // ---------- 场景4：少量未取药（minor 级） ----------
  it('少量处方未取药应产生 minor 级断点', () => {
    const prescriptionIds = ['RX001', 'RX002', 'RX003', 'RX004', 'RX005'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX002',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX003',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX004',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX005',
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    expect(result.completedDispenseCount).toBe(4);
    expect(result.completionRate).toBe(0.8);
    expect(result.pendingPickupIds).toHaveLength(1);
    const notPickedBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'not-picked-up' && bp.severity === 'minor',
    );
    expect(notPickedBp).toBeDefined();
  });

  // ---------- 场景5：大量未取药（major 级） ----------
  it('30%以上处方未取药应产生 major 级断点', () => {
    const prescriptionIds = ['RX001', 'RX002', 'RX003'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX002',
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
      makeDispense({
        prescriptionId: 'RX003',
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    expect(result.completionRate).toBeCloseTo(0.33, 1);
    expect(result.pendingPickupIds).toHaveLength(2);
    const notPickedBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'not-picked-up' && bp.severity === 'major',
    );
    expect(notPickedBp).toBeDefined();
  });

  // ---------- 场景6：80%以上未取药（critical 级） ----------
  it('80%以上处方未取药应产生 critical 级断点', () => {
    const prescriptionIds = ['RX001', 'RX002', 'RX003', 'RX004', 'RX005'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX002',
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
      makeDispense({
        prescriptionId: 'RX003',
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
      makeDispense({
        prescriptionId: 'RX004',
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
      makeDispense({
        prescriptionId: 'RX005',
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    expect(result.completionRate).toBeCloseTo(0.2, 1);
    expect(result.pendingPickupIds).toHaveLength(4);
    const criticalBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'not-picked-up' && bp.severity === 'critical',
    );
    expect(criticalBp).toBeDefined();
  });

  // ---------- 场景7：发药延迟（major） ----------
  it('平均发药到取药延迟超过72小时应产生 major 级断点', () => {
    const prescriptionIds = ['RX001', 'RX002'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        dispenseDate: '2026-04-01',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-08', // 7天后取药
      }),
      makeDispense({
        prescriptionId: 'RX002',
        dispenseDate: '2026-04-01',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-10', // 9天后取药
      }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    expect(result.avgDispenseDelayHours).toBeGreaterThan(72);
    const delayBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'dispense-delayed' && bp.severity === 'major',
    );
    expect(delayBp).toBeDefined();
  });

  // ---------- 场景8：发药延迟（minor） ----------
  it('平均发药到取药延迟24-72小时应产生 minor 级断点', () => {
    const prescriptionIds = ['RX001', 'RX002'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        dispenseDate: '2026-04-01',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-02', // 1天后取药
      }),
      makeDispense({
        prescriptionId: 'RX002',
        dispenseDate: '2026-04-01',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-03', // 2天后取药
      }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    expect(result.avgDispenseDelayHours).toBeGreaterThan(24);
    expect(result.avgDispenseDelayHours).toBeLessThan(72);
    const delayBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'dispense-delayed' && bp.severity === 'minor',
    );
    expect(delayBp).toBeDefined();
  });

  // ---------- 场景9：部分闭环（partial-dispense） ----------
  it('部分处方无发药记录、部分已发药应产生 partial-dispense 断点', () => {
    const prescriptionIds = ['RX001', 'RX002', 'RX003'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX002',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      // RX003 无发药记录
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    // 有1条 partial-dispense（RX003有处方但无发药记录）
    // plus 可能有 not-picked-up minor（因为 1/3 未闭环）
    const partialBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'partial-dispense',
    );
    expect(partialBp).toBeDefined();
    expect(partialBp!.severity).toBe('major');
  });

  // ---------- 场景10：不相关的发药记录不应影响结果 ----------
  it('只检测匹配 prescriptionId 的发药记录', () => {
    const prescriptionIds = ['RX001', 'RX002'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX002',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX999', // 无关处方
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
      makeDispense({
        prescriptionId: 'RX888', // 无关处方
        pickupStatus: 'not-picked',
        pickupDate: null,
      }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    expect(result.totalPrescriptions).toBe(2);
    expect(result.completedDispenseCount).toBe(2);
    expect(result.completionRate).toBe(1);
    expect(result.breakpoints).toHaveLength(0);
  });

  // ---------- 场景11：pending 状态视为未闭环 ----------
  it('pending 状态的处方应计入未闭环', () => {
    const prescriptionIds = ['RX001', 'RX002'];
    const dispenses = [
      makeDispense({
        prescriptionId: 'RX001',
        pickupStatus: 'picked-up',
        pickupDate: '2026-04-15',
      }),
      makeDispense({
        prescriptionId: 'RX002',
        pickupStatus: 'pending',
        pickupDate: null,
      }),
    ];
    const result = checkDispense(prescriptionIds, dispenses);

    expect(result.completedDispenseCount).toBe(1);
    expect(result.pendingPickupIds).toHaveLength(1);
    expect(result.pendingPickupIds).toContain('RX002');
  });

  // ---------- 场景12：使用真实生成器数据验证返回结构 ----------
  it('使用真实发药生成数据，验证返回结构', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const prescriptions = generatePrescriptions(inventory);
    const { records: dispenses } = generateDispense(prescriptions, 'not-picked-up');

    const rxIds = prescriptions
      .filter((p) => p.drugCode === 'GTY001001' && p.status !== 'cancelled' && p.status !== 'expired')
      .map((p) => p.prescriptionId);

    const result = checkDispense(rxIds, dispenses);

    expect(result.stage).toBe('dispense');
    expect(result.totalPrescriptions).toBeGreaterThan(0);
    expect(typeof result.completedDispenseCount).toBe('number');
    expect(typeof result.completionRate).toBe('number');
    expect(Array.isArray(result.pendingPickupIds)).toBe(true);
    expect(Array.isArray(result.breakpoints)).toBe(true);
  });
});
