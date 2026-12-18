let API_BASE = 'http://127.0.0.1:3000';
let ACCESS_KEY = '';
let extracted = null;
let currentMode = 'single'; // 'single' | 'discover'

function apiHeaders(includeJson = false) {
  const headers = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  if (ACCESS_KEY) headers['x-access-key'] = ACCESS_KEY;
  return headers;
}

async function loadSettings() {
  if (!chrome.storage?.local) return;
  const saved = await chrome.storage.local.get(['serverUrl', 'accessKey']);
  if (saved.serverUrl) {
    API_BASE = String(saved.serverUrl).replace(/\/$/, '');
  }
  if (saved.accessKey) {
    ACCESS_KEY = String(saved.accessKey).trim();
  }
  document.getElementById('serverUrlInput').value = API_BASE;
  document.getElementById('accessKeyInput').value = ACCESS_KEY;
  const dashLink = document.getElementById('openDashboardLink');
  if (dashLink) {
    dashLink.href = API_BASE.includes(':3000') ? 'http://localhost:4200' : API_BASE;
  }
}

function fmtPrice(val, currency) {
  const num = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(val);
  return currency === 'RUB' ? `${num} ₽` : `¥${num}`;
}

function calcQuickMedian(items) {
  const sorted = items.map((i) => i.price).sort((a, b) => a - b);
  if (!sorted.length) return { median: 0, min: 0 };
  const mid = Math.floor(sorted.length / 2);
  const med = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { median: med, min: sorted[0] };
}

function setMode(mode) {
  currentMode = mode;
  document.getElementById('modeSingleBtn').classList.toggle('active', mode === 'single');
  document.getElementById('modeDiscoverBtn').classList.toggle('active', mode === 'discover');
  document.getElementById('formBox').style.display = mode === 'single' ? 'block' : 'none';
  document.getElementById('dbMatchBox').style.display = mode === 'single' ? 'block' : 'none';
  document.getElementById('discoverBox').style.display = mode === 'discover' ? 'block' : 'none';
}

