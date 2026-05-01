import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, existsSync, readFileSync, writeFileSync } from 'fs';
import { mkdir, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { HistoryManager, HistoryRecord, HistoryFilters } from '../src/data/history-manager.js';

function makeRecord(overrides?: Partial<HistoryRecord>): HistoryRecord {
  return {
    drugCode: 'GTY001001',
    drugName: '帕博利珠单抗',
    detectedAt: '2026-05-01T10:30:00.000Z',
    durationMs: 123,
    totalBreakpoints: 2,
    bySeverity: { critical: 1, major: 0, minor: 1, info: 0 },
    byDepartment: { 医保办: 1, 药剂科: 1 },
    scenario: 'mixed',
    hasCritical: true,
    ...overrides,
  };
}

describe('HistoryManager', () => {
  let tmpDir: string;
  let manager: HistoryManager;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'rx-trail-history-test-'));
    manager = new HistoryManager(tmpDir);
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  describe('constructor', () => {
    it('should store historyDir', () => {
      const m = new HistoryManager('/tmp/test');
      expect(m.historyDir).toBe('/tmp/test');
    });
  });

  describe('saveRecord / getDrugHistory', () => {
    it('should save and retrieve a record', async () => {
      const record = makeRecord();
      await manager.saveRecord(record);
      const records = await manager.getDrugHistory('GTY001001');
      expect(records).toHaveLength(1);
      expect(records[0].drugCode).toBe('GTY001001');
      expect(records[0].drugName).toBe('帕博利珠单抗');
      expect(records[0].totalBreakpoints).toBe(2);
    });

    it('should auto-create directory on save', async () => {
      const deepDir = join(tmpDir, 'sub', 'nested');
      const m = new HistoryManager(deepDir);
      const record = makeRecord();
      await m.saveRecord(record);
      expect(existsSync(deepDir)).toBe(true);
      const records = await m.getDrugHistory('GTY001001');
      expect(records).toHaveLength(1);
    });

    it('should append multiple records', async () => {
      const r1 = makeRecord({ detectedAt: '2026-05-01T10:00:00.000Z', totalBreakpoints: 1, bySeverity: { critical: 0, major: 1, minor: 0, info: 0 }, hasCritical: false });
      const r2 = makeRecord({ detectedAt: '2026-05-02T10:00:00.000Z', totalBreakpoints: 3, bySeverity: { critical: 2, major: 0, minor: 1, info: 0 }, hasCritical: true });
      await manager.saveRecord(r1);
      await manager.saveRecord(r2);
      const records = await manager.getDrugHistory('GTY001001');
      expect(records).toHaveLength(2);
      expect(records[0].detectedAt).toBe('2026-05-01T10:00:00.000Z');
      expect(records[1].detectedAt).toBe('2026-05-02T10:00:00.000Z');
    });

    it('should handle concurrent drug codes independently', async () => {
      const r1 = makeRecord({ drugCode: 'GTY001001' });
      const r2 = makeRecord({ drugCode: 'GTY002002', drugName: '阿替利珠单抗' });
      await manager.saveRecord(r1);
      await manager.saveRecord(r2);
      const records1 = await manager.getDrugHistory('GTY001001');
      const records2 = await manager.getDrugHistory('GTY002002');
      expect(records1).toHaveLength(1);
      expect(records2).toHaveLength(1);
      expect(records1[0].drugName).toBe('帕博利珠单抗');
      expect(records2[0].drugName).toBe('阿替利珠单抗');
    });

    it('should return empty array for non-existent drug code', async () => {
      const records = await manager.getDrugHistory('GTY999999');
      expect(records).toEqual([]);
    });
  });

  describe('JSONL format', () => {
    it('should store one JSON object per line', async () => {
      const r1 = makeRecord({ detectedAt: '2026-05-01T00:00:00.000Z' });
      const r2 = makeRecord({ detectedAt: '2026-05-02T00:00:00.000Z' });
      await manager.saveRecord(r1);
      await manager.saveRecord(r2);
      const content = readFileSync(join(tmpDir, 'history_GTY001001.jsonl'), 'utf-8');
      const lines = content.trim().split('\n');
      expect(lines).toHaveLength(2);
      const parsed1 = JSON.parse(lines[0]);
      const parsed2 = JSON.parse(lines[1]);
      expect(parsed1.detectedAt).toBe('2026-05-01T00:00:00.000Z');
      expect(parsed2.detectedAt).toBe('2026-05-02T00:00:00.000Z');
    });
  });

  describe('queryHistory', () => {
    beforeEach(async () => {
      const records: HistoryRecord[] = [
        makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-04-01T00:00:00.000Z', totalBreakpoints: 0, bySeverity: { critical: 0, major: 0, minor: 0, info: 0 }, hasCritical: false }),
        makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-04-15T00:00:00.000Z', totalBreakpoints: 1, bySeverity: { critical: 0, major: 1, minor: 0, info: 0 }, hasCritical: false }),
        makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-05-01T00:00:00.000Z', totalBreakpoints: 2, bySeverity: { critical: 1, major: 0, minor: 1, info: 0 }, hasCritical: true }),
        makeRecord({ drugCode: 'GTY002002', detectedAt: '2026-05-01T00:00:00.000Z', totalBreakpoints: 3, bySeverity: { critical: 0, major: 2, minor: 1, info: 0 }, hasCritical: false }),
      ];
      for (const r of records) {
        await manager.saveRecord(r);
      }
    });

    it('should return all records for a drug code', async () => {
      const result = await manager.queryHistory({ drugCode: 'GTY001001' });
      expect(result.records).toHaveLength(3);
      expect(result.total).toBe(3);
    });

    it('should return records sorted by date descending', async () => {
      const result = await manager.queryHistory({ drugCode: 'GTY001001' });
      expect(result.records[0].detectedAt).toBe('2026-05-01T00:00:00.000Z');
      expect(result.records[1].detectedAt).toBe('2026-04-15T00:00:00.000Z');
      expect(result.records[2].detectedAt).toBe('2026-04-01T00:00:00.000Z');
    });

    it('should filter by startDate', async () => {
      const result = await manager.queryHistory({ drugCode: 'GTY001001', startDate: '2026-04-15' });
      expect(result.records).toHaveLength(2);
      expect(result.records[0].detectedAt).toBe('2026-05-01T00:00:00.000Z');
      expect(result.records[1].detectedAt).toBe('2026-04-15T00:00:00.000Z');
    });

    it('should filter by endDate', async () => {
      const result = await manager.queryHistory({ drugCode: 'GTY001001', endDate: '2026-04-15' });
      expect(result.records).toHaveLength(2);
    });

    it('should filter by date range', async () => {
      const result = await manager.queryHistory({ drugCode: 'GTY001001', startDate: '2026-04-02', endDate: '2026-04-30' });
      expect(result.records).toHaveLength(1);
      expect(result.records[0].detectedAt).toBe('2026-04-15T00:00:00.000Z');
    });

    it('should filter by severity', async () => {
      const result = await manager.queryHistory({ severity: 'critical' });
      expect(result.records).toHaveLength(1);
      expect(result.records[0].drugCode).toBe('GTY001001');
    });

    it('should filter by severity without drugCode', async () => {
      const result = await manager.queryHistory({ severity: 'major' });
      expect(result.records).toHaveLength(2); // GTY001001 4/15 + GTY002002 5/1
    });

    it('should respect limit parameter', async () => {
      const result = await manager.queryHistory({ drugCode: 'GTY001001', limit: 2 });
      expect(result.records).toHaveLength(2);
      expect(result.total).toBe(3);
      expect(result.filtered).toBe(2);
    });

    it('should default limit to 50', async () => {
      const result = await manager.queryHistory({ drugCode: 'GTY001001' });
      expect(result.records).toHaveLength(3); // all 3 fit in 50 limit
    });

    it('should query all drugs when no drugCode specified', async () => {
      const result = await manager.queryHistory();
      expect(result.total).toBe(4); // all 4 records across 2 drugs
    });
  });

  describe('listDrugCodes', () => {
    it('should list all drug codes with history', async () => {
      await manager.saveRecord(makeRecord({ drugCode: 'GTY001001' }));
      await manager.saveRecord(makeRecord({ drugCode: 'GTY002002' }));
      const codes = await manager.listDrugCodes();
      expect(codes).toEqual(['GTY001001', 'GTY002002']);
    });

    it('should return empty array when no history exists', async () => {
      const codes = await manager.listDrugCodes();
      expect(codes).toEqual([]);
    });

    it('should return empty array when directory does not exist', async () => {
      const m = new HistoryManager(join(tmpDir, 'nonexistent'));
      const codes = await m.listDrugCodes();
      expect(codes).toEqual([]);
    });
  });

  describe('countHistory', () => {
    it('should return count of records for a drug', async () => {
      await manager.saveRecord(makeRecord({ detectedAt: '2026-05-01T00:00:00.000Z' }));
      await manager.saveRecord(makeRecord({ detectedAt: '2026-05-02T00:00:00.000Z' }));
      const count = await manager.countHistory('GTY001001');
      expect(count).toBe(2);
    });

    it('should return 0 for non-existent drug', async () => {
      const count = await manager.countHistory('GTY999999');
      expect(count).toBe(0);
    });
  });

  describe('summarize', () => {
    it('should return summary of all history', async () => {
      await manager.saveRecord(makeRecord({ drugCode: 'GTY001001' }));
      await manager.saveRecord(makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-05-02T00:00:00.000Z' }));
      await manager.saveRecord(makeRecord({ drugCode: 'GTY002002' }));
      const summary = await manager.summarize();
      expect(summary.totalDrugs).toBe(2);
      expect(summary.totalRecords).toBe(3);
      expect(summary.drugCodes).toContain('GTY001001');
      expect(summary.drugCodes).toContain('GTY002002');
    });

    it('should handle empty history', async () => {
      const summary = await manager.summarize();
      expect(summary.totalDrugs).toBe(0);
      expect(summary.totalRecords).toBe(0);
      expect(summary.drugCodes).toEqual([]);
    });
  });

  describe('deleteDrugHistory', () => {
    it('should delete all records for a drug code', async () => {
      await manager.saveRecord(makeRecord());
      const deleted = await manager.deleteDrugHistory('GTY001001');
      expect(deleted).toBe(1);
      const records = await manager.getDrugHistory('GTY001001');
      expect(records).toEqual([]);
    });

    it('should return 0 for non-existent drug', async () => {
      const deleted = await manager.deleteDrugHistory('GTY999999');
      expect(deleted).toBe(0);
    });
  });

  describe('archiveBefore', () => {
    beforeEach(async () => {
      const records: HistoryRecord[] = [
        makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-04-01T00:00:00.000Z' }),
        makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-05-01T00:00:00.000Z' }),
        makeRecord({ drugCode: 'GTY002002', detectedAt: '2026-03-15T00:00:00.000Z' }),
        makeRecord({ drugCode: 'GTY002002', detectedAt: '2026-05-15T00:00:00.000Z' }),
      ];
      for (const r of records) {
        await manager.saveRecord(r);
      }
    });

    it('should archive records before given date', async () => {
      const removed = await manager.archiveBefore('2026-05-01');
      expect(removed).toBe(2); // 4/1 GTY001001 + 3/15 GTY002002
      const r1 = await manager.getDrugHistory('GTY001001');
      expect(r1).toHaveLength(1);
      expect(r1[0].detectedAt).toBe('2026-05-01T00:00:00.000Z');
    });

    it('should return 0 when no records before date', async () => {
      const removed = await manager.archiveBefore('2026-01-01');
      expect(removed).toBe(0);
    });

    it('should delete file when all records archived', async () => {
      await manager.archiveBefore('2026-06-01');
      const codes = await manager.listDrugCodes();
      expect(codes).toEqual([]);
    });
  });

  describe('stageStatus field', () => {
    it('should persist stageStatus when provided', async () => {
      const record = makeRecord({
        stageStatus: { '目录状态': 'pass', '库存状态': 'fail', '处方状态': 'pass', '发药闭环': 'warn' },
      });
      await manager.saveRecord(record);
      const records = await manager.getDrugHistory('GTY001001');
      expect(records[0].stageStatus).toEqual({
        '目录状态': 'pass',
        '库存状态': 'fail',
        '处方状态': 'pass',
        '发药闭环': 'warn',
      });
    });

    it('should handle undefined stageStatus', async () => {
      const record = makeRecord();
      delete (record as any).stageStatus;
      await manager.saveRecord(record);
      const records = await manager.getDrugHistory('GTY001001');
      expect(records[0].stageStatus).toBeUndefined();
    });
  });

  describe('HistoryFilters', () => {
    it('should combine drugCode with severity filter', async () => {
      await manager.saveRecord(makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-05-01T00:00:00.000Z', bySeverity: { critical: 0, major: 1, minor: 0, info: 0 }, hasCritical: false }));
      await manager.saveRecord(makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-05-02T00:00:00.000Z', bySeverity: { critical: 1, major: 0, minor: 0, info: 0 }, hasCritical: true }));
      await manager.saveRecord(makeRecord({ drugCode: 'GTY001001', detectedAt: '2026-05-03T00:00:00.000Z', bySeverity: { critical: 0, major: 0, minor: 0, info: 0 }, hasCritical: false }));
      const result = await manager.queryHistory({ drugCode: 'GTY001001', severity: 'critical' });
      expect(result.records).toHaveLength(1);
      expect(result.records[0].detectedAt).toBe('2026-05-02T00:00:00.000Z');
    });

    it('should combine date range with severity filter', async () => {
      await manager.saveRecord(makeRecord({ drugCode: 'GTY003003', detectedAt: '2026-04-01T00:00:00.000Z', bySeverity: { critical: 1, major: 0, minor: 0, info: 0 }, hasCritical: true }));
      await manager.saveRecord(makeRecord({ drugCode: 'GTY003003', detectedAt: '2026-05-01T00:00:00.000Z', bySeverity: { critical: 0, major: 0, minor: 0, info: 0 }, hasCritical: false }));
      await manager.saveRecord(makeRecord({ drugCode: 'GTY003003', detectedAt: '2026-06-01T00:00:00.000Z', bySeverity: { critical: 1, major: 0, minor: 0, info: 0 }, hasCritical: true }));
      const result = await manager.queryHistory({ drugCode: 'GTY003003', startDate: '2026-05-01', endDate: '2026-05-31', severity: 'critical' });
      expect(result.records).toHaveLength(0); // May 1 has no critical, June 1 out of range
    });
  });
});
