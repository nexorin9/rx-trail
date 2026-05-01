import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import { TUIEngine, TUIStep, STEP_LABELS } from '../src/cli/tui.js';
import type { ChainStepResult } from '../src/engine/chain-runner.js';

// ============================================================
// 辅助：创建一个模拟 readline Interface
// ============================================================

function createMockRL(): EventEmitter {
  const emitter = new EventEmitter();
  emitter.once = emitter.once.bind(emitter);
  (emitter as any).close = vi.fn();
  return emitter;
}

function emitLine(emitter: EventEmitter, line: string): void {
  emitter.emit('line', line);
}

// ============================================================
// TUIEngine - 状态机测试
// ============================================================

describe('TUIEngine - 状态机', () => {
  let engine: TUIEngine;
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
    engine = new TUIEngine({ skipLLM: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    engine.cleanup();
  });

  it('初始状态为 pending', () => {
    expect(engine.getCurrentStep()).toBe('pending');
  });

  it('advanceToNext 按顺序推进步骤', () => {
    const expected: TUIStep[] = ['step1', 'step2', 'step3', 'step4', 'summary', 'done'];
    for (const step of expected) {
      expect(engine.advanceToNext()).toBe(true);
      expect(engine.getCurrentStep()).toBe(step);
    }
  });

  it('advanceToNext 在 done 之后返回 false', () => {
    // 一直推进到 done
    for (let i = 0; i < 6; i++) engine.advanceToNext();
    expect(engine.getCurrentStep()).toBe('done');
    expect(engine.advanceToNext()).toBe(false);
    expect(engine.getCurrentStep()).toBe('done');
  });

  it('renderTransition 输出步骤标题和分隔线', () => {
    engine.renderTransition('step1');
    const allOutput = logs.join(' ');
    expect(allOutput).toContain('线索卡 #1');
    expect(allOutput).toContain('目录状态');
  });

  it('advanceToNext 触发 renderTransition', () => {
    engine.advanceToNext();
    const allOutput = logs.join(' ');
    expect(allOutput).toContain('线索卡 #1');
    expect(allOutput).toContain('目录状态');
  });

  it('advanceToNext 到 done 时输出完成消息', () => {
    for (let i = 0; i < 6; i++) engine.advanceToNext();
    const allOutput = logs.join(' ');
    expect(allOutput).toContain('全部分析已完成');
  });

  it('getHistory 按顺序记录历史', () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    const history = engine.getHistory();
    expect(history).toEqual(['pending', 'step1', 'step2']);
  });

  it('setStepResults 存储结果供后续渲染', () => {
    const mockResults: ChainStepResult[] = [
      { stepIndex: 1, stepName: '目录状态', result: { stage: 'directory' } as any, hasCriticalBreakpoint: false },
      { stepIndex: 2, stepName: '库存状态', result: { stage: 'inventory' } as any, hasCriticalBreakpoint: false },
    ];
    engine.setStepResults(mockResults);
    // 通过 onStep 回调验证
    let captured: ChainStepResult | undefined;
    engine.onStep((_step, result) => { captured = result; });
    engine.advanceToNext();
    expect(captured).toBe(mockResults[0]);
  });

  it('isLLMSkipped 返回正确值', () => {
    expect(engine.isLLMSkipped()).toBe(true);
    const engine2 = new TUIEngine({ skipLLM: false });
    expect(engine2.isLLMSkipped()).toBe(false);
    engine2.cleanup();
  });
});

// ============================================================
// TUIEngine - 回退逻辑测试
// ============================================================

describe('TUIEngine - 回退逻辑', () => {
  let engine: TUIEngine;
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
    engine = new TUIEngine({ skipLLM: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    engine.cleanup();
  });

  it('初始时 canGoBack 为 false', () => {
    expect(engine.canGoBack()).toBe(false);
  });

  it('推进一步后 canGoBack 为 false（pending 不可回溯）', () => {
    engine.advanceToNext(); // step1
    expect(engine.canGoBack()).toBe(false);
  });

  it('推进两步后 canGoBack 为 true', () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    expect(engine.canGoBack()).toBe(true);
  });

  it('goBack 恢复到上一步', () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    expect(engine.goBack()).toBe(true);
    expect(engine.getCurrentStep()).toBe('step1');
  });

  it('goBack 在无法回退时返回 false', () => {
    expect(engine.goBack()).toBe(false);
  });

  it('goBack 后历史记录正确', () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    engine.goBack();
    expect(engine.getHistory()).toEqual(['pending', 'step1']);
  });

  it('可连续回退（step4 → step3 → step2 → step1）', () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    engine.advanceToNext(); // step3
    engine.advanceToNext(); // step4
    expect(engine.canGoBack()).toBe(true);

    engine.goBack();
    expect(engine.getCurrentStep()).toBe('step3');
    expect(engine.canGoBack()).toBe(true);

    engine.goBack();
    expect(engine.getCurrentStep()).toBe('step2');
    expect(engine.canGoBack()).toBe(true);

    engine.goBack();
    expect(engine.getCurrentStep()).toBe('step1');
    expect(engine.canGoBack()).toBe(false); // 只有一步不可再退
  });

  it('从 summary 可回退到 step4', () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    engine.advanceToNext(); // step3
    engine.advanceToNext(); // step4
    engine.advanceToNext(); // summary
    expect(engine.canGoBack()).toBe(true);
    expect(engine.goBack()).toBe(true);
    expect(engine.getCurrentStep()).toBe('step4');
  });
});

