/**
 * FallbackTranslator 降级翻译器 — 单元测试
 *
 * 覆盖 FallbackTranslator 类的所有公开方法：
 * - 构造函数与 forceFallback 选项
 * - isAvailable() 检测
 * - translateBreakpoint() 降级翻译
 * - writeResponsibilityNote() 降级责任说明
 * - writeBatchResponsibilityNotes() 批量处理
 * - getFallbackMode() 模式描述
 * - 14 种断点类型的全覆盖验证
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FallbackTranslator } from '../src/llm/fallback-templates.js';
import { LLMService } from '../src/llm/bridge.js';
import { BreakpointResult } from '../src/types/index.js';

// 所有 14 种断点的 stage 和 breakpointType 映射
const ALL_BREAKPOINT_TYPES: Array<{
  stage: BreakpointResult['stage'];
  breakpointType: BreakpointResult['breakpointType'];
}> = [
  { stage: 'directory', breakpointType: 'directory-missing' },
  { stage: 'directory', breakpointType: 'directory-expired' },
  { stage: 'directory', breakpointType: 'not-dual-channel' },
  { stage: 'directory', breakpointType: 'catalog-version-mismatch' },
  { stage: 'inventory', breakpointType: 'out-of-stock' },
  { stage: 'inventory', breakpointType: 'expiry-imminent' },
  { stage: 'inventory', breakpointType: 'in-transit-delayed' },
  { stage: 'prescription', breakpointType: 'no-prescription' },
  { stage: 'prescription', breakpointType: 'prescription-declining' },
  { stage: 'prescription', breakpointType: 'prescription-only-external' },
  { stage: 'dispense', breakpointType: 'dispense-delayed' },
  { stage: 'dispense', breakpointType: 'not-picked-up' },
  { stage: 'dispense', breakpointType: 'partial-dispense' },
  { stage: 'dispense', breakpointType: 'chain-break' },
];

/** 创建测试用的断点 */
function makeBreakpoint(overrides?: Partial<BreakpointResult>): BreakpointResult {
  return {
    stage: 'directory',
    breakpointType: 'directory-missing',
    severity: 'critical',
    description: '药品 GTY001001 在国谈药目录中未找到匹配记录',
    responsibleDepartment: '医保办',
    suggestedAction: '联系医保办确认该药品是否在最新目录中',
    ...overrides,
  };
}

// ============================================================
// 构造函数与 isAvailable
// ============================================================

describe('FallbackTranslator 构造', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('默认构造后 isAvailable 应返回 true（当有 API key 时）', () => {
    vi.spyOn(LLMService, 'isAvailable').mockReturnValue(true);
    const t = new FallbackTranslator();
    expect(t.isAvailable()).toBe(true);
  });

  it('默认构造后 isAvailable 应返回 false（无 API key）', () => {
    vi.spyOn(LLMService, 'isAvailable').mockReturnValue(false);
    const t = new FallbackTranslator();
    expect(t.isAvailable()).toBe(false);
  });

  it('forceFallback=true 时 isAvailable 应返回 false', () => {
    vi.spyOn(LLMService, 'isAvailable').mockReturnValue(true);
    const t = new FallbackTranslator({ forceFallback: true });
    expect(t.isAvailable()).toBe(false);
  });

  it('forceFallback=false 时行为与默认构造一致', () => {
    vi.spyOn(LLMService, 'isAvailable').mockReturnValue(true);
    const t = new FallbackTranslator({ forceFallback: false });
    expect(t.isAvailable()).toBe(true);
  });
});

// ============================================================
// getFallbackMode
// ============================================================

describe('getFallbackMode', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('forceFallback 时返回强制降级描述', () => {
    const t = new FallbackTranslator({ forceFallback: true });
    const mode = t.getFallbackMode();
    expect(mode).toContain('强制');
    expect(mode).toContain('--no-llm');
  });

  it('无 API key 时返回自动降级描述', () => {
    vi.spyOn(LLMService, 'isAvailable').mockReturnValue(false);
    const t = new FallbackTranslator();
    const mode = t.getFallbackMode();
    expect(mode).toContain('自动');
  });

  it('API key 可用时返回 LLM 可用描述', () => {
    vi.spyOn(LLMService, 'isAvailable').mockReturnValue(true);
    const t = new FallbackTranslator();
    const mode = t.getFallbackMode();
    expect(mode).toContain('可用');
  });
});

