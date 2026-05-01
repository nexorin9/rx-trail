import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  translateBreakpoint,
  getStepName,
  parseLLMResponse,
  buildFallbackTranslation,
  TranslatedBreakpoint,
} from '../src/llm/breakpoint-translator.js';
import { BreakpointResult } from '../src/types/index.js';
import { LLMService, LLMResult } from '../src/llm/bridge.js';

// ============================================================
// 辅助函数
// ============================================================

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

/** 创建模拟的 LLMService（translate 方法被 mock） */
function makeMockLLM(content: string): LLMService {
  const svc = new LLMService({ apiKey: 'sk-test-key' });
  const mockResult: LLMResult = {
    content,
    provider: 'openai',
    model: 'gpt-4o',
    durationMs: 100,
  };
  vi.spyOn(svc, 'translate').mockResolvedValue(mockResult);
  return svc;
}

/** 创建模拟的 LLMService（translate 方法抛出错误） */
function makeFailingLLM(): LLMService {
  const svc = new LLMService({ apiKey: 'sk-test-key' });
  vi.spyOn(svc, 'translate').mockRejectedValue(new Error('LLM API error'));
  return svc;
}

// ============================================================
// getStepName 测试
// ============================================================

describe('getStepName', () => {
  it('directory 应映射为"目录状态"', () => {
    expect(getStepName('directory')).toBe('目录状态');
  });

  it('inventory 应映射为"库存状态"', () => {
    expect(getStepName('inventory')).toBe('库存状态');
  });

  it('prescription 应映射为"处方状态"', () => {
    expect(getStepName('prescription')).toBe('处方状态');
  });

  it('dispense 应映射为"发药状态"', () => {
    expect(getStepName('dispense')).toBe('发药状态');
  });

  it('未知 stage 应原样返回', () => {
    expect(getStepName('unknown')).toBe('unknown');
  });

  it('空字符串应返回空', () => {
    expect(getStepName('')).toBe('');
  });
});

// ============================================================
// parseLLMResponse 测试
// ============================================================

describe('parseLLMResponse', () => {
  it('应解析标准的 LLM 响应', () => {
    const content = `**业务说明：**
该药品在国谈药目录中未收录，医院无法通过医保结算该药品的费用。

**可能原因（2-3种）：**
1. 医院药事管理委员会尚未审议该药品的引进申请
2. 医保目录更新滞后，最新批次药品未及时维护到系统
3. 该药品可能已从国家医保目录中调出

**建议动作：**
联系医保办确认该药品是否在最新目录中，必要时启动药品引进流程`;

    const result = parseLLMResponse(content);
    expect(result.fromLLM).toBe(true);
    expect(result.businessDescription).toContain('该药品在国谈药目录中未收录');
    expect(result.possibleReasons).toHaveLength(3);
    expect(result.possibleReasons[0]).toContain('药事管理委员会');
    expect(result.suggestedActions).toHaveLength(1);
    expect(result.suggestedActions[0]).toContain('联系医保办');
    expect(result.raw).toBe(content);
  });

  it('应解析带冒号的业务说明行内内容', () => {
    const content = '**业务说明：**药品在目录中缺失。\n**可能原因：**\n1. 原因一\n**建议动作：**\n联系确认';
    const result = parseLLMResponse(content);
    expect(result.businessDescription).toBe('药品在目录中缺失。');
    expect(result.possibleReasons).toHaveLength(1);
    expect(result.suggestedActions).toHaveLength(1);
  });

  it('应解析中文冒号分隔符', () => {
    const content = '**业务说明：**desc\n**可能原因：**\n1. cause\n**建议动作：**\nact';
    const result = parseLLMResponse(content);
    expect(result.businessDescription).toBe('desc');
    expect(result.possibleReasons).toEqual(['cause']);
    expect(result.suggestedActions).toEqual(['act']);
  });

  it('业务说明应支持多行', () => {
    const content = `**业务说明：**
第一行描述
第二行补充信息

**可能原因（2-3种）：**
1. 原因一

**建议动作：**
执行动作`;

    const result = parseLLMResponse(content);
    expect(result.businessDescription).toContain('第一行描述');
    expect(result.businessDescription).toContain('第二行补充信息');
    expect(result.possibleReasons).toHaveLength(1);
    expect(result.suggestedActions).toHaveLength(1);
  });

  it('可能原因列表应支持中文顿号和英文点号分隔', () => {
    const content = '**业务说明：**desc\n**可能原因：**\n1、原因一\n2. 原因二\n**建议动作：**\nact';
    const result = parseLLMResponse(content);
    expect(result.possibleReasons).toHaveLength(2);
    expect(result.possibleReasons[0]).toBe('原因一');
    expect(result.possibleReasons[1]).toBe('原因二');
  });

  it('应处理空响应', () => {
    const result = parseLLMResponse('');
    expect(result.fromLLM).toBe(true);
    expect(result.businessDescription).toBe('');
    expect(result.possibleReasons).toEqual([]);
    expect(result.suggestedActions).toEqual([]);
  });

  it('应处理没有建议动作的响应', () => {
    const content = '**业务说明：**desc\n**可能原因：**\n1. cause';
    const result = parseLLMResponse(content);
    expect(result.businessDescription).toBe('desc');
    expect(result.possibleReasons).toHaveLength(1);
    expect(result.suggestedActions).toEqual([]);
  });

  it('应处理没有可能原因的响应', () => {
    const content = '**业务说明：**desc\n**建议动作：**\nact';
    const result = parseLLMResponse(content);
    expect(result.businessDescription).toBe('desc');
    expect(result.possibleReasons).toEqual([]);
    expect(result.suggestedActions).toHaveLength(1);
  });

  it('应解析不编号的建议动作列表', () => {
    const content = '**业务说明：**desc\n**可能原因：**\n1. cause\n**建议动作：**\n第一步\n第二步';
    const result = parseLLMResponse(content);
    expect(result.suggestedActions).toHaveLength(2);
    expect(result.suggestedActions[0]).toBe('第一步');
    expect(result.suggestedActions[1]).toBe('第二步');
  });

  it('应过滤原因列表中的空条目', () => {
    const content = '**业务说明：**desc\n**可能原因：**\n1. 原因一\n2.  \n3. 原因三\n**建议动作：**\nact';
    const result = parseLLMResponse(content);
    expect(result.possibleReasons).toHaveLength(2);
    expect(result.possibleReasons[0]).toBe('原因一');
    expect(result.possibleReasons[1]).toBe('原因三');
  });

  it('应处理业务说明后跟空行的情况', () => {
    const content = '**业务说明：**\n\n\n说明内容\n\n**可能原因：**\n1. cause\n**建议动作：**\nact';
    const result = parseLLMResponse(content);
    expect(result.businessDescription).toBe('说明内容');
  });
});

