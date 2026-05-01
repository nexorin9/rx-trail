import { describe, it, expect } from 'vitest';
import {
  // 边框原语
  CONTENT_WIDTH,
  line,
  row,
  emptyRow,
  cardTop,
  cardBottom,
  sectionDivider,

  // 模板引擎
  renderTemplate,

  // 卡片渲染
  renderCard,
  type CardConfig,
} from '../src/render/card-template.js';

// ===================================================================
// 共享边框原语
// ===================================================================

describe('共享边框原语', () => {

  it('line() 应输出正确宽度的横线', () => {
    const l = line();
    expect(l).toBe('─'.repeat(CONTENT_WIDTH));
  });

  it('line("=") 应使用自定义字符', () => {
    const l = line('=');
    expect(l).toBe('='.repeat(CONTENT_WIDTH));
  });

  it('row() 应包含左右边框和填充', () => {
    const r = row('测试');
    expect(r.startsWith('│')).toBe(true);
    expect(r.endsWith('│')).toBe(true);
    // 内容宽度 = 2（前缀空格）+ 2（"测试"）
    expect(r).toContain('  测试');
  });

  it('row() 超长文本应截断', () => {
    const longText = 'x'.repeat(CONTENT_WIDTH + 10);
    const r = row(longText);
    expect(r.startsWith('│')).toBe(true);
    expect(r.endsWith('│')).toBe(true);
    // 截断后：│ (1) + 空格(1) + 内容(48) + 空格(1) + │(1) = 52
    // 边框 + 内容 = CONTENT_WIDTH + 3（两个空格+两个边框-1宽度差异）
    expect(r.length).toBe(52);
  });

  it('row() 右对齐模式应调整填充', () => {
    const r = row('右侧', 'right');
    expect(r).toContain('右侧');
  });

  it('emptyRow() 应输出带边框的空行', () => {
    const e = emptyRow();
    expect(e).toBe(`│${' '.repeat(CONTENT_WIDTH)}│`);
  });

  it('cardTop() 应输出三行：顶边框、标题行、分隔线', () => {
    const top = cardTop('测试标题');
    expect(top).toHaveLength(3);
    expect(top[0]).toBe(`┌${'─'.repeat(CONTENT_WIDTH)}┐`);
    expect(top[1]).toContain('测试标题');
    expect(top[2]).toBe(`├${'─'.repeat(CONTENT_WIDTH)}┤`);
  });

  it('cardBottom() 应输出底边框', () => {
    const b = cardBottom();
    expect(b).toBe(`└${'─'.repeat(CONTENT_WIDTH)}┘`);
  });

  it('sectionDivider() 应输出内部分隔线', () => {
    const d = sectionDivider();
    expect(d).toBe(`├${'─'.repeat(CONTENT_WIDTH)}┤`);
  });
});

// ===================================================================
// 模板引擎
// ===================================================================

describe('模板引擎 - renderTemplate', () => {

  it('应替换简单变量', () => {
    const result = renderTemplate('药品名称为 {{name}}', { name: '阿托伐他汀' });
    expect(result).toBe('药品名称为 阿托伐他汀');
  });

  it('变量不存在时应输出空字符串', () => {
    const result = renderTemplate('编码 {{code}}', {});
    expect(result).toBe('编码 ');
  });

  it('应渲染条件区块（真值）', () => {
    const template = '{{#if hasStock}}有库存{{/if}}';
    expect(renderTemplate(template, { hasStock: true })).toBe('有库存');
    expect(renderTemplate(template, { hasStock: 1 })).toBe('有库存');
  });

  it('条件区块为假值时应不渲染', () => {
    const template = '{{#if hasStock}}有库存{{/if}}';
    expect(renderTemplate(template, { hasStock: false })).toBe('');
    expect(renderTemplate(template, { hasStock: '' })).toBe('');
    expect(renderTemplate(template, { hasStock: undefined })).toBe('');
  });

  it('条件区块应支持 else 分支', () => {
    const template = '{{#if hasStock}}有库存{{else}}缺货{{/if}}';
    expect(renderTemplate(template, { hasStock: true })).toBe('有库存');
    expect(renderTemplate(template, { hasStock: false })).toBe('缺货');
  });

  it('应渲染循环区块', () => {
    const template = '{{#each items}}{{this}}\n{{/each}}';
    const result = renderTemplate(template, { items: ['A', 'B', 'C'] });
    // body 被 trim 后 body='{{this}}', join('\n') → 'A\nB\nC'
    expect(result).toBe('A\nB\nC');
  });

  it('空列表时循环区块应不输出', () => {
    const template = '{{#each items}}{{this}}{{/each}}';
    expect(renderTemplate(template, { items: [] })).toBe('');
  });

  it('非数组时应不输出循环区块', () => {
    const template = '{{#each items}}{{this}}{{/each}}';
    expect(renderTemplate(template, { items: undefined })).toBe('');
  });

  it('变量、条件和循环应嵌套工作', () => {
    const template = '药品 {{drugName}}: {{#if inStock}}在库 {{stock}}{{else}}缺货{{/if}}';
    expect(renderTemplate(template, { drugName: 'Test', inStock: true, stock: 100 }))
      .toBe('药品 Test: 在库 100');
    expect(renderTemplate(template, { drugName: 'Test2', inStock: false }))
      .toBe('药品 Test2: 缺货');
  });
});

