import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  LLMService,
  LLMError,
  LLMConfig,
  SYSTEM_PROMPT,
  buildUserPrompt,
  BreakpointContext,
} from '../src/llm/bridge.js';

// ============================================================
// Helpers
// ============================================================

/** 构造默认的断点上下文 */
function makeContext(overrides?: Partial<BreakpointContext>): BreakpointContext {
  return {
    drugCode: 'GTY001001',
    drugName: '注射用卡瑞利珠单抗',
    stepName: '目录状态',
    breakpointType: 'directory-missing',
    severity: 'critical',
    technicalDescription: '药品 GTY001001 在国谈药目录中未找到匹配记录',
    responsibleDepartment: '医保办',
    suggestedAction: '联系医保办确认该药品是否在最新目录中',
    ...overrides,
  };
}

/** Mock fetch 的成功响应 */
function mockFetchSuccess(content: string, provider: 'openai' | 'anthropic' = 'openai') {
  const responseBody =
    provider === 'anthropic'
      ? { content: [{ type: 'text', text: content }] }
      : { choices: [{ message: { content } }] };

  return vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

/** Mock fetch 的错误响应 */
function mockFetchError(status: number, body?: string) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    new Response(body ?? JSON.stringify({ error: { message: 'error' } }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

/** 创建一个永不 resolve 但尊重 AbortSignal 的 fetch mock */
function mockFetchHanging() {
  return vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
    () =>
      new Promise<never>((_resolve, reject) => {
        /* 永远不 resolve ——由 AbortSignal 触发 reject */
      }),
  );
}

/**
 * 创建一个尊重 AbortSignal 的 fetch mock（收到 abort 信号才 reject），
 * 用于测试超时或外部取消。
 */
function mockFetchAbortable() {
  return vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
    (_url: string | URL, options?: RequestInit) =>
      new Promise<never>((_resolve, reject) => {
        const signal = options?.signal as AbortSignal | undefined;
        if (signal?.aborted) {
          reject(new DOMException('The operation was aborted', 'AbortError'));
          return;
        }
        signal?.addEventListener(
          'abort',
          () => reject(new DOMException('The operation was aborted', 'AbortError')),
          { once: true },
        );
      }),
  );
}

// ============================================================
// 测试
// ============================================================

describe('LLMError', () => {
  it('应正确构造错误', () => {
    const err = new LLMError('test error', 'auth', 401);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('LLMError');
    expect(err.message).toBe('test error');
    expect(err.code).toBe('auth');
    expect(err.statusCode).toBe(401);
  });
});

describe('SYSTEM_PROMPT', () => {
  it('应包含关键角色描述', () => {
    expect(SYSTEM_PROMPT).toContain('医保业务助手');
    expect(SYSTEM_PROMPT).toContain('业务说明');
    expect(SYSTEM_PROMPT).toContain('可能原因');
    expect(SYSTEM_PROMPT).toContain('建议动作');
  });
});

describe('buildUserPrompt', () => {
  it('应生成包含药品编码的 prompt', () => {
    const ctx = makeContext();
    const prompt = buildUserPrompt(ctx);
    expect(prompt).toContain('GTY001001');
    expect(prompt).toContain('注射用卡瑞利珠单抗');
    expect(prompt).toContain('目录状态');
    expect(prompt).toContain('directory-missing');
  });

  it('应正确映射严重性中文', () => {
    const critical = buildUserPrompt(makeContext({ severity: 'critical' }));
    expect(critical).toContain('严重');

    const major = buildUserPrompt(makeContext({ severity: 'major' }));
    expect(major).toContain('重要');

    const minor = buildUserPrompt(makeContext({ severity: 'minor' }));
    expect(minor).toContain('一般');

    const info = buildUserPrompt(makeContext({ severity: 'info' }));
    expect(info).toContain('提示');
  });

  it('应包含系统建议的责任科室和建议动作', () => {
    const prompt = buildUserPrompt(makeContext());
    expect(prompt).toContain('医保办');
    expect(prompt).toContain('联系医保办确认该药品是否在最新目录中');
  });
});

describe('LLMService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
  });

  describe('constructor - API key', () => {
    it('无 API key 时应抛出 LLMError', () => {
      expect(() => new LLMService({ apiKey: '' })).toThrow(LLMError);
      expect(() => new LLMService({ apiKey: '' })).toThrow(/API key/);
    });

    it('通过构造参数传入 API key 应成功', () => {
      const svc = new LLMService({ apiKey: 'sk-test-key' });
      expect(svc).toBeInstanceOf(LLMService);
      expect(svc.getProvider()).toBe('openai');
    });

    it('应自动检测 Anthropic key（sk-ant 开头）', () => {
      const svc = new LLMService({ apiKey: 'sk-ant-test-key' });
      expect(svc.getProvider()).toBe('anthropic');
    });

    it('应自动检测 OpenAI key', () => {
      const svc = new LLMService({ apiKey: 'sk-test-key' });
      expect(svc.getProvider()).toBe('openai');
    });

    it('应从环境变量 OPENAI_API_KEY 读取', () => {
      process.env.OPENAI_API_KEY = 'sk-env-key';
      const svc = new LLMService();
      expect(svc).toBeInstanceOf(LLMService);
    });

    it('应从环境变量 ANTHROPIC_API_KEY 读取', () => {
      process.env.ANTHROPIC_API_KEY = 'sk-ant-env-key';
      const svc = new LLMService();
      expect(svc).toBeInstanceOf(LLMService);
    });

    it('环境变量优先级：OPENAI > ANTHROPIC', () => {
      process.env.OPENAI_API_KEY = 'sk-openai';
      process.env.ANTHROPIC_API_KEY = 'sk-ant-anthropic';
      const svc = new LLMService();
      expect(svc.getProvider()).toBe('openai');
    });
  });

  describe('constructor - model', () => {
    it('OpenAI 默认模型应为 gpt-4o', () => {
      const svc = new LLMService({ apiKey: 'sk-test' });
      expect(svc.getModel()).toBe('gpt-4o');
    });

    it('Anthropic 默认模型应为 claude-sonnet-4-6', () => {
      const svc = new LLMService({ apiKey: 'sk-ant-test' });
      expect(svc.getModel()).toBe('claude-sonnet-4-6');
    });

    it('应支持自定义模型', () => {
      const svc = new LLMService({ apiKey: 'sk-test', model: 'gpt-4o-mini' });
      expect(svc.getModel()).toBe('gpt-4o-mini');
    });
  });

  describe('static isAvailable', () => {
    it('无环境变量时应返回 false', () => {
      expect(LLMService.isAvailable()).toBe(false);
    });

    it('有环境变量时应返回 true', () => {
      process.env.OPENAI_API_KEY = 'sk-test';
      expect(LLMService.isAvailable()).toBe(true);
    });
  });

  describe('call - 实际 HTTP 调用（mock fetch）', () => {
    it('OpenAI 格式：应解析响应内容', async () => {
      const ctx = makeContext();
      const svc = new LLMService({ apiKey: 'sk-test' });
      const mock = mockFetchSuccess('该药品在最新国谈目录中未收录');

      const result = await svc.translate(ctx);
      expect(result.content).toBe('该药品在最新国谈目录中未收录');
      expect(result.provider).toBe('openai');

      // 验证请求体
      const callArgs = mock.mock.calls[0];
      const body = JSON.parse(callArgs[1]?.body as string);
      expect(body.model).toBe('gpt-4o');
      expect(body.messages).toHaveLength(2);
      expect(body.messages[0].role).toBe('system');
      expect(body.messages[1].role).toBe('user');
      expect(body.messages[1].content).toContain('GTY001001');
    });

    it('Anthropic 格式：应解析响应内容', async () => {
      const svc = new LLMService({ apiKey: 'sk-ant-test' });
      const mock = mockFetchSuccess('目录缺失需联系医保办', 'anthropic');

      const ctx = makeContext();
      const result = await svc.translate(ctx);
      expect(result.content).toBe('目录缺失需联系医保办');
      expect(result.provider).toBe('anthropic');

      const callArgs = mock.mock.calls[0];
      const headers = callArgs[1]?.headers as Record<string, string>;
      expect(headers['x-api-key']).toBe('sk-ant-test');

      const body = JSON.parse(callArgs[1]?.body as string);
      expect(body.system).toBeTruthy();
      expect(body.messages).toHaveLength(1);
    });

    it('应在结果中返回耗时', async () => {
      const svc = new LLMService({ apiKey: 'sk-test' });
      mockFetchSuccess('ok');
      const result = await svc.translate(makeContext());
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe('call - 错误处理', () => {
    it('401 应抛出 auth 错误', async () => {
      const svc = new LLMService({ apiKey: 'sk-test' });
      mockFetchError(401);
      const err = await svc.translate(makeContext()).catch((e) => e);
      expect(err).toBeInstanceOf(LLMError);
      expect(err.code).toBe('auth');
    });

    it('403 应抛出 auth 错误', async () => {
      const svc = new LLMService({ apiKey: 'sk-test' });
      mockFetchError(403);
      await expect(svc.translate(makeContext())).rejects.toMatchObject({ code: 'auth' });
    });

    it('429 应抛出 rate_limit 错误', async () => {
      const svc = new LLMService({ apiKey: 'sk-test', maxRetries: 0 });
      mockFetchError(429);
      await expect(svc.translate(makeContext())).rejects.toMatchObject({ code: 'rate_limit' });
    });

    it('500 应抛出 api_error', async () => {
      const svc = new LLMService({ apiKey: 'sk-test', maxRetries: 0 });
      mockFetchError(500);
      await expect(svc.translate(makeContext())).rejects.toMatchObject({ code: 'api_error' });
    });
  });

  describe('call - 超时', () => {
    it('超过 timeoutMs 应抛出 timeout 错误', async () => {
      const svc = new LLMService({ apiKey: 'sk-test', timeoutMs: 50, maxRetries: 0 });
      mockFetchAbortable();
      await expect(svc.translate(makeContext())).rejects.toMatchObject({ code: 'timeout' });
    }, 10000);
  });

  describe('call - 重试', () => {
    it('429 后应重试并在重试耗尽后抛出', async () => {
      const svc = new LLMService({ apiKey: 'sk-test', maxRetries: 1, timeoutMs: 5000 });
      mockFetchError(429);
      mockFetchError(429);
      await expect(svc.translate(makeContext())).rejects.toMatchObject({ code: 'rate_limit' });
    });

    it('跳过 auth 错误的 retry', async () => {
      const svc = new LLMService({ apiKey: 'sk-test', maxRetries: 2 });
      mockFetchError(401);
      // 不调用第二次
      await expect(svc.translate(makeContext())).rejects.toMatchObject({ code: 'auth' });
    });
  });

  describe('call - 响应解析', () => {
    it('OpenAI 无效响应应抛出 parse 错误', async () => {
      const svc = new LLMService({ apiKey: 'sk-test', maxRetries: 0 });
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ invalid: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await expect(svc.translate(makeContext())).rejects.toMatchObject({ code: 'parse' });
    });

    it('Anthropic 无效响应应抛出 parse 错误', async () => {
      const svc = new LLMService({ apiKey: 'sk-ant-test', maxRetries: 0 });
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ content: 'not-an-array' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await expect(svc.translate(makeContext())).rejects.toMatchObject({ code: 'parse' });
    });
  });

  describe('call - abort signal', () => {
    it('外部 AbortSignal 应能取消调用', async () => {
      const svc = new LLMService({ apiKey: 'sk-test', timeoutMs: 5000, maxRetries: 0 });
      const controller = new AbortController();

      mockFetchAbortable();

      setTimeout(() => controller.abort(), 50);
      const err = await svc.translate(makeContext(), controller.signal).catch((e) => e);
      // 外部 AbortSignal 取消后，fetch 抛 AbortError，被 LLMService 包装为 timeout
      expect(err.code).toBe('timeout');
    }, 10000);
  });
});
