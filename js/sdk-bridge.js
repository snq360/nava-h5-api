/* Builda SDK bridge: runtime handshake, privateKV with localStorage fallback, rewarded ad
   outcome classification, and IAP capability probe only. No order or panel is constructed. */
(function () {
  'use strict';
  window.NOVA = window.NOVA || {};

  const cfg = window.NOVA_CONFIG;

  function host() {
    return window.Builda || null;
  }

  async function ready() {
    const b = host();
    if (!b || !b.runtime || !b.runtime.ready) return { host: false, ready: false };
    try {
      const res = await b.runtime.ready();
      return { host: true, ready: !!(res && res.ok && res.data && res.data.available) };
    } catch {
      return { host: true, ready: false };
    }
  }

  const kv = {
    async get(key) {
      const b = host();
      if (b && b.privateKV) {
        try {
          const res = await b.privateKV.get(key, { encoding: 'base64' });
          if (res && res.ok && res.data != null) return typeof res.data === 'string' ? res.data : null;
        } catch { /* fall back to local storage */ }
      }
      try {
        const v = localStorage.getItem(key);
        return v == null ? null : v;
      } catch { return null; }
    },
    async set(key, value) {
      const b = host();
      if (b && b.privateKV) {
        try { await b.privateKV.set(key, String(value), { encoding: 'base64' }); return true; } catch { /* fall through */ }
      }
      try { localStorage.setItem(key, String(value)); return true; } catch { return false; }
    }
  };

  function adSupported() {
    const b = host();
    return !!(b && b.ad && b.ad.showRewardAd);
  }

  async function showRewarded(posId, options) {
    const b = host();
    const timeoutMs = (options && options.timeoutMs) || cfg.adTimeoutMs;
    if (!adSupported()) return { outcome: 'unsupported', transId: '' };
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ outcome: 'timeout' }), timeoutMs);
    });
    try {
      const res = await Promise.race([b.ad.showRewardAd(posId, { timeoutMs }), timeout]);
      clearTimeout(timer);
      if (res && res.outcome === 'timeout') return res;
      if (res && res.ok) {
        const data = res.data || {};
        if (data.success) return { outcome: 'earned', transId: data.transId || '' };
        return { outcome: 'skipped', transId: '' };
      }
      const code = res && res.error && res.error.code;
      if (code === 'BUSY') return { outcome: 'busy', transId: '' };
      return { outcome: 'failed', transId: '' };
    } catch {
      clearTimeout(timer);
      return { outcome: 'failed', transId: '' };
    }
  }

  const iap = {
    supported: () => !!(host() && host().iap)
  };

  window.NOVA.sdk = {
    hostPresent: () => !!host(),
    ready,
    kv,
    ad: { supported: adSupported, showRewarded },
    iap
  };
})();
