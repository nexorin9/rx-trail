/**
 * LLM桥接模块 — prompt设计与调用封装
 *
 * 封装 LLMService 类，兼容 OpenAI / Anthropic 接口格式。
 * 提供断点翻译 prompt 模板，支持超时、重试、降级。
 */

// ============================================================
// 类型定义
// ============================================================

/** LLM 供应商 */
export type LLMProvider = 'openai' | 'anthropic';

/** LLMService 配置 */
export interface LLMConfig {
  /** API key（默认从环境变量读取） */
  apiKey?: string;
  /** 供应商（默认 auto 根据 key 前缀判断） */
  provider?: LLMProvider;
  /** 模型名称 */
  model?: string;
  /** 超时毫秒（默认 30000） */
  timeoutMs?: number;
  /** 最大重试次数（默认 2） */
  maxRetries?: number;
  /** API 端点地址 */
  baseUrl?: string;
  /** 最大输出 token */
  maxTokens?: number;
  /** 温度（默认 0.3，偏确定性） */
  temperature?: number;
}

/** LLM 调用错误 */
export class LLMError extends Error {
  constructor(
    message: string,
    public readonly code: 'timeout' | 'auth' | 'rate_limit' | 'api_error' | 'parse',
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'LLMError';
  }
}

/** 断点上下文（送入 prompt） */
export interface BreakpointContext {
  drugCode: string;
  drugName: string;
  stepName: string;
  breakpointType: string;
  severity: string;
  technicalDescription: string;
  responsibleDepartment: string;
  suggestedAction: string;
}

/** LLM 调用结果 */
export interface LLMResult {
  content: string;
  provider: LLMProvider;
  model: string;
  durationMs: number;
}

// ============================================================
// Prompt 模板
// ============================================================

/** 系统 prompt：将检测结果翻译为业务语义说明 */
export const SYSTEM_PROMPT = `你是一位医院医保业务助手，负责将国谈药断点检测的技术结果翻译为业务人员能理解的说明。

## 你的角色
- 你面对的是医院医保办、药剂科、医务科的同事
- 他们需要理解"这个问题意味着什么"而不是原始技术数据
- 你的回答应当简洁、准确、可操作

## 输出要求
- 用中文回答，语气专业、平实
- 每段输出包含：
  1. **业务说明**：用 1-2 句话说明这个断点在实际业务中意味着什么
  2. **可能原因**：列出 2-3 种常见原因假设
  3. **建议动作**：给出下一步的具体操作建议（谁、做什么）
- 不要添加技术术语的堆砌
- 不要做出诊断性结论（如"患者一定会受影响"）
- 如果信息不足，如实说明`;

/** 用户 prompt 模板 */
export function buildUserPrompt(ctx: BreakpointContext): string {
  return `请分析以下国谈药断点检测结果，给出业务语义说明：

## 检测信息
- 药品编码：${ctx.drugCode}
- 药品名称：${ctx.drugName}
- 检测环节：${ctx.stepName}
- 断点类型：${ctx.breakpointType}
- 严重性：${ctx.severity === 'critical' ? '严重' : ctx.severity === 'major' ? '重要' : ctx.severity === 'minor' ? '一般' : '提示'}

## 技术检测结果
${ctx.technicalDescription}

## 系统建议
- 责任科室：${ctx.responsibleDepartment}
- 建议动作：${ctx.suggestedAction}

请按以下格式输出：

**业务说明：**
[1-2句话说明这个断点的业务含义]

**可能原因（2-3种）：**
1. [原因一]
2. [原因二]
3. [原因三]

**建议动作：**
[具体的下一步操作建议]`;
}

// ============================================================
// Provider 检测
// ============================================================

function detectProvider(apiKey: string): LLMProvider {
  if (apiKey.startsWith('sk-ant')) return 'anthropic';
  return 'openai';
}

function defaultModel(provider: LLMProvider): string {
  return provider === 'anthropic' ? 'claude-sonnet-4-6' : 'gpt-4o';
}

function defaultBaseUrl(provider: LLMProvider): string {
  return provider === 'anthropic'
    ? 'https://api.anthropic.com/v1/messages'
    : 'https://api.openai.com/v1/chat/completions';
}

// ============================================================
// LLMService 主体
// ============================================================

export class LLMService {
  private config: Required<LLMConfig>;
  private provider: LLMProvider;

  constructor(config: LLMConfig = {}) {
    const apiKey = config.apiKey ?? process.env.OPENAI_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? '';
    if (!apiKey) {
      throw new LLMError(
        '未配置 API key。请设置 OPENAI_API_KEY 或 ANTHROPIC_API_KEY 环境变量，或传入 apiKey 参数。',
        'auth',
      );
    }

    this.provider = config.provider ?? detectProvider(apiKey);

    this.config = {
      apiKey,
      provider: this.provider,
      model: config.model ?? defaultModel(this.provider),
      timeoutMs: config.timeoutMs ?? 30000,
      maxRetries: config.maxRetries ?? 2,
      baseUrl: config.baseUrl ?? defaultBaseUrl(this.provider),
      maxTokens: config.maxTokens ?? 1024,
      temperature: config.temperature ?? 0.3,
    };
  }