async function lookupOemInDb(oem) {
  const box = document.getElementById('dbMatchBox');
  const newPartFields = document.getElementById('newPartFields');
  if (!oem) {
    box.innerHTML = '<span class="amber">В поиске нет конкретного OEM — переключитесь на режим <strong>Discovery</strong> или введите OEM вручную.</span>';
    newPartFields.style.display = 'block';
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/api/collectors/lookup?oem=${encodeURIComponent(oem)}`, {
      headers: apiHeaders(false),
    });
    if (res.status === 401) {
      box.innerHTML = '<span class="red">Сервер требует APP_ACCESS_KEY — нажмите кнопку «Сервер» сверху и введите ключ.</span>';
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data.found) {
      newPartFields.style.display = 'none';
      box.innerHTML = `
        <div class="green"><strong>Найдено в вашей базе PostgreSQL!</strong></div>
        <div class="row"><span class="muted">Авто:</span><span>${data.vehicleLabel}</span></div>
        <div class="row"><span class="muted">Деталь:</span><span>${(data.nameRu || '').slice(0, 42)}</span></div>
        <div class="row"><span class="muted">Текущие цены в БД:</span><span>${data.latestRuMedianRub ? fmtPrice(data.latestRuMedianRub, 'RUB') : '—'} / ${data.latestCnPriceCny ? fmtPrice(data.latestCnPriceCny, 'CNY') : '—'}</span></div>
      `;
    } else {
      newPartFields.style.display = 'block';
      box.innerHTML = `<span class="amber">OEM <strong>${oem}</strong> ещё нет в базе — заполните Марку и Модель ниже, чтобы добавить позицию сразу.</span>`;
    }
  } catch {
    box.innerHTML = `<span class="red">API не отвечает на ${API_BASE}. Проверьте кнопку «Сервер» или запуск сервера.</span>`;
  }
}

async function init() {
  await loadSettings();
  const summaryBox = document.getElementById('summaryBox');
  const sourceBadge = document.getElementById('sourceBadge');
  const modeBar = document.getElementById('modeBar');

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    summaryBox.innerHTML = '<span class="red">Не удалось получить активную вкладку.</span>';
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['extractor.js'],
    });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.extractPageMarketData(),
    });

    extracted = result;
    if (!extracted || !extracted.supported) {
      sourceBadge.textContent = 'Не поддержано';
      summaryBox.innerHTML = `<span class="amber">${extracted?.error || 'Откройте Авито, ZZAP, 1688, Taobao или Xianyu.'}</span>`;
      return;
    }

    sourceBadge.textContent = extracted.source.toUpperCase();
    const stats = calcQuickMedian(extracted.items);
    const inStock = extracted.items.filter((i) => i.inStock !== false).length;
    const onOrder = extracted.items.length - inStock;

    let extraHtml = '';
    if (extracted.ignoredSpamCount > 0) {
      extraHtml += `<div class="row"><span class="muted">Отсечено SEO-заглушек:</span><span class="amber">${extracted.ignoredSpamCount}</span></div>`;
    }
    if (extracted.ignoredSimilarCount > 0) {
      extraHtml += `<div class="row"><span class="muted">Отброшено «Похожих»:</span><span class="amber">${extracted.ignoredSimilarCount}</span></div>`;
    }
    if (extracted.source === 'avito' && extracted.isItemPage) {
      extraHtml += `<div class="row"><span class="muted">Просмотров сегодня / всего:</span><strong class="green">${extracted.itemViewsToday !== null ? '+' + extracted.itemViewsToday : '—'} / ${extracted.itemTotalViews ?? '—'}</strong></div>`;
    } else if (extracted.source === 'avito') {
      extraHtml += `<div class="row"><span class="muted">Уникальных реальных OEM:</span><strong class="green">${extracted.uniqueOemsCount || 0}</strong></div>`;
    }
    if (extracted.warning) {
      extraHtml += `<div class="amber" style="margin-top:8px;line-height:1.35;">${extracted.warning}</div>`;
    }
    if (extracted.source === 'avito' && extracted.items.length === 0 && extracted.detectedOem) {
      const allRfUrl = `https://www.avito.ru/all/zapchasti_i_aksessuary?q=${encodeURIComponent(extracted.detectedOem)}`;
      extraHtml += `<a href="${allRfUrl}" target="_blank" style="display:inline-block;margin-top:6px;color:#60a5fa;text-decoration:underline;">Открыть поиск по всей России →</a>`;
    }

    summaryBox.innerHTML = `
      <div class="row"><span class="muted">Запрос:</span><span>${(extracted.query || '—').slice(0, 34)}</span></div>
      <div class="row"><span class="muted">Чистых карточек:</span><strong>${extracted.items.length}</strong></div>
      <div class="row"><span class="muted">Медиана / мин:</span><span>${fmtPrice(stats.median, extracted.currency)} / ${fmtPrice(stats.min, extracted.currency)}</span></div>
      <div class="row"><span class="muted">В наличии / под заказ:</span><span>${inStock} / ${onOrder}</span></div>
      ${extraHtml}
    `;

    // Fill inputs
    const oemInput = document.getElementById('oemInput');
    oemInput.value = extracted.detectedOem || '';
    document.getElementById('discBrandInput').value = extracted.guessedBrand || '';
    document.getElementById('discModelInput').value = extracted.guessedModel || '';
    document.getElementById('brandInput').value = extracted.guessedBrand || '';
    document.getElementById('modelInput').value = extracted.guessedModel || '';

    document.getElementById('sendBtn').disabled = extracted.items.length === 0;
    document.getElementById('discoverBtn').disabled = extracted.items.length === 0;

    const viewsSignalBox = document.getElementById('viewsSignalBox');
    if (extracted.source === 'avito' && extracted.isItemPage) {
      viewsSignalBox.style.display = 'block';
      document.getElementById('viewsOemInput').value = extracted.detectedOem || '';
      if (extracted.itemViewsToday !== null && extracted.itemViewsToday !== undefined) {
        document.getElementById('viewsTodayInput').value = String(extracted.itemViewsToday);
      }
      modeBar.style.display = 'none';
      setMode('single');
    } else if (extracted.source === 'avito') {
      viewsSignalBox.style.display = 'none';
      modeBar.style.display = 'grid';
      // Auto-select Discovery if searching by brand/model words (no exact OEM in query)
      const autoDiscover = !extracted.detectedOem && extracted.uniqueOemsCount > 0;
      setMode(autoDiscover ? 'discover' : 'single');
    } else {
      viewsSignalBox.style.display = 'none';
      modeBar.style.display = 'none';
      setMode('single');
    }

    await lookupOemInDb(oemInput.value);
    oemInput.addEventListener('change', () => lookupOemInDb(oemInput.value.trim()));
  } catch (err) {
    sourceBadge.textContent = 'Ошибка';
    summaryBox.innerHTML = `<span class="red">Не удалось прочитать страницу: ${err?.message || err}</span>`;
  }
}

