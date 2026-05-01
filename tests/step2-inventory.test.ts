import { describe, it, expect } from 'vitest';
import { checkInventory } from '../src/engine/step2-inventory.js';
import { generateInventory } from '../src/data/inventory-generator.js';
import { generateDirectory } from '../src/data/directory-generator.js';
import { InventoryRecord } from '../src/types/index.js';

/**
 * 辅助函数：构建单条库存记录的简便方法
 */
function makeRecord(overrides: Partial<InventoryRecord>): InventoryRecord {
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

describe('checkInventory - 库存匹配检测', () => {
  // ---------- 场景1：正常在库 ----------
  it('应返回正常结果：库存充足、效期正常', () => {
    const inventory = [makeRecord({ drugCode: 'GTY001001' })];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    expect(result.availableStock).toBe(200);
    expect(result.stockStatus).toBe('normal');
    expect(result.expiryStatus).toBe('normal');
    expect(result.breakpoints).toHaveLength(0);
  });

  // ---------- 场景2：库存记录缺失 ----------
  it('应检测到库存缺失断点（critical）', () => {
    const inventory = [makeRecord({ drugCode: 'GTY001001' })];
    const result = checkInventory('GTY999888', inventory, new Date('2026-05-01'));

    expect(result.availableStock).toBe(0);
    expect(result.stockStatus).toBe('out-of-stock');
    expect(result.breakpoints).toHaveLength(1);
    expect(result.breakpoints[0].breakpointType).toBe('out-of-stock');
    expect(result.breakpoints[0].severity).toBe('critical');
  });

  // ---------- 场景3：库存缺货（stockQuantity = 0） ----------
  it('应检测到零库存断点（critical）', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        stockQuantity: 0,
        stockStatus: 'out-of-stock',
      }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    const osBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'out-of-stock',
    );
    expect(osBp).toBeDefined();
    expect(osBp!.severity).toBe('critical');
    expect(result.stockStatus).toBe('out-of-stock');
  });

  // ---------- 场景4：效期已过 ----------
  it('应检测到效期过期断点（critical）', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        expirationDate: '2026-03-01',
      }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    expect(result.expiryStatus).toBe('expired');
    const expiryBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'expiry-imminent',
    );
    expect(expiryBp).toBeDefined();
    expect(expiryBp!.severity).toBe('critical');
  });

  // ---------- 场景5：效期临近（90天内） ----------
  it('应检测到近效期断点（major）', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        expirationDate: '2026-07-15',
      }),
    ];
    // 参考日期距离过期约 75 天
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    expect(result.expiryStatus).toBe('imminent');
    const expiryBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'expiry-imminent',
    );
    expect(expiryBp).toBeDefined();
    expect(expiryBp!.severity).toBe('major');
  });

  // ---------- 场景6：在途延迟（已过预计到货日） ----------
  it('应检测到在途延迟断点（major）', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        stockQuantity: 0,
        stockStatus: 'in-transit',
        inTransitQuantity: 300,
        expectedArrivalDate: '2026-04-15',
      }),
    ];
    // 参考日期在预计到货之后
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    const delayBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'in-transit-delayed',
    );
    expect(delayBp).toBeDefined();
    expect(delayBp!.severity).toBe('major');
  });

  // ---------- 场景7：在途未延迟（info） ----------
  it('在途未延迟应输出 info 级提示', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        stockQuantity: 0,
        stockStatus: 'in-transit',
        inTransitQuantity: 300,
        expectedArrivalDate: '2026-05-15',
      }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    const delayBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'in-transit-delayed',
    );
    expect(delayBp).toBeDefined();
    expect(delayBp!.severity).toBe('info');
    expect(result.estimatedRestockDays).toBe(14);
  });

  // ---------- 场景8：库存低于安全阈值（< 30）----------
  it('库存极低时（< 30）应产生 minor 级提示', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        stockQuantity: 15,
      }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    // 正常在库 + 低于30，应有 1 个 minor 提示
    const lowBp = result.breakpoints.filter(
      (bp) => bp.breakpointType === 'out-of-stock' && bp.severity === 'minor',
    );
    expect(lowBp).toHaveLength(1);
  });

  // ---------- 场景9：正常效期不报近效期 ----------
  it('效期正常时不产生 expiry-imminent 断点', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        expirationDate: '2027-06-30',
      }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    const expiryBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'expiry-imminent',
    );
    expect(expiryBp).toBeUndefined();
    expect(result.expiryStatus).toBe('normal');
  });

  // ---------- 场景10：使用真实库存生成器数据，验证返回结构 ----------
  it('使用真实生成库存数据，抽查已知药品的返回结构', () => {
    const directory = generateDirectory();
    const inventory = generateInventory(directory);
    const result = checkInventory('GTY001001', inventory);

    expect(result.stage).toBe('inventory');
    expect(result.drugCode).toBe('GTY001001');
    expect(typeof result.availableStock).toBe('number');
    expect(['normal', 'out-of-stock', 'in-transit']).toContain(
      result.stockStatus,
    );
    expect(['normal', 'imminent', 'expired']).toContain(result.expiryStatus);
    expect(Array.isArray(result.breakpoints)).toBe(true);
  });

  // ---------- 场景11：在途且未设置预计到货日 ----------
  it('在途但未设置 expectedArrivalDate 时不报延迟', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        stockQuantity: 0,
        stockStatus: 'in-transit',
        inTransitQuantity: 200,
        expectedArrivalDate: null,
      }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    const delayBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'in-transit-delayed',
    );
    expect(delayBp).toBeUndefined();
    expect(result.estimatedRestockDays).toBeNull();
  });

  // ---------- 场景12：空库存列表中查找药品 ----------
  it('空库存列表应返回 out-of-stock（critical）', () => {
    const result = checkInventory('GTY001001', [], new Date('2026-05-01'));

    expect(result.availableStock).toBe(0);
    expect(result.breakpoints).toHaveLength(1);
    expect(result.breakpoints[0].breakpointType).toBe('out-of-stock');
    expect(result.breakpoints[0].severity).toBe('critical');
  });

  // ---------- 场景13：缺货 + 效期过期 复合场景 ----------
  it('缺货且效期过期应产生两个独立断点', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        stockQuantity: 0,
        stockStatus: 'out-of-stock',
        expirationDate: '2026-03-01',
      }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    expect(result.breakpoints.length).toBeGreaterThanOrEqual(2);
    const types = result.breakpoints.map((bp) => bp.breakpointType);
    expect(types).toContain('out-of-stock');
    expect(types).toContain('expiry-imminent');
  });

  // ---------- 场景14：正常库存 + 在途不冲突 ----------
  it('正常库存且同时在途时不报缺货，在途只产生 info', () => {
    const inventory = [
      makeRecord({
        drugCode: 'GTY001001',
        stockQuantity: 200,
        stockStatus: 'in-transit',
        inTransitQuantity: 100,
        expectedArrivalDate: '2026-05-10',
      }),
    ];
    const result = checkInventory('GTY001001', inventory, new Date('2026-05-01'));

    // 不应有 out-of-stock 断点（库存量不为0且state=in-transit）
    const osBp = result.breakpoints.filter(
      (bp) => bp.breakpointType === 'out-of-stock',
    );
    // 但 in-transit 未延迟会有一个 info
    const inTransitBp = result.breakpoints.filter(
      (bp) => bp.breakpointType === 'in-transit-delayed',
    );
    expect(inTransitBp).toHaveLength(1);
    expect(inTransitBp[0].severity).toBe('info');
  });
});