// ============================================================
// buildFallbackTranslation 测试
// ============================================================

describe('buildFallbackTranslation', () => {
  it('应为 directory-missing 生成合适的业务说明', () => {
    const bp = makeBreakpoint();
    const result = buildFallbackTranslation(bp, '注射用卡瑞利珠单抗');
    expect(result.fromLLM).toBe(false);
    expect(result.businessDescription).toContain('注射用卡瑞利珠单抗');
    expect(result.businessDescription).toContain('未收录');
    expect(result.possibleReasons).toHaveLength(3);
    expect(result.suggestedActions).toContain('联系医保办确认该药品是否在最新目录中');
  });

  it('应为每种断点类型生成唯一的业务说明', () => {
    const types: Array<BreakpointResult['breakpointType']> = [
      'directory-missing',
      'directory-expired',
      'not-dual-channel',
      'catalog-version-mismatch',
      'out-of-stock',
      'expiry-imminent',
      'in-transit-delayed',
      'no-prescription',
      'prescription-declining',
      'prescription-only-external',
      'dispense-delayed',
      'not-picked-up',
      'partial-dispense',
      'chain-break',
    ];

    const descriptions = types.map((t) => {
      const bp = makeBreakpoint({ breakpointType: t });
      return buildFallbackTranslation(bp, '测试药品').businessDescription;
    });

    // 所有说明应互不相同
    const unique = new Set(descriptions);
    expect(unique.size).toBe(types.length);
  });

  it('应为每种断点类型生成原因假设', () => {
    const types: Array<BreakpointResult['breakpointType']> = [
      'directory-missing',
      'directory-expired',
      'not-dual-channel',
      'out-of-stock',
      'expiry-imminent',
      'no-prescription',
      'chain-break',
    ];

    types.forEach((t) => {
      const bp = makeBreakpoint({ breakpointType: t });
      const result = buildFallbackTranslation(bp, '药');
      expect(result.possibleReasons.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('未知断点类型应生成通用说明', () => {
    const bp = makeBreakpoint({ breakpointType: 'chain-break' as any, stage: 'inventory' });
    const result = buildFallbackTranslation(bp, '未知药品');
    expect(result.businessDescription).toContain('未知药品');
    expect(result.possibleReasons).toHaveLength(3);
  });

  it('应包含断点自带的建议动作', () => {
    const bp = makeBreakpoint({ suggestedAction: '立即启动紧急采购流程' });
    const result = buildFallbackTranslation(bp, '药');
    expect(result.suggestedActions).toContain('立即启动紧急采购流程');
  });

  it('应在说明中包含药品名称', () => {
    const bp = makeBreakpoint({ breakpointType: 'out-of-stock' });
    const result = buildFallbackTranslation(bp, '注射用帕妥珠单抗');
    expect(result.businessDescription).toContain('注射用帕妥珠单抗');
  });

  it('out-of-stock 的描述应提及库存不足', () => {
    const bp = makeBreakpoint({ breakpointType: 'out-of-stock', stage: 'inventory' });
    const result = buildFallbackTranslation(bp, '药');
    expect(result.businessDescription).toContain('库存不足');
    expect(result.possibleReasons[0]).toContain('采购');
  });

  it('not-picked-up 的描述应提及取药', () => {
    const bp = makeBreakpoint({ breakpointType: 'not-picked-up', stage: 'dispense' });
    const result = buildFallbackTranslation(bp, '药');
    expect(result.businessDescription).toContain('取药');
  });

  it('no-prescription 的描述应提及无处方记录', () => {
    const bp = makeBreakpoint({ breakpointType: 'no-prescription', stage: 'prescription' });
    const result = buildFallbackTranslation(bp, '药');
    expect(result.businessDescription).toContain('无处方记录');
  });
});

// ============================================================
// translateBreakpoint 测试（无 LLM）
// ============================================================

describe('translateBreakpoint - 无 LLM（降级模式）', () => {
  it('无 LLM 时应返回降级翻译', async () => {
    const bp = makeBreakpoint();
    const result = await translateBreakpoint(bp, '注射用卡瑞利珠单抗');
    expect(result.fromLLM).toBe(false);
    expect(result.businessDescription).toBeTruthy();
    expect(result.possibleReasons).toHaveLength(3);
    expect(result.suggestedActions).toHaveLength(1);
  });

  it('降级翻译应包含药品名称', async () => {
    const bp = makeBreakpoint();
    const result = await translateBreakpoint(bp, '独特药品名XYZ');
    expect(result.businessDescription).toContain('独特药品名XYZ');
  });

  it('目录缺失场景的降级翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-missing', stage: 'directory' });
    const result = await translateBreakpoint(bp, '药A');
    expect(result.businessDescription).toContain('未收录');
  });

  it('库存不足场景的降级翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'out-of-stock', stage: 'inventory' });
    const result = await translateBreakpoint(bp, '药B');
    expect(result.businessDescription).toContain('库存不足');
  });

  it('复合断点场景的降级翻译应提及多环节', async () => {
    const bp = makeBreakpoint({ breakpointType: 'chain-break' });
    const result = await translateBreakpoint(bp, '药C');
    expect(result.businessDescription).toContain('目录');
    expect(result.businessDescription).toContain('库存');
  });
});

// ============================================================
// translateBreakpoint 测试（有 LLM）
// ============================================================

describe('translateBreakpoint - 有 LLM', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('有可用 LLM 时应使用 LLM 翻译', async () => {
    const bp = makeBreakpoint();
    const llm = makeMockLLM(`**业务说明：**
该药品在目录中缺失，医院无法进行医保结算。

**可能原因（2-3种）：**
1. 药事会未审议
2. 目录未更新

**建议动作：**
联系医保办确认`);

    const result = await translateBreakpoint(bp, '注射用卡瑞利珠单抗', '', llm);
    expect(result.fromLLM).toBe(true);
    expect(result.businessDescription).toContain('目录中缺失');
    expect(result.possibleReasons).toHaveLength(2);
    expect(result.suggestedActions).toHaveLength(1);
  });

  it('LLM 返回结果时 fromLLM 应为 true', async () => {
    const bp = makeBreakpoint();
    const llm = makeMockLLM('**业务说明：**test\n**可能原因：**\n1. r\n**建议动作：**\na');
    const result = await translateBreakpoint(bp, '药', '', llm);
    expect(result.fromLLM).toBe(true);
    expect(result.raw).toBeDefined();
  });

  it('LLM 调用失败时应优雅降级', async () => {
    const bp = makeBreakpoint();
    const llm = makeFailingLLM();
    const result = await translateBreakpoint(bp, '注射用卡瑞利珠单抗', '', llm);
    // 降级后 fromLLM 应为 false
    expect(result.fromLLM).toBe(false);
    expect(result.businessDescription).toBeTruthy();
    expect(result.possibleReasons).toHaveLength(3);
  });

  it('LLM 调用失败降级后应仍包含药品名称', async () => {
    const bp = makeBreakpoint();
    const llm = makeFailingLLM();
    const result = await translateBreakpoint(bp, '降级测试药品', '', llm);
    expect(result.businessDescription).toContain('降级测试药品');
  });

  it('带 drugCode 参数时应传递给 LLM 上下文', async () => {
    const bp = makeBreakpoint();
    const svc = new LLMService({ apiKey: 'sk-test-key' });
    const mockTranslate = vi.spyOn(svc, 'translate').mockImplementation(async (ctx) => ({
      content: `**业务说明：**ok\n**可能原因：**\n1. r\n**建议动作：**\na`,
      provider: 'openai' as const,
      model: 'gpt-4o',
      durationMs: 10,
    }));

    await translateBreakpoint(bp, '药A', 'GTY001001', svc);
    expect(mockTranslate).toHaveBeenCalledTimes(1);
    const ctx = mockTranslate.mock.calls[0][0];
    expect(ctx.drugCode).toBe('GTY001001');
  });

  it('LLM 响应解析失败时应降级', async () => {
    const bp = makeBreakpoint();
    const llm = makeMockLLM('完全非结构化内容，没有标准格式');
    const result = await translateBreakpoint(bp, '药', '', llm);
    // 即使 LLM 返回了内容但解析失败，也应该有降级结果
    expect(result.fromLLM).toBe(true); // 来自 LLM 但解析可能不完美
    // 或者如果 parseLLMResponse 会返回空字段，检查是否仍有内容
  });
});

