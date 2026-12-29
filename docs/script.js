(() => {
  const header = document.getElementById('site-header');
  const menuToggle = document.querySelector('.menu-toggle');
  const menuLinks = document.querySelectorAll('#site-nav a');

  const onScroll = () => {
    if (header) header.classList.toggle('scrolled', window.scrollY > 14);
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  const closeMenu = () => {
    if (!header || !menuToggle) return;
    header.classList.remove('menu-open');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', '打开导航');
  };

  if (header && menuToggle) {
    menuToggle.addEventListener('click', () => {
      const open = header.classList.toggle('menu-open');
      menuToggle.setAttribute('aria-expanded', String(open));
      menuToggle.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
    });

    menuLinks.forEach((link) => link.addEventListener('click', closeMenu));

    document.addEventListener('click', (event) => {
      if (header.classList.contains('menu-open') && !header.contains(event.target)) closeMenu();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMenu();
    });
  }

  // 滚动时轻轻出现；JS 失效时内容仍然可见（.reveal 只在 .js 下隐藏）。
  const revealItems = Array.from(document.querySelectorAll('.reveal'));
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!('IntersectionObserver' in window) || reduceMotion) {
    revealItems.forEach((el) => el.classList.add('in'));
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.08 },
    );
    revealItems.forEach((el) => observer.observe(el));
  }

  // 截图放大。
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = lightbox ? lightbox.querySelector('img') : null;
  const lightboxCaption = lightbox ? lightbox.querySelector('figcaption') : null;

  if (lightbox && lightboxImg) {
    const closeLightbox = lightbox.querySelector('.lightbox-close');
    if (closeLightbox) closeLightbox.addEventListener('click', () => lightbox.close());

    lightbox.addEventListener('click', (event) => {
      if (event.target === lightbox) lightbox.close();
    });

    document.querySelectorAll('[data-zoom]').forEach((button) => {
      button.addEventListener('click', () => {
        const source = button.getAttribute('data-zoom');
        if (!source) return;
        lightboxImg.src = source;
        const inner = button.querySelector('img');
        lightboxImg.alt = inner ? inner.alt : '';
        if (lightboxCaption) lightboxCaption.textContent = button.getAttribute('data-caption') || '';
        if (typeof lightbox.showModal === 'function') lightbox.showModal();
        else window.open(source, '_blank', 'noopener');
      });
    });
  }

  // 复制 SHA-256；file:// 或浏览器关闭剪贴板接口时退回 textarea。
  const copyButton = document.querySelector('[data-copy-hash]');
  const hashCode = document.querySelector('.sha code');

  const fallbackCopy = (text) => {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  };

  if (copyButton && hashCode) {
    let resetTimer = 0;
    copyButton.addEventListener('click', async () => {
      const text = hashCode.textContent.trim();
      if (!text) return;
      let ok = false;
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = fallbackCopy(text);
      }
      window.clearTimeout(resetTimer);
      if (!ok) {
        // file:// 下部分浏览器不给剪贴板接口；至少把哈希选中，用户直接 Ctrl+C 即可。
        try {
          const range = document.createRange();
          range.selectNodeContents(hashCode);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        } catch {
          /* 选区失败时仍然只显示提示 */
        }
      }
      copyButton.textContent = ok ? '已复制' : '已选中';
      copyButton.title = ok ? '' : '已选中，按 Ctrl+C 复制';
      resetTimer = window.setTimeout(() => {
        copyButton.textContent = '复制';
        copyButton.title = '';
      }, 1800);
    });
  }

  // 一次只展开一个问题；保留第一个默认展开。
  const faqDetails = Array.from(document.querySelectorAll('.faq details'));
  faqDetails.forEach((detail) => {
    detail.addEventListener('toggle', () => {
      if (!detail.open) return;
      faqDetails.forEach((other) => {
        if (other !== detail) other.open = false;
      });
    });
  });
})();
