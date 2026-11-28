// Touchscreens have no hover, so the project images (and the experience
// logos) never showed their full color on a phone. Reveal each one while
// it is on screen instead. Mouse and trackpad users keep the hover effect.
(() => {
  if (!window.matchMedia || !matchMedia('(hover: none)').matches) return;
  if (!('IntersectionObserver' in window) || typeof PointerEvent !== 'function') return;

  const hosts = document.querySelectorAll(
    '#projects [data-dither-hover-host], #experience [data-dither-hover-host]'
  );
  if (!hosts.length) return;
  hosts.forEach((h) => h.setAttribute('data-touch-reveal', ''));

  // Lifting a finger off a card fires pointerleave, which would end the
  // reveal straight away; keep it until the card scrolls out of view.
  window.addEventListener(
    'pointerleave',
    (e) => {
      if (e.pointerType !== 'touch') return;
      const t = e.target;
      if (t instanceof Element && t.closest('[data-touch-reveal]')) e.stopImmediatePropagation();
    },
    true
  );

  const send = (host, type) => host.dispatchEvent(new PointerEvent(type));
  const hostOf = new Map();
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const host = hostOf.get(entry.target);
        if (host) send(host, entry.isIntersecting ? 'pointerenter' : 'pointerleave');
      }
    },
    { threshold: 0.6 }
  );
  hosts.forEach((host) => {
    const target = host.querySelector('canvas[data-dither-canvas]') || host;
    hostOf.set(target, host);
    io.observe(target);
  });
})();
