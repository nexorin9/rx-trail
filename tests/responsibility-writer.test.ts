import { describe, it, expect, vi } from 'vitest';
import {
  writeResponsibilityNote,
  writeBatchResponsibilityNotes,
  parseLLMNoteResponse,
  ResponsibilityNote,
} from '../src/llm/responsibility-writer.js';
import { BreakpointResult, BreakpointType } from '../src/types/index.js';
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

/** 创建模拟的 LLMService（call 方法被 mock） */
function makeMockLLM(content: string): LLMService {
  const svc = new LLMService({ apiKey: 'sk-test-key' });
  const mockResult: LLMResult = {
    content,
    provider: 'openai',
    model: 'gpt-4o',
    durationMs: 100,
  };
  vi.spyOn(svc, 'call').mockResolvedValue(mockResult);
  return svc;
}

/** 创建模拟的 LLMService（call 方法抛出错误） */
function makeFailingLLM(): LLMService {
  const svc = new LLMService({ apiKey: 'sk-test-key' });
  vi.spyOn(svc, 'call').mockRejectedValue(new Error('LLM API error'));
  return svc;
}

// ============================================================
// parseLLMNoteResponse 测试
// ============================================================

describe('parseLLMNoteResponse', () => {
  it('应解析标准的责任说明格式', () => {
    const content = `**责任说明：**
医保办是国谈药目录维护的主管科室，负责药品编码的录入与更新。

**具体建议（按优先级）：**
1. 医保办在HIS系统中检索该药品编码，预计耗时1个工作日
2. 信息科配合新增目录条目，预计耗时2个工作日`;

    const result = parseLLMNoteResponse(content);
    expect(result.fromLLM).toBe(true);
    expect(result.responsibilityExplanation).toContain('医保办');
    expect(result.responsibilityExplanation).toContain('目录维护');
    expect(result.suggestedActions).toHaveLength(2);
    expect(result.suggestedActions[0]).toContain('预计耗时');
    expect(result.rawNote).toBe(content);
  });

  it('应处理"**说明：**内容"同一行的格式', () => {
    const content = '**责任说明：**医保办负责目录维护。\n\n**具体建议（按优先级）：**\n1. 检索编码';

    const result = parseLLMNoteResponse(content);
    expect(result.responsibilityExplanation).toContain('医保办负责目录维护');
  });

  it('应处理中文冒号格式', () => {
    const content = '**责任说明：**\n医保办负责。\n\n**具体建议：**\n1. 检索';

    const result = parseLLMNoteResponse(content);
    expect(result.responsibilityExplanation).toContain('医保办负责');
  });

  it('应处理多种编号格式（数字+点/顿号）', () => {
    const content = `**责任说明：**
医保办负责。

**具体建议（按优先级）：**
1、检索编码
2、更新目录
3、确认状态`;

    const result = parseLLMNoteResponse(content);
    expect(result.suggestedActions).toHaveLength(3);
    expect(result.suggestedActions[0]).toBe('检索编码');
    expect(result.suggestedActions[1]).toBe('更新目录');
  });

  it('空响应应返回空字段', () => {
    const result = parseLLMNoteResponse('');
    expect(result.responsibilityExplanation).toBe('');
    expect(result.suggestedActions).toEqual([]);
    expect(result.fromLLM).toBe(true);
  });

  it('只有责任说明没有建议动作', () => {
    const content = '**责任说明：**\n医保办负责目录维护。';

    const result = parseLLMNoteResponse(content);
    expect(result.responsibilityExplanation).toBe('医保办负责目录维护。');
    expect(result.suggestedActions).toEqual([]);
  });

  it('应去除空白的建议动作', () => {
    const content = `**责任说明：**
医保办负责。

**具体建议（按优先级）：**
1. 检索编码

2. 更新目录`;

    const result = parseLLMNoteResponse(content);
    expect(result.suggestedActions).toEqual(['检索编码', '更新目录']);
  });

  it('应处理说明字段跨多行', () => {
    const content = `**责任说明：**
医保办是国谈药目录维护的主管科室。
负责药品编码的录入与更新。

**具体建议（按优先级）：**
1. 检索编码`;

    const result = parseLLMNoteResponse(content);
    expect(result.responsibilityExplanation).toContain('主管科室');
    expect(result.responsibilityExplanation).toContain('录入与更新');
  });
});

