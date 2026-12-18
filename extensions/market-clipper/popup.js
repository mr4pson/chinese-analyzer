const API_BASE = 'http://127.0.0.1:3000';
let extracted = null;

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

async function lookupOemInDb(oem) {
  const box = document.getElementById('dbMatchBox');
  const newPartFields = document.getElementById('newPartFields');
  if (!oem) {
    box.style.display = 'block';
    box.innerHTML = '<span class="amber">OEM не распознан автоматически — введите его ниже.</span>';
    newPartFields.style.display = 'block';
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/api/collectors/lookup?oem=${encodeURIComponent(oem)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    box.style.display = 'block';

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
    box.style.display = 'block';
    box.innerHTML = '<span class="red">NestJS API не отвечает на localhost:3000. Запустите <code>npm run dev:api</code>.</span>';
  }
}

async function init() {
  const summaryBox = document.getElementById('summaryBox');
  const sourceBadge = document.getElementById('sourceBadge');
  const formBox = document.getElementById('formBox');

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
    if (extracted.ignoredSimilarCount > 0) {
      extraHtml += `<div class="row"><span class="muted">Отброшено «Похожих»:</span><span class="amber">${extracted.ignoredSimilarCount}</span></div>`;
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
      <div class="row"><span class="muted">Точных карточек:</span><strong>${extracted.items.length}</strong></div>
      <div class="row"><span class="muted">Сырая медиана / мин:</span><span>${fmtPrice(stats.median, extracted.currency)} / ${fmtPrice(stats.min, extracted.currency)}</span></div>
      <div class="row"><span class="muted">В наличии / под заказ:</span><span>${inStock} / ${onOrder}</span></div>
      ${extraHtml}
    `;

    formBox.style.display = 'block';
    const sendBtn = document.getElementById('sendBtn');
    sendBtn.disabled = extracted.items.length === 0;
    const oemInput = document.getElementById('oemInput');
    oemInput.value = extracted.detectedOem || '';
    await lookupOemInDb(oemInput.value);

    oemInput.addEventListener('change', () => lookupOemInDb(oemInput.value.trim()));
  } catch (err) {
    sourceBadge.textContent = 'Ошибка';
    summaryBox.innerHTML = `<span class="red">Не удалось прочитать страницу: ${err?.message || err}</span>`;
  }
}

document.getElementById('sendBtn').addEventListener('click', async () => {
  if (!extracted) return;
  const statusMsg = document.getElementById('statusMsg');
  const btn = document.getElementById('sendBtn');
  btn.disabled = true;
  statusMsg.innerHTML = '<span class="muted">Отправляю в NestJS и очищаю ловушки...</span>';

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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.ok && data.saved) {
      statusMsg.innerHTML = `
        <span class="green"><strong>${data.message}</strong></span><br />
        <span class="muted">Использовано: ${data.itemsUsed} из ${data.itemsReceived} | Ловушек отсечено: ${data.trapsFiltered} | Выбросов: ${data.outliersFiltered}</span><br />
        <span class="green">Итоговая медиана: ${fmtPrice(data.medianPrice, data.currency)}</span>
      `;
    } else {
      statusMsg.innerHTML = `<span class="amber">${data.message || data.error || 'Не удалось сохранить'}</span>`;
    }
  } catch (err) {
    statusMsg.innerHTML = `<span class="red">Ошибка сети: ${err?.message || err}. Проверьте, что API работает на localhost:3000.</span>`;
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
    '<span class="green">JSON скопирован! Вставьте его во вкладке «3. Сбор данных» в дашборде.</span>';
});

init();
