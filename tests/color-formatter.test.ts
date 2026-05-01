import { describe, it, expect, beforeEach } from 'vitest';
import chalk from 'chalk';
import {
  getColorScheme,
  severityColor,
  severityBgColor,
  severityLabel,
  severityIcon,
  isColorEnabled,
  stripAnsi,
  applyCardColors,
  formatColoredSeverityTag,
  colorizeMatrixText,
  type RenderedCard,
} from '../src/render/color-formatter.js';

// ===================================================================
// 颜色方案
// ===================================================================

describe('颜色方案 - getColorScheme', () => {
  const scheme = getColorScheme();

  it('应返回所有严重性颜色函数', () => {
    // 验证每个颜色属性都是 chalk.Chalk（即可调用的函数）
    expect(typeof scheme.critical).toBe('function');
    expect(typeof scheme.major).toBe('function');
    expect(typeof scheme.minor).toBe('function');
    expect(typeof scheme.info).toBe('function');
  });

  it('应返回所有状态颜色函数', () => {
    expect(typeof scheme.ok).toBe('function');
    expect(typeof scheme.warn).toBe('function');
    expect(typeof scheme.fail).toBe('function');
  });

  it('应返回所有文本颜色函数', () => {
    expect(typeof scheme.title).toBe('function');
    expect(typeof scheme.heading).toBe('function');
    expect(typeof scheme.label).toBe('function');
    expect(typeof scheme.hint).toBe('function');
    expect(typeof scheme.muted).toBe('function');
  });

  it('应返回所有背景色函数', () => {
    expect(typeof scheme.bgCritical).toBe('function');
    expect(typeof scheme.bgMajor).toBe('function');
    expect(typeof scheme.bgOk).toBe('function');
    expect(typeof scheme.bgInfo).toBe('function');
  });

  it('严重性颜色应产生正确的 ANSI 码', () => {
    const testStr = 'test';
    expect(scheme.critical(testStr)).toBe(chalk.red(testStr));
    expect(scheme.major(testStr)).toBe(chalk.yellow(testStr));
    expect(scheme.minor(testStr)).toBe(chalk.yellow(testStr));
    expect(scheme.info(testStr)).toBe(chalk.blue(testStr));
  });
});

// ===================================================================
// severityColor / severityBgColor
// ===================================================================

describe('severityColor', () => {
  it('critical 应为红色', () => {
    expect(severityColor('critical')('test')).toBe(chalk.red('test'));
  });

  it('major 应为黄色', () => {
    expect(severityColor('major')('test')).toBe(chalk.yellow('test'));
  });

  it('minor 应为黄色', () => {
    expect(severityColor('minor')('test')).toBe(chalk.yellow('test'));
  });

  it('info 应为蓝色', () => {
    expect(severityColor('info')('test')).toBe(chalk.blue('test'));
  });
});

describe('severityBgColor', () => {
  it('critical 应为红底白字', () => {
    expect(severityBgColor('critical')('test')).toBe(chalk.bgRed.white('test'));
  });

  it('major 应为黄底黑字', () => {
    expect(severityBgColor('major')('test')).toBe(chalk.bgYellow.black('test'));
  });

  it('info 应为蓝底白字', () => {
    expect(severityBgColor('info')('test')).toBe(chalk.bgBlue.white('test'));
  });
});

// ===================================================================
// severityLabel
// ===================================================================

describe('severityLabel', () => {
  it('应返回正确的中文标签', () => {
    expect(severityLabel('critical')).toBe('严重');
    expect(severityLabel('major')).toBe('一般');
    expect(severityLabel('minor')).toBe('轻微');
    expect(severityLabel('info')).toBe('提示');
  });
});

// ===================================================================
// severityIcon
// ===================================================================

describe('severityIcon', () => {
  it('critical 应返回红色的 ✗', () => {
    expect(severityIcon('critical')).toBe(chalk.red('✗'));
  });

  it('major 应返回黄色的 △', () => {
    expect(severityIcon('major')).toBe(chalk.yellow('△'));
  });

  it('minor 应返回黄色的 △', () => {
    expect(severityIcon('minor')).toBe(chalk.yellow('△'));
  });

  it('info 应返回蓝色的 ℹ', () => {
    expect(severityIcon('info')).toBe(chalk.blue('ℹ'));
  });
});

// ===================================================================
// isColorEnabled
// ===================================================================

