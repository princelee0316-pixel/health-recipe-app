/* 헬스 레시피
 * Data is fetched from data/*.json. Prices and the 기준일 change by replacing those files.
 * Numbers on screen come from those files. This script does not invent recipes or prices.
 */
(function () {
  const BASE = '/health-recipe-app/';
  const CART_KEY = 'health-recipe-cart-v1';
  const TABS = ['recipes', 'cart', 'prices'];

  let sawOffline = false;

  const state = {
    recipesDoc: null,
    pricesDoc: null,
    computedDoc: null,
    recipes: [],
    priceItems: [],
    cart: {},
    tab: 'recipes',
    priceFilter: 'all',
    ready: false
  };

  const $ = (id) => document.getElementById(id);

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function formatNum(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '—';
    return new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 }).format(num);
  }

  function won(value) {
    if (value == null || !Number.isFinite(Number(value))) return '가격 없음';
    return `${formatNum(value)}원`;
  }

  function formatAmount(amount, unit) {
    if (amount == null || amount === '') return unit || '약간';
    return `${formatNum(amount)}${unit || ''}`;
  }

  function shortsUrl(id) {
    return /^[A-Za-z0-9_-]{6,}$/.test(id || '') ? `https://youtube.com/shorts/${id}` : '';
  }

  function safeUrl(url) {
    if (typeof url !== 'string' || !url) return '';
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
    } catch (err) {
      return '';
    }
    return '';
  }

  function tabFromHash() {
    const hash = location.hash.replace('#', '');
    return TABS.includes(hash) ? hash : 'recipes';
  }

  function pathOk() {
    return location.pathname.startsWith(BASE);
  }

  function checkedAt() {
    const a = state.pricesDoc && state.pricesDoc.checked_at;
    const b = state.computedDoc && state.computedDoc.checked_at;
    if (a && b && a !== b) return `가격 기준일 ${a} · 원가 계산 ${b}`;
    return `가격 기준일 ${a || b || '알 수 없음'}`;
  }

  function costById() {
    const map = new Map();
    const list = (state.computedDoc && state.computedDoc.recipes) || [];
    list.forEach((row) => map.set(row.id, row));
    return map;
  }

  function priceByKey() {
    const map = new Map();
    state.priceItems.forEach((item) => map.set(item.key, item));
    return map;
  }

  function packagesNeeded(qty, packageQty) {
    if (!packageQty || qty <= 0) return 0;
    const ratio = qty / packageQty;
    const nearest = Math.round(ratio);
    if (Math.abs(ratio - nearest) < 1e-6) return nearest;
    return Math.ceil(ratio - 1e-9);
  }

  function storeKind(item) {
    if (!item || item.status !== 'ok' || item.price_krw == null) return 'missing';
    return item.source === 'coupang' ? 'coupang' : 'other';
  }

  function storeBadge(item) {
    const kind = storeKind(item);
    if (kind === 'coupang') return '<span class="badge coupang">쿠팡</span>';
    if (kind === 'other') return '<span class="badge other">다른 국내몰</span>';
    return '<span class="badge missing">가격 미확인</span>';
  }

  function sellerLine(item) {
    if (!item || storeKind(item) !== 'other') return '';
    return `<p class="portion">${esc(item.seller || '')}</p>`;
  }

  function loadCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
      const items = raw && raw.items ? raw.items : {};
      const cart = {};
      Object.entries(items).forEach(([id, mult]) => {
        const n = Math.floor(Number(mult));
        if (n > 0 && n <= 20) cart[id] = n;
      });
      return cart;
    } catch (err) {
      return {};
    }
  }

  function saveCart() {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify({ items: state.cart }));
    } catch (err) {
      /* private mode or full storage */
    }
  }

  function buildCart() {
    const costs = costById();
    const prices = priceByKey();
    const merged = new Map();
    const unpriced = new Map();
    let usedLines = 0;
    let usedOfficial = 0;
    const selected = [];

    state.recipes.forEach((recipe) => {
      const mult = state.cart[recipe.id] || 0;
      if (mult <= 0) return;
      const cost = costs.get(recipe.id);
      selected.push({ recipe, mult, cost });
      if (cost) usedOfficial += cost.total * mult;
      const pricedNames = new Set(((cost && cost.lines) || []).map((line) => line.name));

      ((cost && cost.lines) || []).forEach((line) => {
        usedLines += line.cost * mult;
        let row = merged.get(line.key);
        if (!row) {
          row = {
            key: line.key,
            qty: 0,
            cost: 0,
            portions: [],
            price: prices.get(line.key) || null
          };
          merged.set(line.key, row);
        }
        row.qty += line.qty * mult;
        row.cost += line.cost * mult;
        row.portions.push({
          recipeName: recipe.name,
          name: line.name,
          amount: line.amount == null ? null : line.amount * mult,
          unit: line.unit
        });
      });

      recipe.ingredients.forEach((ing) => {
        if (pricedNames.has(ing.name)) return;
        let row = unpriced.get(ing.name);
        if (!row) {
          row = { name: ing.name, portions: [] };
          unpriced.set(ing.name, row);
        }
        row.portions.push({
          recipeName: recipe.name,
          amount: ing.amount,
          unit: ing.unit,
          mult
        });
      });
    });

    const priced = [...merged.values()].map((row) => {
      const packageQty = row.price && row.price.package_qty != null ? Number(row.price.package_qty) : null;
      const packages = packageQty ? packagesNeeded(row.qty, packageQty) : 0;
      const purchase = row.price && row.price.price_krw != null ? packages * row.price.price_krw : 0;
      return { ...row, packages, purchase, unit: row.price ? row.price.unit : '' };
    });

    const rank = { coupang: 0, other: 1, missing: 2 };
    priced.sort((a, b) => {
      const byStore = rank[storeKind(a.price)] - rank[storeKind(b.price)];
      if (byStore) return byStore;
      const an = (a.price && a.price.name) || a.key;
      const bn = (b.price && b.price.name) || b.key;
      return an.localeCompare(bn, 'ko');
    });

    const purchaseTotal = priced.reduce((sum, row) => sum + row.purchase, 0);
    return {
      selected,
      priced,
      unpriced: [...unpriced.values()],
      usedLines,
      usedOfficial,
      purchaseTotal
    };
  }

  function goalAccent(goal) {
    if (goal === '벌크업') return '#c24b24';
    if (goal === '고단백') return '#7ea000';
    return '#145c3a';
  }

  function youtubeButton(recipe) {
    const href = shortsUrl(recipe.video_id);
    if (!href) return '';
    const label = `${recipe.name} 유튜브 쇼츠 열기`;
    return `<a class="yt" href="${esc(href)}" target="_blank" rel="noopener noreferrer" data-video-id="${esc(recipe.video_id)}" aria-label="${esc(label)}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#FF0000"/><path d="M10 8.2v7.6L16.2 12 10 8.2z" fill="#fff"/></svg></a>`;
  }

  function renderRecipes() {
    const costs = costById();
    const cards = state.recipes.map((recipe) => {
      const cost = costs.get(recipe.id);
      const macros = recipe.macros || {};
      const servings = (cost && cost.servings) || recipe.servings;
      const inCart = state.cart[recipe.id] || 0;
      const chips = [recipe.base_group, recipe.goal, recipe.flavor, recipe.main_protein]
        .filter(Boolean)
        .map((text) => `<span class="chip">${esc(text)}</span>`)
        .join('');
      const groups = [];
      (recipe.ingredients || []).forEach((ing) => {
        const name = ing.group || '재료';
        let group = groups.find((item) => item.name === name);
        if (!group) {
          group = { name, items: [] };
          groups.push(group);
        }
        group.items.push(ing);
      });
      const ingredientHtml = groups.map((group) => {
        const items = group.items.map((ing) => {
          const note = ing.note ? `<span class="ing-note">${esc(ing.note)}</span>` : '';
          return `<li class="ing"><span class="ing-name">${esc(ing.name)}</span><span class="ing-amt">${esc(formatAmount(ing.amount, ing.unit))}</span>${note}</li>`;
        }).join('');
        return `<p class="group-label">${esc(group.name)}</p><ul>${items}</ul>`;
      }).join('');
      const steps = (recipe.steps || []).map((step) => `<li>${esc(step)}</li>`).join('');
      const tips = (recipe.tips || []).map((tip) => `<li>${esc(tip)}</li>`).join('');
      const piece = macros.piece
        ? `<p class="piece">${esc(macros.piece.per)} ${formatNum(macros.piece.kcal)}kcal · 단백질 ${formatNum(macros.piece.protein_g)}g</p>`
        : '';
      const time = recipe.time && recipe.time.estimate_minutes
        ? `조리 추정 약 ${formatNum(recipe.time.estimate_minutes)}분`
        : '조리 시간 영상에 없음';
      const equipment = (recipe.equipment || []).join(', ');
      const perServing = cost ? cost.per_serving : null;
      const batch = cost ? cost.total : null;

      return `<article class="card" data-recipe-id="${esc(recipe.id)}" data-kcal="${esc(macros.kcal)}" data-protein="${esc(macros.protein_g)}" data-per-serving="${esc(perServing)}" data-batch="${esc(batch)}" data-servings="${esc(servings)}" style="--card-accent:${goalAccent(recipe.goal)}">
        <div class="chips">${chips}</div>
        <div class="title-row">
          <h2>${esc(recipe.name)}</h2>
          ${youtubeButton(recipe)}
        </div>
        <p class="hook">${esc(recipe.hook || '')}</p>
        <div class="macros">
          <div class="macro macro-kcal"><b>${formatNum(macros.kcal)}</b><span>kcal</span></div>
          <div class="macro macro-p"><b>${formatNum(macros.protein_g)}g</b><span>단백질</span></div>
          <div class="macro"><b>${formatNum(macros.carb_g)}g</b><span>탄수</span></div>
          <div class="macro"><b>${formatNum(macros.fat_g)}g</b><span>지방</span></div>
        </div>
        <p class="macro-caption">${esc(macros.per || '1인분')} · ${esc(macros.source || '')}</p>
        ${piece}
        <div class="costs">
          <div class="cost"><span>1인분</span><strong>${won(perServing)}</strong></div>
          <div class="cost alt"><span>${esc(servings)}인분 배치</span><strong>${won(batch)}</strong></div>
        </div>
        <p class="cost-note">재료를 쓴 만큼의 원가입니다. 포장째 사는 금액은 장바구니에 있습니다.</p>
        <p class="meta">${esc(recipe.channel || '')} · ${esc(recipe.published || '')} · ${esc(servings)}인분 · ${esc(time)}</p>
        ${recipe.servings_note ? `<p class="note">${esc(recipe.servings_note)}</p>` : ''}
        <h3 class="section-title">재료 <span>${esc(servings)}인분 총량</span></h3>
        ${ingredientHtml}
        <h3 class="section-title">순서</h3>
        <ol class="steps">${steps}</ol>
        ${equipment ? `<p class="tools">도구 · ${esc(equipment)}</p>` : ''}
        ${tips ? `<details class="memo"><summary>메모</summary><ul>${tips}</ul></details>` : ''}
        <button type="button" class="primary" data-action="add" data-id="${esc(recipe.id)}" data-in-cart="${inCart ? 'true' : 'false'}" data-focus-key="add:${esc(recipe.id)}">${inCart ? `장바구니 ${inCart}배치 · 보러 가기` : '장바구니에 담기'}</button>
      </article>`;
    }).join('');

    return `<p class="lead">요다맨 윤수민 쇼츠 5개. 매크로는 작성자 고정댓글, 금액은 가격 기준일의 재료값입니다. 제목 옆 버튼이 해당 쇼츠로 갑니다.</p><div class="recipe-grid">${cards}</div>`;
  }

  function portionText(row) {
    return row.portions.map((part) => {
      const amount = formatAmount(part.amount, part.unit);
      const who = row.portions.length > 1 ? `${part.recipeName} · ` : '';
      return `${who}${part.name} ${amount}`;
    }).join(' / ');
  }

  function portionIsRedundant(row) {
    if (!row.price || row.portions.length !== 1) return false;
    const part = row.portions[0];
    return part.unit === row.price.unit && part.amount != null && Math.abs(part.amount - row.qty) < 1e-6;
  }

  function renderCart() {
    const built = buildCart();
    const picks = state.recipes.map((recipe) => {
      const mult = state.cart[recipe.id] || 0;
      const checked = mult > 0;
      const shown = checked ? mult : 0;
      const cost = costById().get(recipe.id);
      const servings = ((cost && cost.servings) || recipe.servings || 0) * shown;
      const macros = recipe.macros || {};
      const sub = checked
        ? `${formatNum(cost ? cost.servings : recipe.servings)}인분 × ${shown} = ${formatNum(servings)}인분 · 배치 표기 ${won(cost ? cost.total * shown : null)}`
        : '체크하면 레시피 한 배치가 재료에 더해집니다.';
      return `<li class="pick-card">
        <div class="pick-row">
          <label class="pick-main">
            <input type="checkbox" data-id="${esc(recipe.id)}" data-focus-key="check:${esc(recipe.id)}" ${checked ? 'checked' : ''} aria-label="${esc(recipe.name)} 선택">
            <span><strong>${esc(recipe.name)}</strong><small>${formatNum(macros.kcal)}kcal · 단백질 ${formatNum(macros.protein_g)}g · 1인분 ${won(cost && cost.per_serving)}</small></span>
          </label>
          <div class="stepper">
            <button type="button" data-action="dec" data-id="${esc(recipe.id)}" data-focus-key="dec:${esc(recipe.id)}" aria-label="${esc(recipe.name)} 배수 줄이기">−</button>
            <output aria-label="배치 배수">${shown}</output>
            <button type="button" data-action="inc" data-id="${esc(recipe.id)}" data-focus-key="inc:${esc(recipe.id)}" aria-label="${esc(recipe.name)} 배수 늘리기">+</button>
          </div>
        </div>
        <p class="pick-sub">${sub}</p>
      </li>`;
    }).join('');

    let lines = '';
    if (!built.selected.length) {
      lines = '<p class="empty">레시피를 고르면 같은 재료가 하나로 합쳐집니다.</p>';
    } else {
      const rows = built.priced.map((row) => {
        const item = row.price;
        const name = item ? item.name : row.key;
        const detail = portionIsRedundant(row) ? '' : `<p class="portion">${esc(portionText(row))}</p>`;
        const product = item && item.product ? `<p class="product">${esc(item.product)}</p>` : '';
        const note = item && item.note ? `<p class="note">${esc(item.note)}</p>` : '';
        const link = item && safeUrl(item.url) ? `<a class="out-link" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">상품 페이지</a>` : '';
        const packageText = item && item.package_qty != null ? `${formatNum(item.package_qty)}${esc(item.unit || '')}` : '—';
        const packagePrice = item && item.price_krw != null ? won(item.price_krw) : '가격 없음';
        return `<li class="cart-row" data-key="${esc(row.key)}" data-qty="${esc(row.qty)}" data-packages="${esc(row.packages)}" data-purchase="${esc(row.purchase)}" data-used="${esc(row.cost)}">
          <div class="cart-row-top"><h3>${esc(name)}</h3>${storeBadge(item)}</div>
          ${sellerLine(item)}
          ${product}
          ${detail}
          <dl class="cart-facts">
            <div><dt>필요</dt><dd>${formatNum(row.qty)}${esc(row.unit || '')}</dd></div>
            <div><dt>포장</dt><dd>${packageText}</dd></div>
            <div><dt>포장 가격</dt><dd>${packagePrice}</dd></div>
            <div><dt>이 양 원가</dt><dd>${won(row.cost)}</dd></div>
            <div><dt>구매</dt><dd>${formatNum(row.packages)}포장 · ${won(row.purchase)}</dd></div>
          </dl>
          ${note}
          ${link}
        </li>`;
      }).join('');

      const unpriced = built.unpriced.length
        ? `<h3 class="group-head">가격 없는 재료</h3><ul class="pick-list">${built.unpriced.map((row) => {
          const bits = row.portions.map((part) => {
            const amount = part.amount == null
              ? (part.mult > 1 ? `${part.unit || '약간'} × ${part.mult}` : (part.unit || '약간'))
              : formatAmount(part.amount * part.mult, part.unit);
            return `${part.recipeName} ${amount}`;
          }).join(' / ');
          return `<li class="plain-card"><strong>${esc(row.name)}</strong><p class="portion">${esc(bits)}</p><p class="note">가격표에 없습니다. 금액에 넣지 않았습니다.</p></li>`;
        }).join('')}</ul>`
        : '';

      const rounding = built.usedOfficial !== built.usedLines
        ? `<p class="fine">레시피 카드의 배치 원가를 더하면 ${won(built.usedOfficial)}입니다. 재료 항목을 더하면 ${won(built.usedLines)}이고, 원 단위 반올림으로 ${won(Math.abs(built.usedOfficial - built.usedLines))} 차이가 납니다.</p>`
        : '';

      lines = `<section class="cart-summary" id="cart-summary" data-purchase="${esc(built.purchaseTotal)}" data-used="${esc(built.usedLines)}" data-official="${esc(built.usedOfficial)}">
        <p class="label">장보기 합계 · 포장 단위로 올림</p>
        <p class="big" id="purchase-total">${won(built.purchaseTotal)}</p>
        <div class="summary-grid">
          <div><span class="label">이 양 원가</span><strong id="used-total">${won(built.usedLines)}</strong></div>
          <div><span class="label">고른 레시피</span><strong>${built.selected.length}개</strong></div>
        </div>
        <p class="fine">장보기 합계는 필요한 양보다 포장이 커도 그 포장을 사는 금액입니다. 이 양 원가는 레시피에 넣는 양만큼의 재료값이라 카드의 배치 원가와 맞습니다.</p>
        ${rounding}
      </section>
      <h2 class="section-title">합친 재료 <span>${checkedAt()}</span></h2>
      <ul class="pick-list">${rows}</ul>
      ${unpriced}`;
    }

    return `<div class="cart-layout">
      <section class="cart-picks">
        <h2 class="section-title">만들 레시피 <span>배치 배수</span></h2>
        <div class="actions">
          <button type="button" class="ghost" data-action="all">전부 1배치</button>
          <button type="button" class="ghost" data-action="clear">비우기</button>
          ${built.selected.length ? '<button type="button" class="ghost" data-action="jump">합계 보기</button>' : ''}
        </div>
        <ul class="pick-list">${picks}</ul>
      </section>
      <div class="cart-results">${lines}</div>
    </div>`;
  }

  function renderPrices() {
    const used = new Set((state.computedDoc && state.computedDoc.used_keys) || []);
    const filters = [
      ['all', '전체'],
      ['coupang', '쿠팡'],
      ['other', '다른 국내몰'],
      ['missing', '미확인'],
      ['used', '쓰는 재료']
    ];
    const chips = filters.map(([id, label]) => {
      const pressed = state.priceFilter === id;
      return `<button type="button" data-action="filter" data-filter="${id}" aria-pressed="${pressed ? 'true' : 'false'}">${label}</button>`;
    }).join('');

    const items = state.priceItems.filter((item) => {
      if (state.priceFilter === 'used') return used.has(item.key);
      if (state.priceFilter === 'all') return true;
      return storeKind(item) === state.priceFilter;
    });

    const groups = [
      ['coupang', '쿠팡'],
      ['other', '다른 국내몰'],
      ['missing', '가격 미확인']
    ];

    const body = groups.map(([kind, label]) => {
      const rows = items.filter((item) => storeKind(item) === kind);
      if (!rows.length) return '';
      rows.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
      const cards = rows.map((item) => {
        const unused = used.has(item.key) ? '' : '<div class="chips"><span class="badge unused">이번 5개 레시피에는 없음</span></div>';
        const packageText = item.package_qty != null ? `${formatNum(item.package_qty)}${esc(item.unit || '')}` : '—';
        const unit = item.price_per && item.price_per_value != null
          ? `${esc(item.price_per)}당 ${formatNum(item.price_per_value)}원`
          : '—';
        const link = safeUrl(item.url)
          ? `<a class="out-link" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">상품 페이지</a>`
          : '';
        return `<article class="price-card" data-price-key="${esc(item.key)}">
          <div class="price-head"><h3>${esc(item.name)}</h3><span>${storeBadge(item)}</span></div>
          ${sellerLine(item)}
          ${unused}
          <p class="product">${esc(item.product || '상품명 없음')}</p>
          <dl class="price-facts">
            <div><dt>포장</dt><dd>${packageText}</dd></div>
            <div><dt>가격</dt><dd>${item.price_krw == null ? '가격 없음' : won(item.price_krw)}</dd></div>
            <div><dt>단위 가격</dt><dd>${unit}</dd></div>
            <div><dt>판매처</dt><dd>${esc(item.seller || (kind === 'missing' ? '없음' : ''))}</dd></div>
          </dl>
          ${item.note ? `<p class="note">${esc(item.note)}</p>` : ''}
          ${link}
        </article>`;
      }).join('');
      return `<h2 class="group-head">${label} · ${rows.length}</h2><div class="price-grid">${cards}</div>`;
    }).join('');

    const doc = state.pricesDoc || {};
    return `<section class="callout" id="price-asof">기준일 ${esc(doc.checked_at || '')}. 쇼핑 검색 목록에 뜬 가격입니다.</section>
      <div class="filters" role="group" aria-label="판매처 필터">${chips}</div>
      ${body || '<p class="empty">이 조건의 재료가 없습니다.</p>'}
      <details class="memo plain-card"><summary>가격을 어떻게 찾았나</summary><p>${esc(doc.method || '')}</p><p>${esc(doc.disclaimer || '')}</p></details>`;
  }

  function errorHtml() {
    return `<div class="error"><p>데이터를 불러오지 못했습니다. 한 번 연 적이 있다면 비행기 모드에서도 열려야 하고, 처음이라면 네트워크가 필요합니다.</p><button type="button" class="primary" data-action="retry">다시 시도</button></div>`;
  }

  function updateNav() {
    document.querySelectorAll('[role="tab"]').forEach((button) => {
      const on = button.dataset.tab === state.tab;
      button.setAttribute('aria-selected', on ? 'true' : 'false');
      button.tabIndex = on ? 0 : -1;
    });
    const count = Object.keys(state.cart).length;
    const badge = $('cart-count');
    badge.hidden = count === 0;
    badge.textContent = String(count);
  }

  function updateNet() {
    if (!navigator.onLine) sawOffline = true;
    $('net').hidden = !sawOffline;
    $('path-warn').hidden = pathOk();
  }

  function render(options) {
    const opts = options || {};
    if (!state.ready) return;
    updateNav();
    updateNet();
    $('asof').textContent = checkedAt();
    const panel = $('panel');
    const focusKey = document.activeElement && document.activeElement.dataset
      ? document.activeElement.dataset.focusKey
      : '';
    const y = opts.keepScroll ? window.scrollY : 0;
    if (state.tab === 'cart') panel.innerHTML = renderCart();
    else if (state.tab === 'prices') panel.innerHTML = renderPrices();
    else panel.innerHTML = renderRecipes();
    const tabId = `tab-${state.tab}`;
    panel.setAttribute('aria-labelledby', tabId);
    if (opts.keepScroll) window.scrollTo(0, y);
    if (focusKey && window.CSS && CSS.escape) {
      const next = document.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`);
      if (next) next.focus();
    }
  }

  function setMult(id, next) {
    const recipe = state.recipes.find((item) => item.id === id);
    if (!recipe) return;
    const n = Math.floor(Number(next));
    if (n <= 0) delete state.cart[id];
    else state.cart[id] = Math.min(20, n);
    saveCart();
    render({ keepScroll: true });
  }

  function selectTab(tab, options) {
    if (!TABS.includes(tab)) tab = 'recipes';
    state.tab = tab;
    const nextHash = `#${tab}`;
    if (location.hash !== nextHash) history.replaceState(null, '', nextHash);
    render(options);
    if (!options || !options.keepScroll) window.scrollTo(0, 0);
  }

  function onPanelClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    const id = button.dataset.id;
    if (action === 'add') {
      if (!state.cart[id]) {
        state.cart[id] = 1;
        saveCart();
      }
      selectTab('cart');
      return;
    }
    if (action === 'inc') {
      setMult(id, (state.cart[id] || 0) + 1);
      return;
    }
    if (action === 'dec') {
      setMult(id, (state.cart[id] || 1) - 1);
      return;
    }
    if (action === 'all') {
      state.recipes.forEach((recipe) => {
        if (!state.cart[recipe.id]) state.cart[recipe.id] = 1;
      });
      saveCart();
      render({ keepScroll: true });
      return;
    }
    if (action === 'jump') {
      document.getElementById('cart-summary')?.scrollIntoView({ block: 'start' });
      return;
    }
    if (action === 'clear') {
      state.cart = {};
      saveCart();
      render({ keepScroll: true });
      return;
    }
    if (action === 'filter') {
      state.priceFilter = button.dataset.filter || 'all';
      render({ keepScroll: true });
      return;
    }
    if (action === 'retry') init();
  }

  function onPanelChange(event) {
    const input = event.target;
    if (!input.matches || !input.matches('input[type="checkbox"][data-id]')) return;
    setMult(input.dataset.id, input.checked ? (state.cart[input.dataset.id] || 1) : 0);
  }

  let bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    $('panel').addEventListener('click', onPanelClick);
    $('panel').addEventListener('change', onPanelChange);
    const nav = document.querySelector('.tabs');
    nav.addEventListener('click', (event) => {
      const button = event.target.closest('[data-tab]');
      if (!button) return;
      selectTab(button.dataset.tab);
    });
    nav.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      const tabs = [...nav.querySelectorAll('[role="tab"]')];
      const index = tabs.indexOf(document.activeElement);
      if (index < 0) return;
      event.preventDefault();
      const next = event.key === 'ArrowRight'
        ? tabs[(index + 1) % tabs.length]
        : tabs[(index - 1 + tabs.length) % tabs.length];
      next.focus();
      selectTab(next.dataset.tab);
    });
    window.addEventListener('hashchange', () => {
      const tab = tabFromHash();
      if (TABS.includes(location.hash.replace('#', ''))) selectTab(tab);
    });
    window.addEventListener('online', () => {
      sawOffline = false;
      updateNet();
    });
    window.addEventListener('offline', () => {
      sawOffline = true;
      updateNet();
    });
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'offline') {
          sawOffline = true;
          updateNet();
        }
      });
    }
  }

  async function fetchJson(path) {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(path);
    return response.json();
  }

  async function loadData() {
    const [recipesDoc, pricesDoc, computedDoc] = await Promise.all([
      fetchJson('data/recipes.json'),
      fetchJson('data/prices_coupang.json'),
      fetchJson('data/prices_computed.json')
    ]);
    state.recipesDoc = recipesDoc;
    state.pricesDoc = pricesDoc;
    state.computedDoc = computedDoc;
    state.recipes = Array.isArray(recipesDoc.recipes) ? recipesDoc.recipes : [];
    state.priceItems = Array.isArray(pricesDoc.items) ? pricesDoc.items : [];
    state.ready = true;
  }

  function registerSW() {
    if (!('serviceWorker' in navigator) || !pathOk()) return;
    navigator.serviceWorker.register(`${BASE}sw.js`, {
      scope: BASE,
      updateViaCache: 'none'
    }).catch(() => {});
  }

  async function init() {
    bind();
    updateNet();
    try {
      await loadData();
      state.cart = loadCart();
      const known = new Set(state.recipes.map((recipe) => recipe.id));
      Object.keys(state.cart).forEach((id) => {
        if (!known.has(id)) delete state.cart[id];
      });
      state.tab = tabFromHash();
      render();
      registerSW();
    } catch (err) {
      state.ready = false;
      $('asof').textContent = '가격 기준일을 불러오지 못했습니다';
      $('panel').innerHTML = errorHtml();
    }
  }

  init();
})();
