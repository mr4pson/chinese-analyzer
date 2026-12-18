/**
 * Injected on-demand into the active tab (Avito, ZZAP, 1688, Taobao, Xianyu)
 * when the user clicks the extension icon. Supports both:
 *  - Exact OEM capture mode
 *  - Avito Discovery mode (extracts real OEMs from category/model search pages)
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

  function extractAllOems(text) {
    if (!text) return [];
    const upper = String(text).toUpperCase().trim();
    const patterns = [
      /\b[A-Z]{1,3}\d{2,4}-[A-Z0-9]{4,10}\b/g,
      /\b[A-Z]\d{2}-\d{7}[A-Z]{0,2}\b/g,
      /\b\d{6,7}[A-Z]{2,4}\d{2}[A-Z0-9]?\b/g,
      /\b\d{9}[A-Z]{1,3}\b/g,
      /\b\d{10}\b/g,
    ];
    const found = [];
    for (const p of patterns) {
      const matches = upper.match(p) || [];
      for (const m of matches) {
        if (/^9\d{9}$/.test(m)) continue; // skip Russian phone numbers
        if (!found.includes(m)) found.push(m);
      }
    }
    if (
      found.length === 0 &&
      /^[A-Z0-9][A-Z0-9-]{5,19}$/.test(upper) &&
      /\d{4,}/.test(upper) &&
      !/^9\d{9}$/.test(upper)
    ) {
      found.push(upper);
    }
    return found;
  }

  function isAvitoStorefrontSpam(title, snippet) {
    const cleanTitle = (title || '').trim();
    const lowTitle = cleanTitle.toLowerCase();
    const lowAll = `${cleanTitle} ${snippet || ''}`.toLowerCase();

    const partNouns = [
      'фара', 'фонарь', 'камера', 'радар', 'лидар', 'датчик', 'зеркало',
      'ручка', 'замок', 'блок', 'стойка', 'пневмо', 'компрессор',
      'амортизатор', 'рычаг', 'ступиц', 'бампер', 'решетка', 'решётка',
      'радиатор', 'насос', 'привод', 'суппорт', 'фильтр', 'колодк',
    ];
    const hasNoun = partNouns.some((n) => lowTitle.includes(n));

    if (!hasNoun) {
      if (
        /^(авто)?запчасти\s+(на\s+|для\s+)?[a-zа-яё0-9\s/.,-]{2,60}$/i.test(cleanTitle) ||
        /^(оригинальные\s+)?(авто)?запчасти\s+(из\s+|в\s+наличии|под\s+заказ|оптом|новые|б\/у)/i.test(cleanTitle) ||
        /^(разбор|авторазбор|разборка)\s+/i.test(cleanTitle) ||
        /^подбор\s+(авто)?запчастей/i.test(cleanTitle)
      ) {
        return true;
      }
    }

    const spamPhrases = [
      'занимаемся подбором запчастей',
      'при заказе необходимо уточнить наличие и цену',
      'цена может меняться',
      'уточняйте наличие и цену',
      'уточнить наличие и цену',
      'цены уточняйте',
      'пришлите vin',
      'на все модели',
      'всех моделей',
    ];
    if (spamPhrases.some((ph) => lowAll.includes(ph))) {
      return true;
    }

    const oems = extractAllOems(`${cleanTitle} ${snippet || ''}`);
    if (oems.length >= 4) return true;

    return false;
  }

  function guessBrandModel(queryText) {
    const low = (queryText || '').toLowerCase();
    const presets = [
      ['geely', 'monjaro', 'Geely', 'Monjaro'],
      ['geely', 'coolray', 'Geely', 'Coolray'],
      ['geely', 'tugella', 'Geely', 'Tugella'],
      ['geely', 'atlas', 'Geely', 'Atlas'],
      ['lixiang', 'l9', 'Lixiang', 'L7/L9'],
      ['lixiang', 'l7', 'Lixiang', 'L7/L9'],
      ['lixiang', 'l6', 'Lixiang', 'L6'],
      ['li ', 'l9', 'Lixiang', 'L7/L9'],
      ['zeekr', '001', 'Zeekr', '001'],
      ['zeekr', '009', 'Zeekr', '009'],
      ['haval', 'jolion', 'Haval', 'Jolion'],
      ['haval', 'f7', 'Haval', 'F7'],
      ['haval', 'dargo', 'Haval', 'Dargo'],
      ['chery', 'tiggo 7', 'Chery', 'Tiggo 7 Pro Max'],
      ['chery', 'tiggo 8', 'Chery', 'Tiggo 8 Pro Max'],
      ['changan', 'uni-k', 'Changan', 'UNI-K'],
      ['changan', 'uni-v', 'Changan', 'UNI-V'],
      ['tank', '300', 'Tank', '300'],
      ['tank', '500', 'Tank', '500'],
      ['voyah', 'free', 'Voyah', 'Free'],
      ['omoda', 'c5', 'Omoda', 'C5'],
      ['jetour', 't2', 'Jetour', 'T2'],
      ['jetour', 'dashing', 'Jetour', 'Dashing'],
      ['exeed', 'txl', 'Exeed', 'TXL'],
      ['byd', 'song', 'BYD', 'Song Plus'],
    ];
    for (const [bMatch, mMatch, brand, model] of presets) {
      if (low.includes(bMatch) && low.includes(mMatch)) {
        return { brand, model };
      }
    }
    return { brand: '', model: '' };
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
  let ignoredSpamCount = 0;
  let isItemPage = false;
  let itemViewsToday = null;
  let itemTotalViews = null;

  function extractAvitoId(card, itemUrl) {
    const attrId = card?.getAttribute?.('data-item-id');
    if (attrId && /^\d{7,14}$/.test(attrId.trim())) return attrId.trim();
    const m = String(itemUrl || '').match(/_(\d{7,14})(?:[/?#]|$)/);
    return m ? m[1] : undefined;
  }

  const sp = new URLSearchParams(location.search);
  query = sp.get('q') || sp.get('keywords') || sp.get('keyword') || '';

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
        const descEl = card.querySelector('meta[itemprop="description"], p[class*="description"], [class*="description"]');

        const title = (titleEl?.textContent || '').trim();
        // Use innerText so adjacent DOM blocks stay space-separated (prevents "X01-53011080" + "63000" -> "5301108063"!)
        const snippet = (
          descEl?.getAttribute?.('content') ||
          descEl?.innerText ||
          card.innerText ||
          ''
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 320);

        const price = priceMeta
          ? parseNumber(priceMeta.getAttribute('content'))
          : parseNumber(priceEl?.textContent || '');

        if (!title || price < 50) return;

        if (isAvitoStorefrontSpam(title, snippet)) {
          ignoredSpamCount += 1;
          return;
        }

        const fullText = (card.innerText || card.textContent || '').toLowerCase();
        const isOnOrder =
          fullText.includes('под заказ') ||
          fullText.includes('из китая') ||
          fullText.includes('под поставку') ||
          /доставка\s+\d{2}/.test(fullText);

        // Read official Avito card condition badge ("ZEEKR • Б/у" / "ZEEKR • Новое")
        const paramsEl = card.querySelector('[data-marker="item-specific-params"]');
        const badgeText = (paramsEl?.innerText || fullText.slice(0, 260)).toLowerCase();
        let condition = undefined;
        if (
          /(?:^|[\s•·|,/(])б[\s./\\-]?у(?:$|[\s•·|,/)])/i.test(badgeText) ||
          badgeText.includes('разбор')
        ) {
          condition = 'used';
        } else if (badgeText.includes('аналог') && !badgeText.includes('оригинал')) {
          condition = 'aftermarket';
        } else if (/(?:^|[\s•·|])новое(?:$|[\s•·|,])/i.test(badgeText)) {
          condition = 'oem_new';
        }

        const itemUrl = linkEl?.href || url;
        items.push({
          title,
          snippet,
          price,
          currency: 'RUB',
          condition,
          inStock: !isOnOrder,
          externalId: extractAvitoId(card, itemUrl),
          url: itemUrl,
        });
      });

      if (items.length === 0 && ignoredSimilarCount > 0) {
        warning =
          `Точных совпадений на Авито нет (отброшено ${ignoredSimilarCount} «Похожих объявлений» и ${ignoredSpamCount} заглушек).`;
      } else if (items.length === 0 && ignoredSpamCount > 0) {
        warning =
          `Найдено ${ignoredSpamCount} объявлений-заглушек («Запчасти ...» / «уточняйте цену»), все они отброшены. Реальных карточек этого товара нет.`;
      }
    } else {
      isItemPage = true;
      const title = (document.querySelector('h1[data-marker="item-view/title-info"], h1')?.textContent || '').trim();
      const priceEl = document.querySelector('[data-marker="item-view/item-price"], [itemprop="price"]');
      const price = priceEl?.getAttribute('content')
        ? parseNumber(priceEl.getAttribute('content'))
        : parseNumber(priceEl?.textContent || '');
      const totalEl = document.querySelector('[data-marker="item-view/total-views"]');
      const todayEl = document.querySelector('[data-marker="item-view/today-views"]');
      const statsText = (
        (totalEl?.parentElement?.innerText || '') +
        ' ' +
        (todayEl?.innerText || '')
      ).trim();

      if (totalEl) {
        const parsedTotal = parseNumber(totalEl.textContent);
        if (parsedTotal > 0) itemTotalViews = parsedTotal;
      }

      if (todayEl) {
        itemViewsToday = parseNumber(todayEl.textContent);
      } else {
        const todayMatch =
          statsText.match(/\+\s*(\d+)\s*сегодня/i) ||
          (document.body?.innerText || '').slice(0, 4000).match(/\(\+\s*(\d+)\s*сегодня\)/i);
        if (todayMatch) {
          itemViewsToday = parseInt(todayMatch[1], 10);
        } else if (totalEl) {
          itemViewsToday = 0;
        }
      }

      const paramsText = (document.querySelector('[data-marker="item-view/item-params"]')?.innerText || '').toLowerCase();
      const descText = (document.querySelector('[data-marker="item-view/item-description"]')?.innerText || '').slice(0, 1200);
      const bodyText = `${title} ${paramsText} ${descText}`.trim() || (document.body?.innerText || '').slice(0, 1500);
      const isOnOrder = bodyText.toLowerCase().includes('под заказ') || bodyText.toLowerCase().includes('из китая');

      let condition = undefined;
      if (/(?:^|[\s•·|,/(])б[\s./\\-]?у(?:$|[\s•·|,/)])/i.test(paramsText) || paramsText.includes('бывш')) {
        condition = 'used';
      } else if (paramsText.includes('новое')) {
        condition = 'oem_new';
      }

      if (title && price >= 50 && !isAvitoStorefrontSpam(title, bodyText)) {
        items.push({
          title,
          snippet: bodyText.slice(0, 320),
          price,
          currency: 'RUB',
          condition,
          inStock: !isOnOrder,
          viewsToday: itemViewsToday !== null ? itemViewsToday : undefined,
          externalId: extractAvitoId(null, url),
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
        'На ZZAP открыто окно «Нужно обязательно что-то выбрать». Кликните нужный бренд, дождитесь таблицы цен и снова откройте расширение.';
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
        '1688 / Taobao требует авторизацию. Используйте ваш TMAPI_API_TOKEN в дашборде (автосбор без логина)!';
    }
  }

  const queryOems = extractAllOems(query);
  let detectedOem = queryOems[0] || '';

  const uniqueOemsSet = new Set();
  for (const it of items) {
    const found = extractAllOems(`${it.title} ${it.snippet || ''}`);
    if (found.length > 0) uniqueOemsSet.add(found[0]);
  }
  if (!detectedOem && isItemPage && uniqueOemsSet.size > 0) {
    detectedOem = Array.from(uniqueOemsSet)[0];
  }

  const guessed = guessBrandModel(query || document.title);

  return {
    supported: true,
    source,
    currency,
    pageUrl: url,
    query: query || document.title,
    detectedOem,
    uniqueOemsCount: uniqueOemsSet.size,
    guessedBrand: guessed.brand,
    guessedModel: guessed.model,
    ignoredSimilarCount,
    ignoredSpamCount,
    isItemPage,
    itemViewsToday,
    itemTotalViews,
    warning,
    items: items.slice(0, 60),
  };
}