describe('isColorEnabled', () => {
  it('应返回布尔值', () => {
    const result = isColorEnabled();
    expect(typeof result).toBe('boolean');
  });

  it('chalk.level > 0 时应为 true', () => {
    const originalLevel = chalk.level;
    chalk.level = 1;
    expect(isColorEnabled()).toBe(true);
    chalk.level = originalLevel;
  });

  it('chalk.level === 0 时应为 false', () => {
    const originalLevel = chalk.level;
    chalk.level = 0;
    expect(isColorEnabled()).toBe(false);
    chalk.level = originalLevel;
  });
});

// ===================================================================
// stripAnsi
// ===================================================================

describe('stripAnsi', () => {
  it('应去除简单的 ANSI 颜色码', () => {
    const colored = chalk.red('test');
    const stripped = stripAnsi(colored);
    expect(stripped).toBe('test');
  });

  it('应去除复合 ANSI 码', () => {
    const colored = chalk.bold.bgRed.white('test');
    const stripped = stripAnsi(colored);
    expect(stripped).toBe('test');
  });

  it('无 ANSI 码的字符串应保持不变', () => {
    expect(stripAnsi('hello world')).toBe('hello world');
  });

  it('应去除多个 ANSI 码', () => {
    const mixed = `${chalk.red('red')} ${chalk.green('green')}`;
    const stripped = stripAnsi(mixed);
    expect(stripped).toBe('red green');
  });

  it('空字符串应返回空字符串', () => {
    expect(stripAnsi('')).toBe('');
  });
});

// ===================================================================
// applyCardColors
// ===================================================================

describe('applyCardColors', () => {
  function makeCard(severity?: 'critical' | 'major' | 'minor' | 'info'): RenderedCard {
    return {
      lines: [
        '┌───────────────────────────────────────────────────┐',
        '│  线索卡 #1 — 目录状态                              │',
        '├───────────────────────────────────────────────────┤',
        '│  药品名称: 测试药品                                │',
        '├───────────────────────────────────────────────────┤',
        '│  断点详情                                          │',
        '└───────────────────────────────────────────────────┘',
      ],
      metadata: {
        title: '线索卡 #1 — 目录状态',
        severity,
        drugCode: 'GTY001001',
        breakpointCount: severity === 'critical' ? 2 : 0,
      },
    };
  }

  it('无严重性时应原样输出（不加边框色）', () => {
    const card = makeCard();
    const result = applyCardColors(card);
    expect(result).toBe(card.lines.join('\n'));
  });

  it('info 严重性时应原样输出', () => {
    const card = makeCard('info');
    const result = applyCardColors(card);
    expect(result).toBe(card.lines.join('\n'));
  });

  it('critical 严重性时应给边框加红色', () => {
    const card = makeCard('critical');
    const result = applyCardColors(card);

    // 顶边框应为红色
    const topLine = result.split('\n')[0];
    expect(topLine).toBe(chalk.red(card.lines[0]));

    // 底边框应为红色
    const lines = result.split('\n');
    const lastLine = lines[lines.length - 1];
    expect(lastLine).toBe(chalk.red(card.lines[card.lines.length - 1]));

    // 分隔线应为红色
    expect(result).toContain(chalk.red('├'));
  });

  it('major 严重性时应给边框加黄色', () => {
    const card = makeCard('major');
    const result = applyCardColors(card);
    const lines = result.split('\n');

    expect(lines[0]).toBe(chalk.yellow(card.lines[0]));
    expect(lines[lines.length - 1]).toBe(chalk.yellow(card.lines[card.lines.length - 1]));
  });

  it('空行数组应返回空字符串', () => {
    const card: RenderedCard = {
      lines: [],
      metadata: { title: 'empty', severity: 'critical' },
    };
    expect(applyCardColors(card)).toBe('');
  });

  it('不含边框的线条保持不变', () => {
    const card: RenderedCard = {
      lines: ['Just a plain line', 'Another line'],
      metadata: { title: 'plain', severity: 'critical' },
    };
    const result = applyCardColors(card);
    expect(result).toBe('Just a plain line\nAnother line');
  });
});

// ===================================================================
// formatColoredSeverityTag
// ===================================================================