// ============================================================
// writeResponsibilityNote - 降级模式（无 LLM）测试
// ============================================================

describe('writeResponsibilityNote（降级模式）', () => {
  it('目录缺失断点应生成医保办相关说明', async () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.fromLLM).toBe(false);
    expect(result.responsibilityExplanation).toContain('医保办');
    expect(result.responsibilityExplanation).toContain('目录');
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(2);
    expect(result.suggestedActions.some((a) => a.includes('阿美替尼片'))).toBe(true);
  });

  it('目录过期断点应生成医保办+有效期说明', async () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-expired' });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('医保办');
    expect(result.responsibilityExplanation).toContain('有效期');
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(2);
  });

  it('非双通道断点应生成医保办+双通道说明', async () => {
    const bp = makeBreakpoint({ breakpointType: 'not-dual-channel' });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('医保办');
    expect(result.responsibilityExplanation).toMatch(/双通道|标识/);
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(2);
  });

  it('目录版本不匹配断点应生成信息科说明', async () => {
    const bp = makeBreakpoint({
      breakpointType: 'catalog-version-mismatch',
      responsibleDepartment: '信息科',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('信息科');
    expect(result.responsibilityExplanation).toContain('版本');
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(2);
  });

  it('库存不足断点应生成药剂科说明', async () => {
    const bp = makeBreakpoint({
      stage: 'inventory',
      breakpointType: 'out-of-stock',
      responsibleDepartment: '药剂科',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('药剂科');
    expect(result.responsibilityExplanation).toMatch(/库存|采购|补货/);
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(2);
  });

  it('效期临近断点应生成药剂科说明', async () => {
    const bp = makeBreakpoint({
      stage: 'inventory',
      breakpointType: 'expiry-imminent',
      responsibleDepartment: '药剂科',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('药剂科');
    expect(result.responsibilityExplanation).toMatch(/效期|有效期/);
  });

  it('在途延迟断点应生成药剂科说明', async () => {
    const bp = makeBreakpoint({
      stage: 'inventory',
      breakpointType: 'in-transit-delayed',
      responsibleDepartment: '药剂科',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('药剂科');
    expect(result.responsibilityExplanation).toMatch(/采购|供应商|配送/);
  });

  it('无处方记录断点应生成医务科说明', async () => {
    const bp = makeBreakpoint({
      stage: 'prescription',
      breakpointType: 'no-prescription',
      responsibleDepartment: '医务科',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('医务科');
    expect(result.responsibilityExplanation).toMatch(/处方|用药/);
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(2);
  });

  it('处方量下降断点应生成医务科说明', async () => {
    const bp = makeBreakpoint({
      stage: 'prescription',
      breakpointType: 'prescription-declining',
      responsibleDepartment: '医务科',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('医务科');
    expect(result.responsibilityExplanation).toMatch(/处方|下降|趋势/);
  });

  it('仅外配处方断点应生成医保办说明', async () => {
    const bp = makeBreakpoint({
      stage: 'prescription',
      breakpointType: 'prescription-only-external',
      responsibleDepartment: '医保办',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('医保办');
    expect(result.responsibilityExplanation).toMatch(/外配|双通道/);
  });

  it('发药延迟断点应生成药房说明', async () => {
    const bp = makeBreakpoint({
      stage: 'dispense',
      breakpointType: 'dispense-delayed',
      responsibleDepartment: '药房',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('药房');
    expect(result.responsibilityExplanation).toMatch(/发药|处方|审核/);
  });

  it('未取药断点应生成药房说明', async () => {
    const bp = makeBreakpoint({
      stage: 'dispense',
      breakpointType: 'not-picked-up',
      responsibleDepartment: '药房',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('药房');
    expect(result.responsibilityExplanation).toMatch(/取药|患者|通知/);
  });

  it('部分发药断点应生成药剂科说明', async () => {
    const bp = makeBreakpoint({
      stage: 'dispense',
      breakpointType: 'partial-dispense',
      responsibleDepartment: '药剂科',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('药剂科');
    expect(result.responsibilityExplanation).toMatch(/闭环|发药|断裂/);
  });

  it('复合断点应生成信息科说明', async () => {
    const bp = makeBreakpoint({
      stage: 'dispense',
      breakpointType: 'chain-break',
      responsibleDepartment: '信息科',
    });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    expect(result.responsibilityExplanation).toContain('信息科');
    expect(result.responsibilityExplanation).toMatch(/数据|系统|集成|接口|打通/);
  });

  it('所有14种断点类型不应抛出异常', async () => {
    const types: { stage: BreakpointResult['stage']; type: BreakpointType; dept: string }[] = [
      { stage: 'directory', type: 'directory-missing', dept: '医保办' },
      { stage: 'directory', type: 'directory-expired', dept: '医保办' },
      { stage: 'directory', type: 'not-dual-channel', dept: '医保办' },
      { stage: 'directory', type: 'catalog-version-mismatch', dept: '信息科' },
      { stage: 'inventory', type: 'out-of-stock', dept: '药剂科' },
      { stage: 'inventory', type: 'expiry-imminent', dept: '药剂科' },
      { stage: 'inventory', type: 'in-transit-delayed', dept: '药剂科' },
      { stage: 'prescription', type: 'no-prescription', dept: '医务科' },
      { stage: 'prescription', type: 'prescription-declining', dept: '医务科' },
      { stage: 'prescription', type: 'prescription-only-external', dept: '医保办' },
      { stage: 'dispense', type: 'dispense-delayed', dept: '药房' },
      { stage: 'dispense', type: 'not-picked-up', dept: '药房' },
      { stage: 'dispense', type: 'partial-dispense', dept: '药剂科' },
      { stage: 'dispense', type: 'chain-break', dept: '信息科' },
    ];

    for (const t of types) {
      const bp = makeBreakpoint({
        stage: t.stage,
        breakpointType: t.type,
        responsibleDepartment: t.dept,
      });
      const result = await writeResponsibilityNote(bp, '阿美替尼片');
      expect(result.responsibilityExplanation).toBeTruthy();
      expect(result.suggestedActions.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('降级模板应包含药品名称', async () => {
    const bp = makeBreakpoint({ breakpointType: 'out-of-stock', stage: 'inventory', responsibleDepartment: '药剂科' });
    const result = await writeResponsibilityNote(bp, '注射用贝林妥欧单抗');

    expect(result.suggestedActions.some((a) => a.includes('注射用贝林妥欧单抗'))).toBe(true);
  });

  it('降级模板应包含预计耗时信息', async () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    for (const action of result.suggestedActions) {
      expect(action).toMatch(/预计耗时|工作日|半天|周|天/);
    }
  });

  it('未知断点类型不应抛出异常', async () => {
    const bp = makeBreakpoint({ breakpointType: 'chain-break' as BreakpointType });
    const result = await writeResponsibilityNote(bp, '药品X');
    expect(result.responsibilityExplanation).toBeTruthy();
    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(1);
  });
});

// ============================================================
// writeResponsibilityNote - LLM 模式测试
// ============================================================

describe('writeResponsibilityNote（LLM 模式）', () => {
  const llmResponse = `**责任说明：**
医保办作为国谈药目录的主管科室，负责确认该药品的目录状态。

**具体建议（按优先级）：**
1. 医保办在HIS目录系统中检索药品编码，确认是否已录入，预计耗时1个工作日
2. 如未录入，信息科配合新增目录条目，预计耗时2个工作日`;

  it('有 LLM 时应使用 LLM 生成文案', async () => {
    const llm = makeMockLLM(llmResponse);
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });

    const result = await writeResponsibilityNote(bp, '阿美替尼片', 'GTY001001', llm);

    expect(result.fromLLM).toBe(true);
    expect(result.responsibilityExplanation).toContain('医保办');
    expect(result.rawNote).toBe(llmResponse);
  });

  it('应传递 drugCode 到 LLM', async () => {
    const llm = makeMockLLM(llmResponse);
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });

    await writeResponsibilityNote(bp, '阿美替尼片', 'GTY001001', llm);

    // 验证 call 方法的参数包含药品编码
    const callArgs = vi.mocked(llm.call).mock.calls[0];
    const userPrompt = callArgs[1];
    expect(userPrompt).toContain('GTY001001');
  });

  it('LLM 调用失败时应降级到规则模板', async () => {
    const llm = makeFailingLLM();
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });

    const result = await writeResponsibilityNote(bp, '阿美替尼片', 'GTY001001', llm);

    expect(result.fromLLM).toBe(false);
    expect(result.responsibilityExplanation).toBeTruthy();
  });

  it('LLM 模式应生成包含预计耗时的建议动作', async () => {
    const llm = makeMockLLM(llmResponse);
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });

    const result = await writeResponsibilityNote(bp, '阿美替尼片', 'GTY001001', llm);

    expect(result.suggestedActions.length).toBeGreaterThanOrEqual(2);
    for (const action of result.suggestedActions) {
      expect(action).toMatch(/预计耗时/);
    }
  });
});

// ============================================================
// writeBatchResponsibilityNotes 测试
// ============================================================

describe('writeBatchResponsibilityNotes', () => {
  it('应批量处理多个断点', async () => {
    const bp1 = makeBreakpoint({ breakpointType: 'directory-missing' });
    const bp2 = makeBreakpoint({
      stage: 'inventory',
      breakpointType: 'out-of-stock',
      responsibleDepartment: '药剂科',
    });
    const bp3 = makeBreakpoint({
      stage: 'dispense',
      breakpointType: 'not-picked-up',
      responsibleDepartment: '药房',
    });

    const results = await writeBatchResponsibilityNotes(
      [bp1, bp2, bp3],
      '阿美替尼片',
    );

    expect(results).toHaveLength(3);
    expect(results[0].responsibilityExplanation).toContain('医保办');
    expect(results[1].responsibilityExplanation).toContain('药剂科');
    expect(results[2].responsibilityExplanation).toContain('药房');
  });

  it('空断点列表应返回空数组', async () => {
    const results = await writeBatchResponsibilityNotes([], '阿美替尼片');
    expect(results).toEqual([]);
  });

  it('批量模式应支持 LLM 传参', async () => {
    const llm = makeMockLLM(`**责任说明：**
医保办负责。

**具体建议（按优先级）：**
1. 检索编码，预计耗时1个工作日`);

    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });
    const results = await writeBatchResponsibilityNotes(
      [bp],
      '阿美替尼片',
      'GTY001001',
      llm,
    );

    expect(results).toHaveLength(1);
    expect(results[0].fromLLM).toBe(true);
  });
});

// ============================================================
// 边界情况测试
// ============================================================

describe('边界情况', () => {
  it('药品名称为空时不应抛出异常', async () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });
    await expect(
      writeResponsibilityNote(bp, ''),
    ).resolves.not.toThrow();
  });

  it('drugCode 为空时不应抛出异常', async () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });
    await expect(
      writeResponsibilityNote(bp, '阿美替尼片', ''),
    ).resolves.not.toThrow();
  });

  it('严重性不同的同一断点类型应正常处理', async () => {
    const bpCritical = makeBreakpoint({
      breakpointType: 'out-of-stock',
      stage: 'inventory',
      responsibleDepartment: '药剂科',
      severity: 'critical',
    });
    const bpMajor = makeBreakpoint({
      breakpointType: 'out-of-stock',
      stage: 'inventory',
      responsibleDepartment: '药剂科',
      severity: 'major',
    });

    const [r1, r2] = await Promise.all([
      writeResponsibilityNote(bpCritical, '阿美替尼片'),
      writeResponsibilityNote(bpMajor, '阿美替尼片'),
    ]);

    expect(r1.responsibilityExplanation).toBe(r2.responsibilityExplanation);
  });

  it('返回的文案应为正式、可打印风格', async () => {
    const bp = makeBreakpoint({ breakpointType: 'directory-missing' });
    const result = await writeResponsibilityNote(bp, '阿美替尼片');

    // 不应包含口语化或非正式标记
    expect(result.responsibilityExplanation).not.toContain('哈哈');
    expect(result.responsibilityExplanation).not.toContain('～');
    expect(result.suggestedActions.every((a) => a.length > 5)).toBe(true);
  });
});
