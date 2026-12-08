/** A full or blocked browser storage must never crash the app, and must never fail silently. */
let warned = false;

export function guardStorage() {
  const original = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    try {
      original.call(this, key, value);
    } catch (e) {
      console.error('Could not save', key, e);
      if (warned) return;
      warned = true;
      const bar = document.createElement('div');
      bar.setAttribute('role', 'alert');
      bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;padding:14px;border-radius:14px;background:#7f1d1d;color:#fff;font:700 13px system-ui';
      bar.textContent = 'This browser cannot save your data (storage is full or blocked). Export a backup from Settings before closing this tab.';
      document.body.appendChild(bar);
    }
  };
}