describe('formatColoredSeverityTag', () => {
  it('critical 应返回红底白字标签', () => {
    const tag = formatColoredSeverityTag('critical');
    expect(tag).toContain(chalk.bgRed.white(' 严重 '));
  });

  it('major 应返回黄底黑字标签', () => {
    const tag = formatColoredSeverityTag('major');
    expect(tag).toContain(chalk.bgYellow.black(' 一般 '));
  });

  it('minor 应返回黄底黑字标签', () => {
    const tag = formatColoredSeverityTag('minor');
    expect(tag).toContain(chalk.bgYellow.black(' 轻微 '));
  });

  it('info 应返回蓝底白字标签', () => {
    const tag = formatColoredSeverityTag('info');
    expect(tag).toContain(chalk.bgBlue.white(' 提示 '));
  });
});

// ===================================================================
// colorizeMatrixText
// ===================================================================

describe('colorizeMatrixText', () => {
  const sampleMatrix = [
    '┌─ 责任科室矩阵 ───────────────────────────────────────────┐',
    '│ 医保办（2 个断点）[严重]                                 │',
    '│   [严重] 药品未在目录中                                  │',
    '│   [一般] 未标注双通道                                   │',
    '│   → 建议：                                               │',
    '│     · 核实编码                                           │',
    '├──────────────────────────────────────────────────────────┤',
    '│ 药剂科（1 个断点）[紧急]                                 │',
    '│   [紧急] 库存不足                                        │',
    '│   → 建议：                                               │',
    '│     · 启动补货                                           │',
    '└──────────────────────────────────────────────────────────┘',
  ].join('\n');

  it('应替换 [严重] 为红底白字标签', () => {
    const result = colorizeMatrixText(sampleMatrix);
    expect(result).toContain(chalk.bgRed.white(' 严重 '));
  });

  it('应替换 [一般] 为黄底黑字标签', () => {
    const result = colorizeMatrixText(sampleMatrix);
    expect(result).toContain(chalk.bgYellow.black(' 一般 '));
  });

  it('应替换 [紧急] 为红底白字标签', () => {
    const result = colorizeMatrixText(sampleMatrix);
    expect(result).toContain(chalk.bgRed.white(' 紧急 '));
  });

  it('应为科室名称加粗', () => {
    const result = colorizeMatrixText(sampleMatrix);
    expect(result).toContain(chalk.bold.white('医保办'));
    expect(result).toContain(chalk.bold.white('药剂科'));
  });

  it('应为 [→ 建议] 行着色', () => {
    const result = colorizeMatrixText(sampleMatrix);
    expect(result).toContain(chalk.cyan('→ 建议'));
  });

  it('无颜色时应只替换标签但无 ANSI 码', () => {
    const originalLevel = chalk.level;
    chalk.level = 0;
    const result = colorizeMatrixText(sampleMatrix);
    chalk.level = originalLevel;

    // 不应包含 ANSI 控制码
    expect(result).not.toContain('\x1B[');

    // 但替换仍然发生（标签被替换掉括号）
    expect(result).not.toContain('[严重]');
    expect(result).not.toContain('[一般]');
    expect(result).toContain('医保办');
    expect(result).toContain('药品未在目录中');
  });

  it('颜色禁用时内容完整保留', () => {
    const originalLevel = chalk.level;
    chalk.level = 0;
    const result = colorizeMatrixText(sampleMatrix);
    chalk.level = originalLevel;

    // 内容完整保留
    expect(result).toContain('医保办');
    expect(result).toContain('药品未在目录中');
    expect(result).toContain('库存不足');
    expect(result).toContain('责任科室矩阵');
  });
});

// ===================================================================
// 集成 - 与 renderCard 配合使用
// ===================================================================

describe('与 renderCard 集成', () => {
  it('applyCardColors 不应抛出异常', () => {
    const card: RenderedCard = {
      lines: ['┌─────────────────────┐', '│  test               │', '└─────────────────────┘'],
      metadata: { title: 'test', severity: 'critical' },
    };
    expect(() => applyCardColors(card)).not.toThrow();
  });

  it('stripAnsi + applyCardColors 应得到无颜色文本', () => {
    const card: RenderedCard = {
      lines: ['┌─────┐', '│ test │', '└─────┘'],
      metadata: { title: 'test', severity: 'critical' },
    };
    const colored = applyCardColors(card);
    const stripped = stripAnsi(colored);
    expect(stripped).not.toContain('\x1B[');
    expect(stripped).toContain('┌');
    expect(stripped).toContain('test');
  });
});
