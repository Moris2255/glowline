'use strict';
// Bedienelemente (Design: style.css, Block "Bedienelemente"):
// - Umschalter (Segmente): ein Zeiger gleitet unter die gewaehlte Option – auch wenn die App den Umschalter neu zeichnet
// - Schieberegler: die Spur ist bis zum Knopf gefuellt (--wert)
(() => {
  const SEG = '.chat-modi, .kette-modi, .s-formate, .anzahl-knoepfe, #p-tabs';
  const letzte = new Map(); // Umschalter -> letzte Zeigerstelle, damit er nach dem Neuzeichnen von dort weitergleitet
  const schluessel = (box) => box.id || (box.className.replace(/\bseg-\w+/g, '').trim() + '|' + ((box.parentElement && (box.parentElement.id || box.parentElement.className)) || ''));
  const gleich = (a, b) => a && b && a.x === b.x && a.y === b.y && a.b === b.b && a.h === b.h;
  const setze = (box, p) => {
    box.style.setProperty('--zx', p.x + 'px'); box.style.setProperty('--zy', p.y + 'px');
    box.style.setProperty('--zb', p.b + 'px'); box.style.setProperty('--zh', p.h + 'px');
  };

  function segmente() {
    for (const box of document.querySelectorAll(SEG)) {
      if (!box.offsetParent) continue;
      const an = box.querySelector(':scope > button.an');
      if (!an) { box.classList.remove('seg-bereit'); box._zeiger = null; continue; }
      const p = { x: an.offsetLeft, y: an.offsetTop, b: an.offsetWidth, h: an.offsetHeight };
      if (gleich(box._zeiger, p)) continue;
      const k = schluessel(box);
      if (!box._zeiger) {
        // neuer (oder neu gezeichneter) Umschalter: erst ohne Bewegung an die alte Stelle, dann hingleiten
        const vorher = letzte.get(k);
        box.classList.add('seg-ohne');
        setze(box, vorher || p);
        box.classList.add('seg-bereit');
        void box.offsetWidth;
        box.classList.remove('seg-ohne');
        if (vorher && !gleich(vorher, p)) setze(box, p);
      } else { setze(box, p); box.classList.add('seg-bereit'); } // auch wenn er beim Laden der Schriften noch versteckt war
      box._zeiger = p;
      letzte.set(k, p);
    }
  }

  const fuelle = (r) => {
    const min = r.min === '' ? 0 : +r.min, max = r.max === '' ? 100 : +r.max;
    const w = Math.max(0, Math.min(100, ((+r.value - min) / ((max - min) || 1)) * 100));
    if (r._wert === w) return;
    r._wert = w;
    r.style.setProperty('--wert', w + '%');
    r.style.setProperty('--wf', String(w / 100)); // Modern: Füllung endet genau in der Knopfmitte
  };
  const regler = () => { for (const r of document.querySelectorAll('input[type=range]')) fuelle(r); };
  document.addEventListener('input', (e) => { if (e.target && e.target.type === 'range') fuelle(e.target); }, true);

  let geplant = false;
  const plane = () => {
    if (geplant) return;
    geplant = true;
    requestAnimationFrame(() => { geplant = false; segmente(); regler(); });
  };
  new MutationObserver(plane).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', plane);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const b of document.querySelectorAll(SEG)) b._zeiger = { x: -1 }; plane(); });
  window.bedienAuffrischen = plane;
  plane();
})();