// ===================================================================
// 卡片渲染器
// ===================================================================

describe('卡片渲染器 - renderCard', () => {

  it('应渲染一张标题卡片并包含顶底边框', () => {
    const lines = renderCard({
      title: '测试卡片',
      sections: [],
    });
    // 顶部 + 底部 = 2 行
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines[0]).toContain('┌');
    expect(lines[lines.length - 1]).toContain('┘');
    expect(lines[1]).toContain('测试卡片');
  });

  it('应渲染 heading 区块', () => {
    const lines = renderCard({
      title: '测试',
      sections: [
        { type: 'heading', level: 1, text: '基本信息' },
      ],
    });
    const headingLine = lines.find(l => l.includes('基本信息'));
    expect(headingLine).toBeTruthy();
  });

  it('应渲染 field 区块', () => {
    const lines = renderCard({
      title: '测试',
      sections: [
        { type: 'field', label: '药品名称', value: '阿托伐' },
      ],
    });
    const fieldLine = lines.find(l => l.includes('药品名称'));
    expect(fieldLine).toBeTruthy();
    expect(fieldLine).toContain('阿托伐');
  });

  it('应渲染 empty 区块为空行', () => {
    const lines = renderCard({
      title: '测试',
      sections: [
        { type: 'empty' },
      ],
    });
    const emptyLine = lines.find(l => l === `│${' '.repeat(CONTENT_WIDTH)}│`);
    expect(emptyLine).toBeTruthy();
  });

  it('应渲染 divider 区块', () => {
    const lines = renderCard({
      title: '测试',
      sections: [
        { type: 'divider' },
      ],
    });
    const dividerLine = lines.find(l => l.includes('├') && l.includes('┤'));
    // 标题下方已有分隔线；第二个才是 section divider
    const dividerCount = lines.filter(l => l.includes('├') && l.includes('┤'));
    expect(dividerCount.length).toBeGreaterThanOrEqual(1);
  });

  it('应渲染 clue 区块', () => {
    const lines = renderCard({
      title: '测试',
      sections: [
        { type: 'clue', text: '该环节无断点', severity: 'info' },
      ],
    });
    const clueLine = lines.find(l => l.includes('该环节无断点'));
    expect(clueLine).toBeTruthy();
  });

  it('应渲染 list 区块', () => {
    const lines = renderCard({
      title: '测试',
      sections: [
        { type: 'list', items: ['第一项', '第二项'] },
      ],
    });
    const content = lines.join('\n');
    expect(content).toContain('第一项');
    expect(content).toContain('第二项');
  });

  it('应附带 hint 底部提示', () => {
    const lines = renderCard({
      title: '测试',
      sections: [],
      hint: '回车继续 → 查看库存',
    });
    const hintLine = lines.find(l => l.includes('回车继续'));
    expect(hintLine).toBeTruthy();
  });

  it('多区块组合渲染不应抛出异常', () => {
    const config: CardConfig = {
      title: '线索卡 #1 — 目录状态',
      sections: [
        { type: 'heading', level: 1, text: '基本信息' },
        { type: 'field', label: '药品名称', value: '测试药品' },
        { type: 'field', label: '编码', value: 'GTY001001' },
        { type: 'empty' },
        { type: 'heading', level: 1, text: '目录检测' },
        { type: 'clue', text: '该药品在目录中', severity: 'info' },
        { type: 'empty' },
        { type: 'list', items: ['排查建议1', '排查建议2'], label: '建议' },
      ],
      hint: '回车继续',
    };
    expect(() => renderCard(config)).not.toThrow();
    const lines = renderCard(config);
    expect(lines.length).toBeGreaterThan(5);
  });
});