// ============================================================
// TUIEngine - 输入解析测试
// ============================================================

describe('TUIEngine - 输入解析', () => {
  let engine: TUIEngine;
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
    engine = new TUIEngine({ skipLLM: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    engine.cleanup();
  });

  it('空串返回 continue', async () => {
    expect(await engine.processInput('')).toBe('continue');
  });

  it('回车（任意文本）返回 continue', async () => {
    expect(await engine.processInput('anything')).toBe('continue');
  });

  it('q 返回 exit', async () => {
    expect(await engine.processInput('q')).toBe('exit');
  });

  it('quit 返回 exit', async () => {
    expect(await engine.processInput('quit')).toBe('exit');
  });

  it('exit 返回 exit', async () => {
    expect(await engine.processInput('exit')).toBe('exit');
  });

  it('b 在可回退时返回 back', async () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    expect(await engine.processInput('b')).toBe('back');
  });

  it('b 在不可回退时返回 continue', async () => {
    expect(await engine.processInput('b')).toBe('continue');
  });

  it('back 在可回退时返回 back', async () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    expect(await engine.processInput('back')).toBe('back');
  });

  it('L 切换 LLM 状态', async () => {
    const engine2 = new TUIEngine({ skipLLM: false });
    expect(engine2.isLLMSkipped()).toBe(false);
    await engine2.processInput('l');
    expect(engine2.isLLMSkipped()).toBe(true);
    await engine2.processInput('llm');
    expect(engine2.isLLMSkipped()).toBe(false);
    engine2.cleanup();
  });

  it('LLM 切换输出状态提示', async () => {
    const engine2 = new TUIEngine({ skipLLM: false });
    const logs2: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs2.push(String(msg));
    });
    await engine2.processInput('l');
    expect(logs2.some(l => l.includes('关闭'))).toBe(true);
    engine2.cleanup();
    vi.restoreAllMocks();
  });

  it('大小写不敏感', async () => {
    expect(await engine.processInput('Q')).toBe('exit');
    expect(await engine.processInput('B')).toBe('continue');
  });

  it('LLM toggle 对大小写不敏感', async () => {
    const engine2 = new TUIEngine({ skipLLM: false });
    await engine2.processInput('L');
    expect(engine2.isLLMSkipped()).toBe(true);
    engine2.cleanup();
  });
});

// ============================================================
// TUIEngine - 渲染输出测试
// ============================================================

describe('TUIEngine - 渲染', () => {
  let engine: TUIEngine;
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => {
      logs.push(String(msg));
    });
    engine = new TUIEngine({ skipLLM: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    engine.cleanup();
  });

  it('renderTransition 输出分隔线和步骤标题', () => {
    engine.renderTransition('step1');
    const text = logs.join(' ');
    expect(text).toContain('线索卡 #1');
    expect(text).toContain('目录状态');
  });

  it('renderTransition 输出所有步骤标题', () => {
    const steps: TUIStep[] = ['step1', 'step2', 'step3', 'step4', 'summary'];
    for (const step of steps) {
      logs = [];
      engine.renderTransition(step);
      expect(logs.join(' ')).toContain(STEP_LABELS[step]);
    }
  });

  it('renderStepHint 在 pending 时不输出', () => {
    engine.renderStepHint();
    expect(logs.length).toBe(0);
  });

  it('renderStepHint 在 done 时不输出', () => {
    for (let i = 0; i < 6; i++) engine.advanceToNext();
    logs = [];
    engine.renderStepHint();
    expect(logs.length).toBe(0);
  });

  it('renderStepHint 在正常步骤时输出按键提示', () => {
    engine.advanceToNext(); // step1
    logs = [];
    engine.renderStepHint();
    const text = logs.join(' ');
    expect(text).toContain('回车');
    expect(text).toContain('退出');
  });

  it('renderStepHint 在可回退时包含 B', () => {
    engine.advanceToNext(); // step1
    engine.advanceToNext(); // step2
    logs = [];
    engine.renderStepHint();
    expect(logs.join(' ')).toContain('回退');
  });

  it('renderStepHint 在 skipLLM=false 时包含 L', () => {
    const engine2 = new TUIEngine({ skipLLM: false });
    engine2.advanceToNext();
    const logs2: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => { logs2.push(String(msg)); });
    engine2.renderStepHint();
    expect(logs2.join(' ')).toContain('LLM');
    engine2.cleanup();
  });
});