  /** 获取当前供应商 */
  getProvider(): LLMProvider {
    return this.provider;
  }

  /** 获取当前模型名 */
  getModel(): string {
    return this.config.model;
  }

  /** 检测 LLM 是否可用（API key 已配置） */
  static isAvailable(): boolean {
    return !!(process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY);
  }

  /**
   * 将断点技术检测结果翻译为业务语义说明
   * @param ctx 断点上下文
   * @param signal 可选 AbortSignal
   */
  async translate(ctx: BreakpointContext, signal?: AbortSignal): Promise<LLMResult> {
    const systemPrompt = SYSTEM_PROMPT;
    const userPrompt = buildUserPrompt(ctx);
    return this.call(systemPrompt, userPrompt, signal);
  }

  /**
   * 通用 LLM 调用
   * @param systemPrompt 系统提示词
   * @param userPrompt 用户提示词
   * @param signal 可选 AbortSignal
   */
  async call(systemPrompt: string, userPrompt: string, signal?: AbortSignal): Promise<LLMResult> {
    let lastError: Error | null = null;
    const maxRetries = this.config.maxRetries;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        // 退避等待：1s, 3s
        await sleep(1000 * Math.pow(3, attempt - 1));
      }

      try {
        return await this.invoke(systemPrompt, userPrompt, signal);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        // 认证 / 授权错误不重试
        if (err instanceof LLMError && (err.code === 'auth')) {
          throw err;
        }

        // rate limit 可重试
        if (err instanceof LLMError && err.code === 'rate_limit' && attempt < maxRetries) {
          continue;
        }

        // 最后一次重试也失败则抛出
        if (attempt === maxRetries) {
          throw err;
        }
      }
    }

    throw lastError ?? new LLMError('LLM 调用失败（未知错误）', 'api_error');
  }

  /** 实际的 HTTP 调用 */
  private async invoke(
    systemPrompt: string,
    userPrompt: string,
    externalSignal?: AbortSignal,
  ): Promise<LLMResult> {
    const startTime = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeoutMs);

    // 合并外部 signal
    const onExternalAbort = () => {
      if (externalSignal?.aborted) controller.abort();
    };
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      let body: string;
      let headers: Record<string, string>;

      if (this.provider === 'anthropic') {
        body = JSON.stringify({
          model: this.config.model,
          max_tokens: this.config.maxTokens,
          temperature: this.config.temperature,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        });
        headers = {
          'Content-Type': 'application/json',
          'x-api-key': this.config.apiKey,
          'anthropic-version': '2023-06-01',
        };
      } else {
        body = JSON.stringify({
          model: this.config.model,
          max_tokens: this.config.maxTokens,
          temperature: this.config.temperature,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        });
        headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        };
      }

      const response = await fetch(this.config.baseUrl, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        const code = mapHttpStatus(response.status);
        throw new LLMError(
          `API 返回错误 ${response.status}: ${errorBody || response.statusText}`,
          code,
          response.status,
        );
      }

      const data = await response.json() as Record<string, unknown>;
      const content = this.extractContent(data);
      const durationMs = Date.now() - startTime;

      return { content, provider: this.provider, model: this.config.model, durationMs };
    } catch (err) {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);

      if (err instanceof LLMError) throw err;
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new LLMError('LLM 调用超时', 'timeout');
      }
      throw new LLMError(`LLM 调用失败: ${(err as Error).message}`, 'api_error');
    }
  }

  /** 从响应 JSON 中提取文本内容 */
  private extractContent(data: Record<string, unknown>): string {
    try {
      if (this.provider === 'anthropic') {
        // Anthropic: { content: [{ type: 'text', text: '...' }] }
        const content = data.content;
        if (Array.isArray(content) && content.length > 0) {
          const first = content[0] as Record<string, unknown>;
          if (first.type === 'text' && typeof first.text === 'string') {
            return first.text;
          }
        }
      } else {
        // OpenAI: { choices: [{ message: { content: '...' } }] }
        const choices = data.choices;
        if (Array.isArray(choices) && choices.length > 0) {
          const msg = (choices[0] as Record<string, unknown>).message as Record<string, unknown> | undefined;
          if (msg && typeof msg.content === 'string') {
            return msg.content;
          }
        }
      }
    } catch {
      // fall through
    }
    throw new LLMError('无法解析 LLM 响应', 'parse');
  }
}

// ============================================================
// 工具函数
// ============================================================

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapHttpStatus(status: number): LLMError['code'] {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate_limit';
  return 'api_error';
}
