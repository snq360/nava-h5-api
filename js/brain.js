/* Offline rule engine: local answers, language detection, memory note, suggestions, abortable chunks.
   It does not fetch the web, execute code, or invent live facts. */
(function () {
  'use strict';
  window.NOVA = window.NOVA || {};

  function detectLang(text) {
    return /[一-鿿]/.test(String(text || '')) ? 'zh' : 'en';
  }

  const SUGGESTIONS_ZH = ['介绍一下你的能力', '怎么调试一段报错代码', '帮我整理一段笔记'];
  const SUGGESTIONS_EN = ['What can you do?', 'How do I debug an error?', 'Summarize this note for me'];

  function localReply(input, lang) {
    if (!input) return lang === 'zh' ? '请输入消息内容。' : 'Please type a message.';
    if (/你好|您好|hi|hello|hey/i.test(input)) {
      return lang === 'zh'
        ? '你好，我是本地离线对话助手。我可以处理日常问答、摘要草稿、翻译框架与代码排查思路；联网检索与实时资讯需要远程模型，当前本地规则无法提供。'
        : 'Hello, I am an offline assistant. I handle chat, summary drafts, translation frames and debugging hints; web search and live news are unavailable locally.';
    }
    if (/error|bug|debug|报错|异常|堆栈|stack|throw|代码/i.test(input)) {
      return lang === 'zh'
        ? '代码排查思路：1) 给出最小复现步骤；2) 记录完整报错信息与堆栈；3) 确认依赖版本与运行环境；4) 先隔离可疑函数逐步缩小范围。本地引擎只提供思路，不执行代码。'
        : 'Debugging steps: provide a minimal reproduction, capture the full error and stack, confirm dependency versions and runtime, then isolate the failing function. The local engine gives hints only; it does not run code.';
    }
    if (/summary|摘要|总结|笔记/i.test(input)) {
      return lang === 'zh'
        ? '摘要助手会把输入整理成要点列表；请在消息中提供需要提炼的文本。'
        : 'The summary agent turns text into bullet points; paste the material you want condensed.';
    }
    return lang === 'zh'
      ? '本地离线引擎已收到消息。当前回答基于内置规则，不联网检索、不编造实时资讯；若需要联网模型回答，可在远程服务可用时切换。'
      : 'The offline engine received your message. Replies are rule-based: no web search, no invented live facts; remote model answers require the upstream service to be available.';
  }

  async function reply(options) {
    const opts = options || {};
    const input = String(opts.text || '').trim();
    const history = opts.history || [];
    const memory = opts.memory || {};
    const signal = opts.signal || { aborted: false };
    const onChunk = opts.onChunk || function () {};

    if (signal.aborted) throw Object.assign(new Error('canceled'), { aborted: true });

    const lang = detectLang(input);
    const nameMatch = input.match(/(?:我叫|名字是|姓名是)\s*([^\s，。,.]+)/);
    if (nameMatch) memory.name = nameMatch[1];

    let body = localReply(input, lang);
    if (history.length && !input) {
      const lastUser = history.filter((m) => m.role === 'user').slice(-1)[0];
      if (lastUser) body += '（承接上一条：' + lastUser.content.slice(0, 24) + '…）';
    }

    const chunks = body.match(/.{1,12}/g) || [body];
    for (const chunk of chunks) {
      if (signal.aborted) throw Object.assign(new Error('canceled'), { aborted: true });
      onChunk(chunk);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    return { text: body, lang, suggestions: lang === 'zh' ? SUGGESTIONS_ZH : SUGGESTIONS_EN, source: 'local' };
  }

  window.NOVA.brain = { reply, detectLang };
})();
