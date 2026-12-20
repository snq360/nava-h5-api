/* Pure quota and coin rules. No DOM, no network, no input mutation. */
(function () {
  'use strict';
  window.NOVA = window.NOVA || {};

  function todayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function freshQuota(dailyFree) {
    return { date: todayKey(), used: 0, bonus: 0 };
  }

  function normalizeQuota(q, dailyFree) {
    const out = q && typeof q === 'object' ? { ...q } : freshQuota(dailyFree);
    if (out.date !== todayKey()) out.used = 0;
    out.date = todayKey();
    out.used = Math.max(0, Number(out.used) || 0);
    out.bonus = Math.max(0, Number(out.bonus) || 0);
    return out;
  }

  function remaining(quota, dailyFree) {
    const q = normalizeQuota(quota, dailyFree);
    return Math.max(0, dailyFree - q.used) + q.bonus;
  }

  function consume(quota, dailyFree) {
    const q = normalizeQuota(quota, dailyFree);
    const free = Math.max(0, dailyFree - q.used);
    if (free > 0) q.used += 1;
    else if (q.bonus > 0) q.bonus -= 1;
    else return { ok: false, quota: q };
    return { ok: true, quota: q };
  }

  function applyAdReward(quota, wallet, cfg) {
    const q = normalizeQuota(quota, cfg.dailyFree);
    const w = wallet && typeof wallet === 'object' ? { ...wallet } : { coins: 0 };
    w.coins = Math.max(0, Number(w.coins) || 0);
    q.bonus += cfg.bonusPerAd;
    w.coins += cfg.coinsPerAd;
    return { quota: q, wallet: w };
  }

  function exchangeForMessages(quota, wallet, cfg) {
    const q = normalizeQuota(quota, cfg.dailyFree);
    const w = wallet && typeof wallet === 'object' ? { ...wallet } : { coins: 0 };
    w.coins = Math.max(0, Number(w.coins) || 0);
    if (w.coins < cfg.coinsPerExchange) return { ok: false, quota: q, wallet: w };
    w.coins -= cfg.coinsPerExchange;
    q.bonus += cfg.messagesPerExchange;
    return { ok: true, quota: q, wallet: w };
  }

  window.NOVA.rules = {
    todayKey,
    freshQuota,
    normalizeQuota,
    remaining,
    consume,
    applyAdReward,
    exchangeForMessages
  };
})();
