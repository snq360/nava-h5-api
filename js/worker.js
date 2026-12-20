/* Background text Worker: offline formatting only. No DOM, no storage, no network.
   Protocol: incoming { reqId, type, payload }; outgoing { reqId, ok, result | error }. */
self.onmessage = function (event) {
  const msg = event.data || {};
  const reqId = msg.reqId;
  try {
    let result = '';
    if (msg.type === 'summary') {
      const lines = String(msg.payload || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
      result = '## 内容摘要\n' + (lines.length ? lines.map((l) => '- ' + l).join('\n') : '- （暂无要点可提炼）');
    } else if (msg.type === 'prompt') {
      const t = String(msg.payload || '未命名任务').trim();
      result = [
        '## 角色', '你是一名协助完成「' + t + '」的助手。',
        '## 任务目标', '围绕「' + t + '」给出清晰、可执行的结果。',
        '## 背景信息', '在此补充输入材料、对象与上下文。',
        '## 约束条件', '不编造未提供的事实；不确定处明确标注。',
        '## 输出格式', '分小节列出结论、步骤与注意事项。'
      ].join('\n');
    } else if (msg.type === 'translate') {
      result = '## 翻译辅助框架\n- 原文：' + String(msg.payload || '').trim() + '\n- 译文需远程模型或人工核对；本地引擎不联网检索。';
    } else {
      throw new Error('Unknown worker job type: ' + msg.type);
    }
    self.postMessage({ reqId, ok: true, result });
  } catch (e) {
    self.postMessage({ reqId, ok: false, error: e && e.message ? e.message : String(e) });
  }
};
