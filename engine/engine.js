(() => {
  'use strict';

  const slides = Array.from(document.querySelectorAll('.slide'));
  if (!slides.length) return;

  const total = slides.length;
  const ids = slides.map((slide) => slide.id);
  const pad = (value) => String(value).padStart(2, '0');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const railLinks = Array.from(document.querySelectorAll('.rail a'));
  const topNum = document.getElementById('topbar-num');
  const topTitle = document.getElementById('topbar-title');
  const progressBar = document.getElementById('progress-bar');
  const prevButton = document.getElementById('deck-prev');
  const nextButton = document.getElementById('deck-next');
  const deckPos = document.getElementById('deck-pos');
  const toc = document.getElementById('toc');
  const tocOpen = document.getElementById('toc-open');
  const fsButton = document.getElementById('fs-toggle');
  let current = -1;
  let scrollTarget = null;
  let scrollEndTimer = 0;
  let scrollTicking = false;

  const clamp = (index) => Math.max(0, Math.min(total - 1, index));

  function setCurrent(index) {
    index = clamp(index);
    if (index === current) return;
    current = index;

    const label = `${pad(index + 1)} / ${pad(total)}`;
    if (topNum) topNum.textContent = label;
    if (deckPos) deckPos.textContent = label;
    if (topTitle) topTitle.textContent = slides[index].dataset.title || '';
    if (progressBar) progressBar.style.transform = `scaleX(${(index + 1) / total})`;

    railLinks.forEach((link, linkIndex) => {
      if (linkIndex === index) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    });

    if (toc) {
      toc.querySelectorAll('.toc__list a').forEach((link) => {
        const target = ids.indexOf((link.getAttribute('href') || '').slice(1));
        if (target === index) link.setAttribute('aria-current', 'step');
        else link.removeAttribute('aria-current');
      });
    }

    if (prevButton) prevButton.disabled = index === 0;
    if (nextButton) nextButton.disabled = index === total - 1;

    if (location.hash !== `#${slides[index].id}`) {
      history.replaceState(null, '', `#${slides[index].id}`);
    }
  }

  function indexFromViewport() {
    const marker = window.innerHeight * 0.36;
    let index = 0;
    for (let i = 0; i < slides.length; i += 1) {
      if (slides[i].getBoundingClientRect().top <= marker) index = i;
      else break;
    }
    return index;
  }

  function finishJump() {
    if (scrollTarget === null) return;
    scrollTarget = null;
    window.clearTimeout(scrollEndTimer);
    setCurrent(indexFromViewport());
  }

  function goTo(index, instant = false) {
    const from = current;
    index = clamp(Number.isFinite(index) ? index : 0);
    setCurrent(index);
    scrollTarget = index;
    window.clearTimeout(scrollEndTimer);

    // One-step navigation glides; Home, End and long contents jumps land at once.
    const smooth = !instant && !reducedMotion.matches && Math.abs(index - from) <= 1;
    const root = document.documentElement;
    const previousBehavior = root.style.scrollBehavior;

    // Behavior "auto" still follows CSS scroll-behavior. For initial deep links we
    // need an actual jump, or the scroll observer would rewrite the hash mid-flight.
    if (!smooth) root.style.scrollBehavior = 'auto';

    slides[index].scrollIntoView({
      behavior: smooth ? 'smooth' : 'auto',
      block: 'start',
    });

    if (!smooth) {
      root.style.scrollBehavior = previousBehavior;
      finishJump();
      return;
    }

    // scrollend is not available everywhere. The timeout also covers interrupted jumps.
    scrollEndTimer = window.setTimeout(finishJump, 1800);
  }

  function updateFromScroll() {
    scrollTicking = false;
    if (scrollTarget !== null) return;
    setCurrent(indexFromViewport());
  }

  window.addEventListener('scroll', () => {
    if (scrollTicking) return;
    scrollTicking = true;
    window.requestAnimationFrame(updateFromScroll);
  }, { passive: true });

  window.addEventListener('scrollend', finishJump, { passive: true });
  window.addEventListener('resize', updateFromScroll, { passive: true });
  window.addEventListener('hashchange', () => {
    const index = ids.indexOf(location.hash.slice(1));
    if (index >= 0 && index !== current) goTo(index);
  });

  if (prevButton) prevButton.addEventListener('click', () => goTo(current - 1));
  if (nextButton) nextButton.addEventListener('click', () => goTo(current + 1));

  railLinks.forEach((link, index) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      goTo(index);
    });
  });

  // Table of contents ------------------------------------------------------
  if (toc && tocOpen && typeof toc.showModal === 'function') {
    const setDialogState = () => {
      document.documentElement.classList.toggle('dialog-open', toc.open);
    };

    tocOpen.addEventListener('click', () => {
      toc.showModal();
      setDialogState();
    });

    toc.addEventListener('close', setDialogState);

    const closeButton = toc.querySelector('[data-toc-close]');
    if (closeButton) closeButton.addEventListener('click', () => toc.close());

    toc.addEventListener('click', (event) => {
      if (event.target === toc) toc.close();
    });

    toc.querySelectorAll('.toc__list a').forEach((link) => {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        const index = ids.indexOf((link.getAttribute('href') || '').slice(1));
        toc.close();
        if (index >= 0) goTo(index);
      });
    });
  }

  // Full screen ------------------------------------------------------------
  function syncFullscreenButton() {
    if (!fsButton) return;
    const active = Boolean(document.fullscreenElement);
    fsButton.setAttribute('aria-label', active ? 'Выйти из полноэкранного режима' : 'Открыть во весь экран');
    const label = fsButton.querySelector('span');
    if (label) label.textContent = active ? 'Выйти из полного экрана' : 'Во весь экран';
    fsButton.setAttribute('aria-pressed', String(active));
  }

  if (fsButton) {
    fsButton.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch (error) {
        console.warn('Fullscreen is unavailable:', error);
      }
    });
    document.addEventListener('fullscreenchange', syncFullscreenButton);
    syncFullscreenButton();
  }

  // Keyboard navigation ----------------------------------------------------
  window.addEventListener('keydown', (event) => {
    if (toc && toc.open) return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;

    const target = event.target instanceof Element ? event.target : null;
    const interactive = target && target.closest('input, textarea, select, button, a, summary, [contenteditable="true"]');
    const editing = target && target.closest('input, textarea, select, [contenteditable="true"]');

    if (event.key === 'Tab' || editing) return;

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft':
      case 'ArrowUp':
      case 'ArrowDown':
      case 'PageDown':
      case 'PageUp':
        if (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'PageUp') {
          event.preventDefault();
          goTo(current - 1);
        } else {
          event.preventDefault();
          goTo(current + 1);
        }
        break;
      case 'Home':
        event.preventDefault();
        goTo(0);
        break;
      case 'End':
        event.preventDefault();
        goTo(total - 1);
        break;
      case ' ':
        if (interactive) return;
        event.preventDefault();
        goTo(current + 1);
        break;
      case 'f':
      case 'F':
        if (fsButton) {
          event.preventDefault();
          fsButton.click();
        }
        break;
      default:
        break;
    }
  });

  // Initial state ----------------------------------------------------------
  function initialize() {
    const hashIndex = ids.indexOf(location.hash.slice(1));
    if (hashIndex >= 0) {
      goTo(hashIndex, true);
    } else {
      setCurrent(indexFromViewport());
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (scrollTarget === null) setCurrent(indexFromViewport());
    });
  }
})();