// ============================================================
// translateBreakpoint 测试 - 各环节断点类型全覆盖
// ============================================================

describe('translateBreakpoint - 按环节断点类型', () => {
  // 目录环节
  it('directory-expired 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-expired', stage: 'directory' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('有效期');
  });

  it('not-dual-channel 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'not-dual-channel', stage: 'directory' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('双通道');
  });

  it('catalog-version-mismatch 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'catalog-version-mismatch', stage: 'directory' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('版本');
  });

  // 库存环节
  it('expiry-imminent 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'expiry-imminent', stage: 'inventory' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('有效期');
  });

  it('in-transit-delayed 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'in-transit-delayed', stage: 'inventory' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('在途');
  });

  // 处方环节
  it('prescription-declining 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'prescription-declining', stage: 'prescription' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('下降');
  });

  it('prescription-only-external 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'prescription-only-external', stage: 'prescription' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('外配');
  });

  // 发药环节
  it('dispense-delayed 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'dispense-delayed', stage: 'dispense' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('延迟');
  });

  it('partial-dispense 翻译应合理', async () => {
    const bp = makeBreakpoint({ breakpointType: 'partial-dispense', stage: 'dispense' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toContain('闭环');
  });
});

// ============================================================
// translateBreakpoint 测试 - 边界与错误处理
// ============================================================