// ============================================================
// TUIEngine - 交互循环（使用 mock readline）
// ============================================================

describe('TUIEngine - 交互循环', () => {
  let mockRL: EventEmitter;
  let engine: TUIEngine;
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => { logs.push(String(msg)); });
    mockRL = createMockRL();
    engine = new TUIEngine({ skipLLM: true, rl: mockRL as any });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    engine.cleanup();
  });

  it('start 输出欢迎信息，Enter 后推进到 step1', async () => {
    const promise = engine.start();
    // 等待欢迎信息
    expect(logs.some(l => l.includes('准备就绪'))).toBe(true);
    expect(logs.some(l => l.includes('Enter'))).toBe(true);
    // 模拟用户按 Enter
    emitLine(mockRL, '');
    await promise;
    expect(engine.getCurrentStep()).toBe('step1');
    expect(logs.some(l => l.includes('线索卡 #1'))).toBe(true);
  });

  it('waitForLine 返回用户输入', async () => {
    const promise = engine.waitForLine();
    emitLine(mockRL, 'test input');
    const result = await promise;
    expect(result).toBe('test input');
  });

  it('waitForLine 转换为小写', async () => {
    const promise = engine.waitForLine();
    emitLine(mockRL, 'Quit');
    const result = await promise;
    expect(result).toBe('quit');
  });

  it('cleanup 关闭 readline', () => {
    engine.cleanup();
    expect(mockRL.close).toHaveBeenCalledOnce();
  });

  it('waitForAction 响应 Q 退出', async () => {
    engine.advanceToNext(); // step1
    const actionPromise = engine.waitForAction();
    emitLine(mockRL, 'q');
    const action = await actionPromise;
    expect(action).toBe('exit');
  });

  it('waitForAction 响应回车继续', async () => {
    engine.advanceToNext(); // step1
    const actionPromise = engine.waitForAction();
    emitLine(mockRL, '');
    const action = await actionPromise;
    expect(action).toBe('continue');
  });
});

// ============================================================
// TUIEngine - 构造函数选项测试
// ============================================================

describe('TUIEngine - 构造函数', () => {
  it('默认 skipLLM 为 false', () => {
    const engine = new TUIEngine();
    // 需要 mock rl 避免读取 stdin
    expect(engine.isLLMSkipped()).toBe(false);
    engine.cleanup();
  });

  it('可设置 skipLLM 为 true', () => {
    const engine = new TUIEngine({ skipLLM: true });
    expect(engine.isLLMSkipped()).toBe(true);
    engine.cleanup();
  });

  it('可注入自定义 rl', () => {
    const mockRL = createMockRL();
    const engine = new TUIEngine({ rl: mockRL as any });
    engine.cleanup();
    expect(mockRL.close).toHaveBeenCalledOnce();
  });
});

// ============================================================
// TUIEngine - 回调机制测试
// ============================================================

describe('TUIEngine - 回调', () => {
  let engine: TUIEngine;
  let logs: string[];

  beforeEach(() => {
    logs = [];
    vi.spyOn(console, 'log').mockImplementation((msg) => { logs.push(String(msg)); });
    engine = new TUIEngine({ skipLLM: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    engine.cleanup();
  });

  it('onStep 回调在 advanceToNext 时触发', () => {
    const callback = vi.fn();
    engine.onStep(callback);
    engine.advanceToNext();
    expect(callback).toHaveBeenCalledOnce();
    expect(callback).toHaveBeenCalledWith('step1', undefined);
  });

  it('onSummary 回调在推进到 summary 时触发', () => {
    const callback = vi.fn();
    engine.onSummary(callback);
    for (let i = 0; i < 5; i++) engine.advanceToNext(); // pending→...→summary
    expect(callback).toHaveBeenCalledOnce();
  });

  it('onStep 回调在 goBack 后重新渲染时触发', () => {
    const callback = vi.fn();
    engine.onStep(callback);
    engine.advanceToNext(); // step1, callback called
    engine.advanceToNext(); // step2, callback called
    callback.mockClear();
    engine.goBack();
    expect(callback).toHaveBeenCalledOnce();
    expect(callback).toHaveBeenCalledWith('step1', undefined);
  });

  it('onSummary 回调在 goBack 到 summary 时触发', () => {
    const callback = vi.fn();
    engine.onSummary(callback);
    for (let i = 0; i < 5; i++) engine.advanceToNext(); // →summary
    expect(callback).toHaveBeenCalledOnce();
    callback.mockClear();
    engine.advanceToNext(); // →done
    engine.goBack(); // →summary
    expect(callback).toHaveBeenCalledOnce();
  });
});
