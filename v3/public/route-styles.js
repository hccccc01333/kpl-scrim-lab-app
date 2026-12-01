/* Keep page-only styles at their original cascade position and load them once. */
const loaded = new WeakMap();

export function ensureRouteStyles(route) {
  const pending = [];
  for (const template of document.querySelectorAll('template[data-route-styles]')) {
    const active = template.dataset.routeStyles.split(' ').includes(route);
    const existing = loaded.get(template);
    if (existing) existing.link.disabled = !active;
    if (!active) continue;
    if (!loaded.has(template)) {
      const link = template.content.querySelector('link').cloneNode(true);
      const task = new Promise((resolve) => {
        const timer = setTimeout(resolve, 5000);
        const finish = () => { clearTimeout(timer); resolve(); };
        link.addEventListener('load', finish, { once: true });
        link.addEventListener('error', () => {
          loaded.delete(template);
          link.remove();
          finish();
        }, { once: true });
        template.after(link);
      });
      loaded.set(template, { link, task });
    }
    pending.push(loaded.get(template).task);
  }
  return Promise.all(pending);
}
