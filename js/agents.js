/* Built-in agent registry and local text formatters. No shell, file access or credentials. */
(function () {
  'use strict';
  window.NOVA = window.NOVA || {};

  const STATUS = ['available', 'limited'];

  const AGENTS = [
    {
      id: 'general',
      label: '通用对话',
      mode: 'chat',
      status: 'available',
      prompt: '保持自然的多轮对话，参考上下文回答，语言跟随用户。'
    },
    {
      id: 'summary',
      label: '摘要助手',
      mode: 'summarize',
      status: 'available',
      prompt: '把输入整理成要点列表，保留关键结论，去掉重复表述。'
    },
    {
      id: 'translate',
      label: '翻译助手',
      mode: 'translate',
      status: 'limited',
      prompt: '提供翻译框架与对照思路；译文准确性需远程模型或人工核对。'
    },
    {
      id: 'code',
      label: '代码助手',
      mode: 'code',
      status: 'available',
      prompt: '拆解报错与排查方向，给出最小复现思路；不执行代码。'
    },
    {
      id: 'selfcheck',
      label: '系统自检',
      mode: 'inspect',
      status: 'available',
      prompt: '只运行预定义状态检查：SDK、存储、额度、服务与脚本加载。'
    },
    {
      id: 'prompt',
      label: '提示词辅助',
      mode: 'prompt',
      status: 'available',
      prompt: '按角色、目标、背景、约束、输出格式生成结构化提示词草稿。'
    }
  ];

  const DEFAULT_ID = 'general';

  function list() {
    return AGENTS.map((a) => ({ ...a }));
  }

  function get(id) {
    const found = AGENTS.find((a) => a.id === id);
    return found ? { ...found } : { ...AGENTS.find((a) => a.id === DEFAULT_ID) };
  }

  function formatSummary(text) {
    const lines = String(text || '')
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const bullets = lines.length ? lines.map((l) => '- ' + l) : ['- （暂无要点可提炼）'];
    return '## 内容摘要\n' + bullets.join('\n');
  }

  function formatPromptDraft(topic) {
    const t = String(topic || '未命名任务').trim();
    return [
      '## 角色',
      '你是一名协助完成「' + t + '」的助手。',
      '## 任务目标',
      '围绕「' + t + '」给出清晰、可执行的结果。',
      '## 背景信息',
      '在此补充输入材料、对象与上下文。',
      '## 约束条件',
      '不编造未提供的事实；不确定处明确标注；保持输出简洁。',
      '## 输出格式',
      '分小节列出结论、步骤与注意事项。'
    ].join('\n');
  }

  function translateFrame(text) {
    return '## 翻译辅助框架\n- 原文：' + String(text || '').trim() + '\n- 译文需在远程模型或人工核对后定稿；本地引擎不提供联网检索。\n- 边界：本地规则仅整理对照思路，不保证术语与语气准确。';
  }

  window.NOVA.agents = {
    STATUS,
    DEFAULT_ID,
    list,
    get,
    formatSummary,
    formatPromptDraft,
    translateFrame
  };
})();