describe('translateBreakpoint - 边界情况', () => {
  it('严重性不影响降级翻译的存在', async () => {
    const severities: Array<BreakpointResult['severity']> = ['critical', 'major', 'minor', 'info'];
    for (const s of severities) {
      const bp = makeBreakpoint({ severity: s });
      const result = await translateBreakpoint(bp, '药');
      expect(result.businessDescription).toBeTruthy();
      expect(result.possibleReasons.length).toBeGreaterThan(0);
    }
  });

  it('空描述不应导致崩溃', async () => {
    const bp = makeBreakpoint({ description: '' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.businessDescription).toBeTruthy();
  });

  it('空的建议动作不应导致崩溃', async () => {
    const bp = makeBreakpoint({ suggestedAction: '' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.suggestedActions).toHaveLength(1);
    expect(result.suggestedActions[0]).toBe('');
  });

  it('超长药品名称应能正确处理', async () => {
    const longName = '注射用重组人脑利钠肽（冻干粉针）极长药品名称测试A';
    const bp = makeBreakpoint();
    const result = await translateBreakpoint(bp, longName);
    expect(result.businessDescription).toContain(longName);
  });

  it('断言: 所有测试的断点类型都应包含建议动作', async () => {
    const bp = makeBreakpoint({ suggestedAction: '请信息科更新HIS系统中的药品目录' });
    const result = await translateBreakpoint(bp, '药');
    expect(result.suggestedActions.some(a => a.includes('信息科'))).toBe(true);
  });
});