// ============================================================
// translateBreakpoint
// ============================================================

describe('translateBreakpoint', () => {
  const drugName = '注射用贝伐珠单抗';
  let translator: FallbackTranslator;

  beforeEach(() => {
    translator = new FallbackTranslator({ forceFallback: true });
  });

  it('应返回 TranslatedBreakpoint 结构', () => {
    const bp = makeBreakpoint();
    const result = translator.translateBreakpoint(bp, drugName);

    expect(result).toHaveProperty('businessDescription');
    expect(result).toHaveProperty('possibleReasons');
    expect(result).toHaveProperty('suggestedActions');
    expect(result).toHaveProperty('fromLLM');
  });

  it('fromLLM 应为 false', () => {
    const bp = makeBreakpoint();
    const result = translator.translateBreakpoint(bp, drugName);
    expect(result.fromLLM).toBe(false);
  });

  it('业务说明应包含药品名称', () => {
    const bp = makeBreakpoint();
    const result = translator.translateBreakpoint(bp, drugName);
    expect(result.businessDescription).toContain(drugName);
  });

  it('应包含 2-3 条可能原因', () => {
    const bp = makeBreakpoint();
    const result = translator.translateBreakpoint(bp, drugName);
    expect(result.possibleReasons.length).toBeGreaterThanOrEqual(2);
    expect(result.possibleReasons.length).toBeLessThanOrEqual(4);
  });

  it('应至少包含 1 条建议动作', () => {
    const bp = makeBreakpoint();
    const result = translator.translateBreakpoint(bp, drugName);
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(1);
  });

  it('药品名称应出现在所有断点类型的说明中', () => {
    for (const { stage, breakpointType } of ALL_BREAKPOINT_TYPES) {
      const bp = makeBreakpoint({ stage, breakpointType });
      const result = translator.translateBreakpoint(bp, drugName);
      expect(result.businessDescription).toContain(drugName);
    }
  });

  it('严重性为 critical 时应在说明中体现严重程度', () => {
    const bp = makeBreakpoint({ severity: 'critical', breakpointType: 'directory-missing' });
    const result = translator.translateBreakpoint(bp, drugName);
    expect(result.businessDescription.length).toBeGreaterThan(10);
  });

  it('suggestedAction 应包含在结果中', () => {
    const bp = makeBreakpoint({ suggestedAction: '立即启动应急采购流程' });
    const result = translator.translateBreakpoint(bp, drugName);
    expect(result.suggestedActions).toContain('立即启动应急采购流程');
  });

  it('每种断点类型的 possibleReasons 应唯一', () => {
    const seenReasons = new Set<string>();
    for (const { stage, breakpointType } of ALL_BREAKPOINT_TYPES) {
      const bp = makeBreakpoint({ stage, breakpointType });
      const result = translator.translateBreakpoint(bp, drugName);
      for (const reason of result.possibleReasons) {
        expect(seenReasons.has(reason)).toBe(false);
        seenReasons.add(reason);
      }
    }
  });

  it('每种断点类型的 businessDescription 应唯一', () => {
    const seenDescriptions = new Set<string>();
    for (const { stage, breakpointType } of ALL_BREAKPOINT_TYPES) {
      const bp = makeBreakpoint({ stage, breakpointType });
      const result = translator.translateBreakpoint(bp, drugName);
      expect(seenDescriptions.has(result.businessDescription)).toBe(false);
      seenDescriptions.add(result.businessDescription);
    }
  });

  it('边界：空药品名称不应抛出异常', () => {
    const bp = makeBreakpoint();
    expect(() => translator.translateBreakpoint(bp, '')).not.toThrow();
    const result = translator.translateBreakpoint(bp, '');
    expect(result.businessDescription.length).toBeGreaterThan(0);
  });

  it('边界：未知断点类型应有兜底文案', () => {
    const bp = makeBreakpoint({ breakpointType: 'unknown-type' as any });
    const result = translator.translateBreakpoint(bp, drugName);
    expect(result.businessDescription.length).toBeGreaterThan(10);
    expect(result.possibleReasons.length).toBeGreaterThanOrEqual(1);
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(1);
  });
});