document.getElementById('toggleSettingsBtn').addEventListener('click', () => {
  const box = document.getElementById('settingsBox');
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
});

document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
  let rawUrl = document.getElementById('serverUrlInput').value.trim().replace(/\/$/, '');
  if (rawUrl && !/^https?:\/\//i.test(rawUrl)) {
    rawUrl = `http://${rawUrl}`;
  }
  const urlVal = rawUrl || 'http://127.0.0.1:3000';
  document.getElementById('serverUrlInput').value = urlVal;
  const keyVal = document.getElementById('accessKeyInput').value.trim();
  API_BASE = urlVal;
  ACCESS_KEY = keyVal;
  if (chrome.storage?.local) {
    await chrome.storage.local.set({ serverUrl: urlVal, accessKey: keyVal });
  }
  const dashLink = document.getElementById('openDashboardLink');
  if (dashLink) {
    dashLink.href = API_BASE.includes(':3000') ? 'http://localhost:4200' : API_BASE;
  }
  document.getElementById('settingsBox').style.display = 'none';
  const oem = document.getElementById('oemInput').value.trim();
  await lookupOemInDb(oem);
});

document.getElementById('modeSingleBtn').addEventListener('click', () => setMode('single'));
document.getElementById('modeDiscoverBtn').addEventListener('click', () => setMode('discover'));

