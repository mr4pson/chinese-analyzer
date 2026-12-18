/**
 * Injected on-demand into the active tab (Avito, ZZAP, 1688, Taobao, Xianyu)
 * when the user clicks the extension icon. Returns structured capture payload.
 */
function extractPageMarketData() {
  const host = location.hostname.toLowerCase();
  const url = location.href;

  function detectSource() {
    if (host.includes('avito.ru')) return 'avito';
    if (host.includes('zzap.ru')) return 'zzap';
    if (host.includes('1688.com')) return '1688';
    if (host.includes('goofish.com') || host.includes('2.taobao.com')) return 'xianyu';
    if (host.includes('taobao.com') || host.includes('tmall.com')) return 'taobao';
    return null;
  }

  function parseNumber(text) {
    if (!text) return 0;
    const cleaned = String(text)
      .replace(/\u00A0/g, ' ')
      .replace(/[^\d.,]/g, '')
      .replace(/,(?=\d{1,2}$)/, '.')
      .replace(/,/g, '');
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : 0;
  }

  function extractOemFromText(text) {
    if (!text) return '';
    const upper = String(text).toUpperCase().trim();
    const patterns = [
      /\b\d{10}\b/,
      /\b[A-Z]\d{2}-\d{7}[A-Z]{0,2}\b/,
      /\b\d{9}[A-Z]{1,3}\b/,
      /\b[A-Z]{1,3}\d{2,4}-[A-Z0-9]{4,10}\b/,
      /\b\d{6,7}[A-Z]{2,4}\d{2}[A-Z0-9]?\b/, // Haval/GWM/Tank e.g. 3641100XKN01A, 4121100XST01A
    ];
    for (const p of patterns) {
      const m = upper.match(p);
      if (m) return m[0];
    }
    // Fallback for standalone OEM search query token
    if (/^[A-Z0-9][A-Z0-9-]{5,19}$/.test(upper) && /\d{4,}/.test(upper)) {
      return upper;
    }
    return '';
  }

  const source = detectSource();
  if (!source) {
    return {
      supported: false,
      host,
      pageUrl: url,
      error: 'Откройте выдачу или карточку на Авито, ZZAP, 1688, Taobao или Xianyu.',
    };
  }

  const isRu = source === 'avito' || source === 'zzap';
  const currency = isRu ? 'RUB' : 'CNY';
  const items = [];
  let query = '';
  let warning = '';
  let ignoredSimilarCount = 0;

  const sp = new URLSearchParams(location.search);
  query =
    sp.get('q') ||
    sp.get('keywords') ||
    sp.get('keyword') ||
    '';

  if (!query && location.hash) {
    const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
    query = hashParams.get('rawdata') || hashParams.get('partnumber') || '';
  }

  // --- 1. AVITO ---
  if (source === 'avito') {
    if (!query) {
      const inp = document.querySelector('input[data-marker="search-form/suggest/input"], input[type="search"]');
      if (inp && inp.value) query = inp.value.trim();
    }

    // Find boundary of "Похожие объявления рядом и в других городах" / recommendations
    // so we NEVER mix unrelated Mazda/Europe recommendations into exact OEM stats!
    let similarBoundary = document.querySelector('[data-marker="items-extra"]');
    if (!similarBoundary) {
      const headings = document.querySelectorAll('h2, h3, [data-marker*="header"], [data-marker*="title"], div');
      for (const el of headings) {
        if (el.children.length > 2) continue;
        const t = (el.textContent || '').trim();
        if (
          t.length >= 10 &&
          t.length <= 90 &&
          /^(похожие объявления|объявления в других городах|возможно, вам подойд|ничего не найдено)/i.test(t)
        ) {
          similarBoundary = el;
          break;
        }
      }
    }

    const cards = document.querySelectorAll('[data-marker="item"]');
    if (cards.length > 0) {
      cards.forEach((card) => {
        if (similarBoundary) {
          const isInsideExtra = similarBoundary.contains(card);
          const isAfterBoundary = Boolean(
            similarBoundary.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
          if (isInsideExtra || isAfterBoundary) {
            ignoredSimilarCount += 1;
            return;
          }
        }

        const titleEl = card.querySelector('[itemprop="name"], [data-marker="item-title"], h3');
        const priceMeta = card.querySelector('meta[itemprop="price"]');
        const priceEl = card.querySelector('[data-marker="item-price"]');
        const linkEl = card.querySelector('a[data-marker="item-title"], a[itemprop="url"]');

        const title = (titleEl?.textContent || '').trim();
        const price = priceMeta
          ? parseNumber(priceMeta.getAttribute('content'))
          : parseNumber(priceEl?.textContent || '');

        if (!title || price < 50) return;

        const fullText = (card.textContent || '').toLowerCase();
        const isOnOrder =
          fullText.includes('под заказ') ||
          fullText.includes('из китая') ||
          fullText.includes('под поставку') ||
          /доставка\s+\d{2}/.test(fullText);

        items.push({
          title,
          price,
          currency: 'RUB',
          inStock: !isOnOrder,
          url: linkEl?.href || url,
        });
      });

      if (items.length === 0 && ignoredSimilarCount > 0) {
        warning =
          `Точных совпадений на Авито в этом регионе нет (проигнорировано ${ignoredSimilarCount} «Похожих объявлений» от других авто, чтобы не портить статистику). Откройте поиск по всей России!`;
      }
    } else {
      // Single Avito item page
      const title = (document.querySelector('h1[data-marker="item-view/title-info"], h1')?.textContent || '').trim();
      const priceEl = document.querySelector('[data-marker="item-view/item-price"], [itemprop="price"]');
      const price = priceEl?.getAttribute('content')
        ? parseNumber(priceEl.getAttribute('content'))
        : parseNumber(priceEl?.textContent || '');
      const todayEl = document.querySelector('[data-marker="item-view/today-views"]');
      const viewsToday = todayEl ? parseNumber(todayEl.textContent) : undefined;
      const bodyText = (document.body?.innerText || '').toLowerCase();
      const isOnOrder = bodyText.includes('под заказ') || bodyText.includes('из китая');

      if (title && price >= 50) {
        items.push({
          title,
          price,
          currency: 'RUB',
          inStock: !isOnOrder,
          viewsToday: Number.isFinite(viewsToday) && viewsToday > 0 ? viewsToday : undefined,
          url,
        });
      }
    }
  }

  // --- 2. ZZAP ---
  if (source === 'zzap') {
    if (!query) {
      const inp = document.querySelector('input[id*="Search"], input[type="text"], input[type="search"]');
      if (inp && inp.value) query = inp.value.trim();
    }

    const bodyText = document.body?.innerText || '';
    const hasBrandPicker = bodyText.includes('Нужно обязательно что-то выбрать');

    const rows = document.querySelectorAll('table tr, [role="row"], .dx-data-row');
    const seen = new Set();
    rows.forEach((row) => {
      const text = (row.textContent || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
      if (!text || text.length < 8) return;
      const priceMatch = text.match(/(\d[\d\s]{1,8})\s*(?:₽|р\.|руб)/i);
      if (!priceMatch) return;
      const price = parseNumber(priceMatch[1]);
      if (price < 50 || price > 2_000_000) return;

      const dedup = `${price}:${text.slice(0, 35)}`;
      if (seen.has(dedup)) return;
      seen.add(dedup);

      const low = text.toLowerCase();
      const daysMatch = low.match(/(\d+)\s*(?:-\s*\d+)?\s*(?:дн|раб\.?\s*дн)/);
      const deliveryDays = daysMatch
        ? parseInt(daysMatch[1], 10)
        : (low.includes('в наличии') || low.includes('наличи') ? 0 : undefined);
      const inStock =
        low.includes('в наличии') ||
        (deliveryDays !== undefined && deliveryDays <= 2);

      items.push({
        title: `${query || 'ZZAP'} ${text.slice(0, 120)}`,
        price,
        currency: 'RUB',
        inStock,
        deliveryDays,
        url,
      });
    });

    if (items.length === 0 && hasBrandPicker) {
      warning =
        'На ZZAP открыто окно «Нужно обязательно что-то выбрать». Кликните нужный бренд (например, HAVAL или GREAT WALL), дождитесь таблицы цен и снова нажмите на иконку расширения.';
    }
  }

  // --- 3. 1688 / TAOBAO / XIANYU ---
  if (source === '1688' || source === 'taobao' || source === 'xianyu') {
    if (!query) {
      const inp = document.querySelector('input[name="keywords"], input[name="q"], input[id*="search"], input[type="search"]');
      if (inp && inp.value) query = inp.value.trim();
    }
    if (!query) query = document.title.slice(0, 80);

    const bodyText = document.body?.innerText || '';
    const isLoginWall =
      host.includes('login.') ||
      location.pathname.toLowerCase().includes('login') ||
      bodyText.includes('密码登录') ||
      bodyText.includes('扫码登录') ||
      bodyText.includes('请输入手机号');

    const cardSelectors = [
      '.offer-list-row-offer',
      '[class*="offer-card"]',
      '[class*="search-offer-wrapper"]',
      '[class*="doubleCardWrapper"]',
      '[class*="Card--doubleCardWrapper"]',
      '[class*="item-card"]',
      'a[href*="detail.1688.com"]',
      'a[href*="item.taobao.com"]',
      'a[href*="detail.tmall.com"]',
    ];

    const seenKeys = new Set();
    for (const sel of cardSelectors) {
      const nodes = document.querySelectorAll(sel);
      if (nodes.length === 0) continue;

      nodes.forEach((node) => {
        const container = node.tagName === 'A' ? (node.closest('div, li') || node) : node;
        const text = (container.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length < 4) return;

        const priceMatch = text.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)/);
        if (!priceMatch) return;
        const price = parseNumber(priceMatch[1]);
        if (price <= 1 || price > 200000) return;

        const linkEl = container.tagName === 'A' ? container : container.querySelector('a[href]');
        const itemUrl = linkEl?.href || url;
        const title = text.replace(/[¥￥]\s*\d+(?:\.\d{1,2})?/g, '').trim().slice(0, 140) || query;

        const dedupKey = `${price}:${title.slice(0, 28)}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);

        items.push({
          title,
          price,
          currency: 'CNY',
          inStock: true,
          url: itemUrl,
        });
      });

      if (items.length >= 3) break;
    }

    if (items.length === 0 && isLoginWall) {
      warning =
        '1688 / Taobao требует авторизацию. Войдите по QR-коду через приложение Taobao / 1688 / Alipay (один раз в браузере), либо добавьте TMAPI_API_TOKEN в .env для автосбора без логина.';
    }
  }

  let detectedOem = extractOemFromText(query);
  if (!detectedOem) {
    for (const it of items) {
      const found = extractOemFromText(it.title);
      if (found) {
        detectedOem = found;
        break;
      }
    }
  }

  return {
    supported: true,
    source,
    currency,
    pageUrl: url,
    query: query || document.title,
    detectedOem,
    ignoredSimilarCount,
    warning,
    items: items.slice(0, 60),
  };
}