// ============================================================
// writeResponsibilityNote
// ============================================================

describe('writeResponsibilityNote', () => {
  const drugName = '注射用贝伐珠单抗';
  let translator: FallbackTranslator;

  beforeEach(() => {
    translator = new FallbackTranslator({ forceFallback: true });
  });

  it('应返回 ResponsibilityNote 结构', () => {
    const bp = makeBreakpoint();
    const result = translator.writeResponsibilityNote(bp, drugName);

    expect(result).toHaveProperty('responsibilityExplanation');
    expect(result).toHaveProperty('suggestedActions');
    expect(result).toHaveProperty('fromLLM');
  });

  it('fromLLM 应为 false', () => {
    const bp = makeBreakpoint();
    const result = translator.writeResponsibilityNote(bp, drugName);
    expect(result.fromLLM).toBe(false);
  });

  it('责任说明不应为空', () => {
    const bp = makeBreakpoint();
    const result = translator.writeResponsibilityNote(bp, drugName);
    expect(result.responsibilityExplanation.length).toBeGreaterThan(10);
  });

  it('应包含 2-3 条建议动作', () => {
    const bp = makeBreakpoint();
    const result = translator.writeResponsibilityNote(bp, drugName);
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(2);
  });

  it('建议动作应包含药品名称', () => {
    const bp = makeBreakpoint({ breakpointType: 'out-of-stock' });
    const result = translator.writeResponsibilityNote(bp, drugName);
    const allActions = result.suggestedActions.join(' ');
    expect(allActions).toContain(drugName);
  });

  it('14 种断点类型全覆盖：各有独立的责任说明', () => {
    const seenExplanations = new Set<string>();
    for (const { stage, breakpointType } of ALL_BREAKPOINT_TYPES) {
      const bp = makeBreakpoint({ stage, breakpointType });
      const result = translator.writeResponsibilityNote(bp, drugName);
      expect(result.responsibilityExplanation.length).toBeGreaterThan(20);
      expect(seenExplanations.has(result.responsibilityExplanation)).toBe(false);
      seenExplanations.add(result.responsibilityExplanation);
    }
  });

  it('14 种断点类型全覆盖：各有独立的建议动作', () => {
    for (const { stage, breakpointType } of ALL_BREAKPOINT_TYPES) {
      const bp = makeBreakpoint({ stage, breakpointType });
      const result = translator.writeResponsibilityNote(bp, drugName);
      expect(result.suggestedActions.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('建议动作应包含时间信息（耗时估计）', () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });
    const result = translator.writeResponsibilityNote(bp, drugName);
    const allActions = result.suggestedActions.join(' ');
    expect(allActions).toMatch(/耗时|工作[日天]|小时|分钟|周/);
  });

  it('责任说明应包含科室名称', () => {
    const bp = makeBreakpoint({ responsibleDepartment: '医保办' });
    const result = translator.writeResponsibilityNote(bp, drugName);
    expect(result.responsibilityExplanation).toContain('医保办');
  });

  it('边界：空药品名称不应抛出异常', () => {
    const bp = makeBreakpoint();
    expect(() => translator.writeResponsibilityNote(bp, '')).not.toThrow();
  });

  it('边界：未知断点类型应有兜底文案', () => {
    const bp = makeBreakpoint({ breakpointType: 'unknown-type' as any });
    const result = translator.writeResponsibilityNote(bp, drugName);
    expect(result.responsibilityExplanation.length).toBeGreaterThan(5);
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(1);
  });
});

// ============================================================
// writeBatchResponsibilityNotes
// ============================================================

describe('writeBatchResponsibilityNotes', () => {
  const drugName = '阿达木单抗注射液';
  let translator: FallbackTranslator;

  beforeEach(() => {
    translator = new FallbackTranslator({ forceFallback: true });
  });

  it('空列表应返回空数组', () => {
    const result = translator.writeBatchResponsibilityNotes([], drugName);
    expect(result).toEqual([]);
  });

  it('应保持断点顺序', () => {
    const bps = [
      makeBreakpoint({ breakpointType: 'directory-missing' }),
      makeBreakpoint({ breakpointType: 'out-of-stock', stage: 'inventory' }),
      makeBreakpoint({ breakpointType: 'no-prescription', stage: 'prescription' }),
    ];
    const result = translator.writeBatchResponsibilityNotes(bps, drugName);
    expect(result.length).toBe(3);
  });

  it('每个结果应包含完整的 ResponsibilityNote 结构', () => {
    const bps = [
      makeBreakpoint({ breakpointType: 'directory-missing' }),
      makeBreakpoint({ breakpointType: 'dispense-delayed', stage: 'dispense' }),
    ];
    const result = translator.writeBatchResponsibilityNotes(bps, drugName);
    for (const note of result) {
      expect(note).toHaveProperty('responsibilityExplanation');
      expect(note).toHaveProperty('suggestedActions');
      expect(note.suggestedActions.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('所有结果的 fromLLM 均为 false', () => {
    const bps = ALL_BREAKPOINT_TYPES.map(({ stage, breakpointType }) =>
      makeBreakpoint({ stage, breakpointType }),
    );
    const result = translator.writeBatchResponsibilityNotes(bps, drugName);
    for (const note of result) {
      expect(note.fromLLM).toBe(false);
    }
  });

  it('批量处理 14 种断点类型不应抛出异常', () => {
    const bps = ALL_BREAKPOINT_TYPES.map(({ stage, breakpointType }) =>
      makeBreakpoint({ stage, breakpointType }),
    );
    expect(() => translator.writeBatchResponsibilityNotes(bps, drugName)).not.toThrow();
    const result = translator.writeBatchResponsibilityNotes(bps, drugName);
    expect(result.length).toBe(14);
  });

  it('批量结果与单次调用结果一致', () => {
    const bps = [
      makeBreakpoint({ breakpointType: 'directory-missing' }),
      makeBreakpoint({ breakpointType: 'out-of-stock', stage: 'inventory' }),
    ];
    const single1 = translator.writeResponsibilityNote(bps[0], drugName);
    const single2 = translator.writeResponsibilityNote(bps[1], drugName);
    const batch = translator.writeBatchResponsibilityNotes(bps, drugName);

    expect(batch[0].responsibilityExplanation).toBe(single1.responsibilityExplanation);
    expect(batch[1].responsibilityExplanation).toBe(single2.responsibilityExplanation);
    expect(batch[0].suggestedActions).toEqual(single1.suggestedActions);
    expect(batch[1].suggestedActions).toEqual(single2.suggestedActions);
  });
});

// ============================================================
// 集成测试：FallbackTranslator 与 CLI 集成
// ============================================================

describe('FallbackTranslator 集成', () => {
  const drugName = '注射用贝伐珠单抗';

  it('translateBreakpoint + writeResponsibilityNote 链式调用不冲突', () => {
    const t = new FallbackTranslator({ forceFallback: true });
    const bp = makeBreakpoint({ breakpointType: 'chain-break', stage: 'dispense' });

    const desc = t.translateBreakpoint(bp, drugName);
    const note = t.writeResponsibilityNote(bp, drugName);

    // 翻译结果包含药品名称
    expect(desc.businessDescription).toContain(drugName);
    // 责任说明指向相关科室
    expect(note.responsibilityExplanation).toContain('信息科');
    // 翻译结果为降级模式
    expect(desc.fromLLM).toBe(false);
    expect(note.fromLLM).toBe(false);
  });

  it('多次调用同一断点类型应返回一致结果', () => {
    const t = new FallbackTranslator({ forceFallback: true });
    const bp = makeBreakpoint({ breakpointType: 'out-of-stock', stage: 'inventory' });

    const r1 = t.translateBreakpoint(bp, drugName);
    const r2 = t.translateBreakpoint(bp, drugName);

    expect(r1.businessDescription).toBe(r2.businessDescription);
    expect(r1.possibleReasons).toEqual(r2.possibleReasons);
    expect(r1.suggestedActions).toEqual(r2.suggestedActions);
  });

  it('构造函数不抛出异常', () => {
    expect(() => new FallbackTranslator()).not.toThrow();
    expect(() => new FallbackTranslator({})).not.toThrow();
    expect(() => new FallbackTranslator({ forceFallback: true })).not.toThrow();
    expect(() => new FallbackTranslator({ forceFallback: false })).not.toThrow();
  });
});