document.getElementById('sendBtn').addEventListener('click', async () => {
  if (!extracted) return;
  const statusMsg = document.getElementById('statusMsg');
  const btn = document.getElementById('sendBtn');
  btn.disabled = true;
  statusMsg.innerHTML = '<span class="muted">Отправляю в NestJS...</span>';

  const payload = {
    source: extracted.source,
    pageUrl: extracted.pageUrl,
    query: extracted.query,
    oemNumber: document.getElementById('oemInput').value.trim() || undefined,
    condition: document.getElementById('conditionInput').value || undefined,
    brand: document.getElementById('brandInput').value.trim() || undefined,
    model: document.getElementById('modelInput').value.trim() || undefined,
    nameRu: document.getElementById('nameRuInput').value.trim() || undefined,
    items: extracted.items,
  };

  try {
    const res = await fetch(`${API_BASE}/api/collectors/browser-capture`, {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.ok && data.saved) {
      statusMsg.innerHTML = `
        <span class="green"><strong>${data.message}</strong></span><br />
        <span class="muted">Использовано: ${data.itemsUsed}/${data.itemsReceived} | Ловушек: ${data.trapsFiltered} | Выбросов: ${data.outliersFiltered}</span><br />
        <span class="green">Медиана: ${fmtPrice(data.medianPrice, data.currency)}</span>
      `;
    } else {
      statusMsg.innerHTML = `<span class="amber">${data.message || data.error || 'Не удалось сохранить'}</span>`;
    }
  } catch (err) {
    statusMsg.innerHTML = `<span class="red">Ошибка сети (${API_BASE}): ${err?.message || err}</span>`;
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('sendViewsBtn').addEventListener('click', async () => {
  const oem = document.getElementById('viewsOemInput').value.trim().toUpperCase();
  const viewsRaw = Number(document.getElementById('viewsTodayInput').value);
  const msg = document.getElementById('viewsStatusMsg');
  if (!oem) {
    msg.innerHTML = '<span class="amber">Укажите OEM-артикул позиции из вашей базы.</span>';
    return;
  }
  if (!Number.isFinite(viewsRaw) || viewsRaw < 0) {
    msg.innerHTML = '<span class="amber">Укажите корректное число просмотров сегодня (0 или выше).</span>';
    return;
  }

  const btn = document.getElementById('sendViewsBtn');
  btn.disabled = true;
  msg.innerHTML = '<span class="muted">Обновляю живой спрос...</span>';
  try {
    const res = await fetch(`${API_BASE}/api/collectors/liquidity-signal`, {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({
        oemNumber: oem,
        viewsToday: viewsRaw,
        totalViews: extracted?.itemTotalViews ?? undefined,
        condition: document.getElementById('conditionInput').value || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      msg.innerHTML = `<span class="red">${data.message || 'Ошибка HTTP ' + res.status}</span>`;
    } else {
      msg.innerHTML = `<span class="green"><strong>Спрос подтверждён!</strong> Записано ${data.avgViewsPerDay} просм./день для ${oem} (Score пересчитан).</span>`;
    }
  } catch (err) {
    msg.innerHTML = `<span class="red">Ошибка сети (${API_BASE}): ${err?.message || err}</span>`;
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('discoverBtn').addEventListener('click', async () => {
  if (!extracted) return;
  const brand = document.getElementById('discBrandInput').value.trim();
  const model = document.getElementById('discModelInput').value.trim();
  const msg = document.getElementById('discStatusMsg');
  if (!brand || !model) {
    msg.innerHTML = '<span class="amber">Укажите Марку и Модель авто (например, Geely и Monjaro).</span>';
    return;
  }

  const btn = document.getElementById('discoverBtn');
  btn.disabled = true;
  const autoSync = document.getElementById('autoSync1688Check').checked;
  msg.innerHTML = autoSync
    ? '<span class="muted">Извлекаю реальные OEM и запрашиваю цены на 1688 (10–25 сек)...</span>'
    : '<span class="muted">Сохраняю реальные OEM в PostgreSQL...</span>';

  try {
    const res = await fetch(`${API_BASE}/api/collectors/discover-avito`, {
      method: 'POST',
      headers: apiHeaders(true),
      body: JSON.stringify({
        brand,
        model,
        autoSync1688: autoSync,
        pageUrl: extracted.pageUrl,
        query: extracted.query,
        items: extracted.items,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      msg.innerHTML = `<span class="red">Ошибка: ${data.message || res.status}</span>`;
    } else {
      const rowsHtml = (data.parts || [])
        .map(
          (p) =>
            `<div class="row"><span>${p.oemNumber}</span><span>${fmtPrice(p.ruMedianPriceRub, 'RUB')} / ${p.cnPriceCny ? fmtPrice(p.cnPriceCny, 'CNY') : 'нет 1688'}</span></div>`,
        )
        .join('');
      msg.innerHTML = `
        <div class="${data.partsSaved > 0 ? 'green' : 'amber'}"><strong>${data.message}</strong></div>
        ${rowsHtml ? `<div class="disc-list">${rowsHtml}</div>` : ''}
      `;
    }
  } catch (err) {
    msg.innerHTML = `<span class="red">Ошибка сети (${API_BASE}): ${err?.message || err}</span>`;
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('copyBtn').addEventListener('click', async () => {
  if (!extracted) return;
  const payload = {
    source: extracted.source,
    pageUrl: extracted.pageUrl,
    query: extracted.query,
    oemNumber: document.getElementById('oemInput').value.trim() || undefined,
    items: extracted.items,
  };
  await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
  document.getElementById('statusMsg').innerHTML =
    '<span class="green">JSON скопирован!</span>';
});

init();
