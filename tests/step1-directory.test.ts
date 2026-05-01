import { describe, it, expect } from 'vitest';
import { checkDirectory } from '../src/engine/step1-directory.js';
import { generateDirectory } from '../src/data/directory-generator.js';
import { DrugEntry } from '../src/types/index.js';

/**
 * 辅助函数：构建单条目录条目的简便方法
 */
function makeEntry(overrides: Partial<DrugEntry>): DrugEntry {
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

describe('checkDirectory - 目录状态检测', () => {
  // ---------- 场景1：正常在录 ----------
  it('应返回正常结果：药品在目录中、双通道、有效期正常', () => {
    const directory = [makeEntry({ drugCode: 'GTY001001' })];
    const result = checkDirectory('GTY001001', directory, new Date('2025-06-01'));

    expect(result.inDirectory).toBe(true);
    expect(result.dualChannel).toBe(true);
    expect(result.validCatalog).toBe(true);
    expect(result.breakpoints).toHaveLength(0);
  });

  // ---------- 场景2：目录缺失 ----------
  it('应检测到目录缺失断点（critical）', () => {
    const directory = [makeEntry({ drugCode: 'GTY001001' })];
    const result = checkDirectory('GTY999888', directory, new Date('2025-06-01'));

    expect(result.inDirectory).toBe(false);
    expect(result.breakpoints).toHaveLength(1);
    expect(result.breakpoints[0].breakpointType).toBe('directory-missing');
    expect(result.breakpoints[0].severity).toBe('critical');
  });

  // ---------- 场景3：目录已过期 ----------
  it('应检测到目录过期断点（critical）', () => {
    const directory = [
      makeEntry({
        drugCode: 'GTY001001',
        expiryDate: '2025-06-30',
      }),
    ];
    // 参考日期在过期之后
    const result = checkDirectory('GTY001001', directory, new Date('2025-12-01'));

    expect(result.inDirectory).toBe(true);
    expect(result.validCatalog).toBe(false);
    const expiredBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'directory-expired',
    );
    expect(expiredBp).toBeDefined();
    expect(expiredBp!.severity).toBe('critical');
  });

  // ---------- 场景4：未标注双通道 ----------
  it('应检测到未标注双通道断点（major）', () => {
    const directory = [
      makeEntry({
        drugCode: 'GTY001001',
        dualChannel: false,
      }),
    ];
    const result = checkDirectory('GTY001001', directory, new Date('2025-06-01'));

    expect(result.inDirectory).toBe(true);
    expect(result.dualChannel).toBe(false);
    const dualBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'not-dual-channel',
    );
    expect(dualBp).toBeDefined();
    expect(dualBp!.severity).toBe('major');
  });

  // ---------- 场景5：目录版本不匹配 ----------
  it('应检测到目录版本不匹配断点（major）', () => {
    const directory = [
      makeEntry({ drugCode: 'GTY001001', catalogVersion: '2024-01' }),
      makeEntry({ drugCode: 'GTY001002', catalogVersion: '2025-01' }),
    ];
    const result = checkDirectory('GTY001001', directory, new Date('2025-06-01'));

    expect(result.inDirectory).toBe(true);
    const versionBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'catalog-version-mismatch',
    );
    expect(versionBp).toBeDefined();
    expect(versionBp!.severity).toBe('major');
  });

  // ---------- 场景6：目录最新版本不报错 ----------
  it('目录版本为最新时不产生版本不匹配断点', () => {
    const directory = [
      makeEntry({ drugCode: 'GTY001001', catalogVersion: '2025-01' }),
      makeEntry({ drugCode: 'GTY001002', catalogVersion: '2025-01' }),
    ];
    const result = checkDirectory('GTY001001', directory, new Date('2025-06-01'));

    const versionBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'catalog-version-mismatch',
    );
    expect(versionBp).toBeUndefined();
  });

  // ---------- 场景7：过期药品不额外报双通道/版本问题 ----------
  it('目录已过期时不重复报双通道/版本问题', () => {
    const directory = [
      makeEntry({
        drugCode: 'GTY001001',
        dualChannel: false,
        expiryDate: '2025-06-30',
      }),
    ];
    const result = checkDirectory('GTY001001', directory, new Date('2025-12-01'));

    const expiredBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'directory-expired',
    );
    expect(expiredBp).toBeDefined();
    // expired 时不额外报 dual-channel 和 version 问题
    const dualBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'not-dual-channel',
    );
    expect(dualBp).toBeUndefined();
  });

  // ---------- 场景8：有效期为 null（长期有效）不报过期 ----------
  it('expiryDate 为 null 视为长期有效，不报过期', () => {
    const directory = [
      makeEntry({
        drugCode: 'GTY001001',
        expiryDate: null,
      }),
    ];
    const result = checkDirectory('GTY001001', directory, new Date('2030-01-01'));

    const expiredBp = result.breakpoints.find(
      (bp) => bp.breakpointType === 'directory-expired',
    );
    expect(expiredBp).toBeUndefined();
  });

  // ---------- 场景9：使用真实目录生成器数据，随机抽查 ----------
  it('使用真实生成目录数据，抽查已知药品的返回结构', () => {
    const directory = generateDirectory();
    const result = checkDirectory('GTY001001', directory);

    expect(result.stage).toBe('directory');
    expect(result.drugCode).toBe('GTY001001');
    expect(result.drugName).toBe('帕博利珠单抗注射液');
    expect(result.inDirectory).toBe(true);
    // 返回结构中应有 breakpoints 数组
    expect(Array.isArray(result.breakpoints)).toBe(true);
  });

  // ---------- 场景10：空目录中查找药品 ----------
  it('空目录中查找应返回 directory-missing', () => {
    const result = checkDirectory('GTY001001', [], new Date('2025-06-01'));

    expect(result.inDirectory).toBe(false);
    expect(result.breakpoints).toHaveLength(1);
    expect(result.breakpoints[0].breakpointType).toBe('directory-missing');
  });
});
