/* 헬스 레시피북
 * Recipes, macros, and prices are fetched from data/*.json.
 * The screen never invents a recipe or a price.
 */
(function () {
  const BASE = '/health-recipe-app/';
  const STORE_KEY = 'health-recipe-book-v1';
  const TONGS = [3, 4, 5, 6];

  let sawOffline = false;
  const state = {
    recipes: [],
    pricesDoc: null,
    computedDoc: null,
    priceByKey: new Map(),
    costById: new Map(),
    mode: 'batch',
    tab: 'recipes',
    query: '',
    category: 'all',
    tag: 'all',
    cart: {},
    servingsChoice: 6,
    checks: {},
    detailId: null,
    note: false,
    ready: false
  };

  const $ = (id) => document.getElementById(id);

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function formatNum(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '—';
    return new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 }).format(num);
  }

  function formatMacro(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '—';
    const rounded = Math.round(num * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
  }

  function won(value) {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    return `${new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 }).format(Math.round(Number(value)))}원`;
  }

  function formatAmount(amount, unit) {
    if (amount == null || amount === '') return unit || '약간';
    return `${formatNum(amount)}${unit || ''}`;
  }

  function scaleMacro(value, multiplier) {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * multiplier * 10) / 10;
  }

  function shortsUrl(id) {
    return /^[A-Za-z0-9_-]{6,}$/.test(id || '') ? `https://youtube.com/shorts/${id}` : '';
  }

  function dateOnly(text) {
    const match = String(text || '').match(/\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : (text || '알 수 없음');
  }

  function pathOk() {
    return location.pathname.startsWith(BASE);
  }

  function loadStore() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      if (raw.mode === 'serving' || raw.mode === 'batch') state.mode = raw.mode;
      if (TONGS.includes(raw.servingsChoice)) state.servingsChoice = raw.servingsChoice;
      if (raw.cart && typeof raw.cart === 'object') state.cart = raw.cart;
      if (raw.checks && typeof raw.checks === 'object') state.checks = raw.checks;
      if (raw.tab === 'cart' || raw.tab === 'recipes') state.tab = raw.tab;
    } catch (err) {
      /* ignore broken storage */
    }
  }

  function saveStore() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        mode: state.mode,
        servingsChoice: state.servingsChoice,
        cart: state.cart,
        checks: state.checks,
        tab: state.tab
      }));
    } catch (err) {
      /* private mode */
    }
  }

  function costOf(recipe) {
    return state.costById.get(recipe.id) || null;
  }

  function baseServings(recipe) {
    const cost = costOf(recipe);
    return (cost && cost.servings) || recipe.servings || 1;
  }

  function activeServings() {
    return state.mode === 'serving' ? 1 : state.servingsChoice;
  }

  function factorFor(recipe) {
    return activeServings() / baseServings(recipe);
  }

  function categories() {
    const present = new Set(state.recipes.map((recipe) => recipe.base_group).filter(Boolean));
    const preferred = ['밥·덮밥', '파스타', '랩·부리또'];
    const ordered = preferred.filter((name) => present.has(name));
    state.recipes.forEach((recipe) => {
      if (recipe.base_group && !ordered.includes(recipe.base_group)) ordered.push(recipe.base_group);
    });
    return ordered;
  }

  function tags() {
    const counts = new Map();
    state.recipes.forEach((recipe) => {
      (recipe.ingredients || []).forEach((ing) => {
        if (!ing.name || ing.name === '소금' || ing.name === '후추') return;
        counts.set(ing.name, (counts.get(ing.name) || 0) + 1);
      });
    });
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))
      .map(([name]) => name);
  }

  function filteredRecipes() {
    const q = state.query.trim().toLowerCase();
    return state.recipes.filter((recipe) => {
      if (state.category !== 'all' && recipe.base_group !== state.category) return false;
      if (state.tag !== 'all') {
        const hit = (recipe.ingredients || []).some((ing) => ing.name === state.tag);
        if (!hit) return false;
      }
      if (!q) return true;
      const hay = [
        recipe.name,
        recipe.hook,
        recipe.base_group,
        recipe.flavor,
        ...(recipe.ingredients || []).map((ing) => ing.name)
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  function selectedRecipes() {
    return state.recipes.filter((recipe) => state.cart[recipe.id]);
  }

  function buildCart() {
    const merged = new Map();
    const unpriced = new Map();
    selectedRecipes().forEach((recipe) => {
      const cost = costOf(recipe);
      const factor = factorFor(recipe);
      const pricedNames = new Set(((cost && cost.lines) || []).map((line) => line.name));
      ((cost && cost.lines) || []).forEach((line) => {
        let row = merged.get(line.key);
        if (!row) {
          row = {
            key: line.key,
            qty: 0,
            cost: 0,
            portions: [],
            price: state.priceByKey.get(line.key) || null
          };
          merged.set(line.key, row);
        }
        row.qty += line.qty * factor;
        row.cost += line.cost * factor;
        row.portions.push({
          name: line.name,
          amount: line.amount == null ? null : line.amount * factor,
          unit: line.unit
        });
      });
      (recipe.ingredients || []).forEach((ing) => {
        if (pricedNames.has(ing.name)) return;
        let row = unpriced.get(ing.name);
        if (!row) {
          row = { name: ing.name, portions: [] };
          unpriced.set(ing.name, row);
        }
        row.portions.push({
          amount: ing.amount == null ? null : ing.amount * factor,
          unit: ing.unit,
          recipeName: recipe.name
        });
      });
    });
    return { rows: [...merged.values()], unpriced: [...unpriced.values()] };
  }

  function needLabel(row) {
    const units = new Set(row.portions.map((part) => part.unit));
    if (units.size === 1 && row.portions.every((part) => part.amount != null)) {
      const sum = row.portions.reduce((total, part) => total + part.amount, 0);
      return formatAmount(sum, [...units][0]);
    }
    const unit = row.price ? row.price.unit : '';
    return formatAmount(row.qty, unit);
  }

  function packageLabel(item) {
    if (!item || item.price_krw == null) return '가격표에 없음';
    const size = item.package_qty == null ? '' : `${formatNum(item.package_qty)}${item.unit || ''}`;
    const name = item.name || '';
    const qtyText = item.package_qty == null ? '' : String(item.package_qty);
    const already = size && (name.includes(qtyText) || name.includes(formatNum(item.package_qty)));
    const head = !size || already ? name : `${name} ${size}`;
    const seller = item.source === 'coupang' ? '' : ` · ${item.seller || '다른 국내몰'}`;
    return `${head} · ${won(item.price_krw)}${seller}`.replace(/\s+/g, ' ').trim();
  }

  function youtubeButton(recipe) {
    const href = shortsUrl(recipe.video_id);
    if (!href) return '';
    return `<a class="yt" href="${esc(href)}" target="_blank" rel="noopener noreferrer" data-video-id="${esc(recipe.video_id)}" aria-label="${esc(recipe.name)} 유튜브 쇼츠 열기"><svg viewBox="0 0 48 36" aria-hidden="true"><rect width="48" height="36" rx="8" fill="#ff2d2d"/><path d="M19 9.5v17l15-8.5z" fill="#fff"/></svg></a>`;
  }

  function macroLine(recipe, multiplier) {
    const macros = recipe.macros || {};
    const kcal = scaleMacro(macros.kcal, multiplier);
    const carb = scaleMacro(macros.carb_g, multiplier);
    const protein = scaleMacro(macros.protein_g, multiplier);
    const fat = scaleMacro(macros.fat_g, multiplier);
    return `${formatMacro(kcal)} kcal&nbsp;&nbsp;탄 ${formatMacro(carb)}g&nbsp;&nbsp;단 ${formatMacro(protein)}g&nbsp;&nbsp;지 ${formatMacro(fat)}g`;
  }

  function renderRecipes() {
    const cats = categories();
    const tagList = tags();
    const list = filteredRecipes();
    const catChips = ['all', ...cats].map((cat) => {
      const label = cat === 'all' ? '전체' : cat;
      const on = state.category === cat;
      return `<button type="button" class="chip cat" data-action="category" data-value="${esc(cat)}" aria-pressed="${on ? 'true' : 'false'}">${esc(label)}</button>`;
    }).join('');
    const tagChips = ['all', ...tagList].map((tag) => {
      const label = tag === 'all' ? '전체' : `#${tag}`;
      const on = state.tag === tag;
      return `<button type="button" class="chip tag" data-action="tag" data-value="${esc(tag)}" aria-pressed="${on ? 'true' : 'false'}">${esc(label)}</button>`;
    }).join('');
    const cards = list.map((recipe) => {
      const cost = costOf(recipe);
      const macros = recipe.macros || {};
      const servings = baseServings(recipe);
      const showBatch = state.mode === 'batch';
      const multiplier = showBatch ? servings : 1;
      const protein = scaleMacro(macros.protein_g, multiplier);
      const pill = showBatch
        ? `밀프랩 ${formatNum(servings)}통 · 단백질 ${formatNum(protein)}g`
        : `1인분 · 단백질 ${formatNum(protein)}g`;
      const mainCost = showBatch ? (cost && cost.total) : (cost && cost.per_serving);
      const subCost = showBatch ? (cost && cost.per_serving) : (cost && cost.total);
      const subLabel = showBatch
        ? `(1통 ${won(subCost)})`
        : `(${formatNum(servings)}통 ${won(subCost)})`;
      const inCart = Boolean(state.cart[recipe.id]);
      const tongLabel = state.mode === 'serving' ? 1 : state.servingsChoice;
      return `<article class="rcard" data-recipe-id="${esc(recipe.id)}" data-kcal="${esc(macros.kcal)}" data-protein="${esc(macros.protein_g)}" data-servings="${esc(servings)}" data-batch="${esc(cost && cost.total)}" data-per-serving="${esc(cost && cost.per_serving)}" data-action="open" data-id="${esc(recipe.id)}">
        <div class="rcard-top">
          <span class="cat">${esc(recipe.base_group || '')}</span>
          <span class="pill">${esc(pill)}</span>
        </div>
        <div class="rcard-title">
          <h2>${esc(recipe.name)}</h2>
          ${youtubeButton(recipe)}
        </div>
        <p class="desc">${esc(recipe.hook || '')}</p>
        <p class="macros">${macroLine(recipe, multiplier)}</p>
        <div class="rcard-foot">
          <p class="price">${won(mainCost)} <small>${subLabel}</small></p>
          <button type="button" class="add${inCart ? ' in' : ''}" data-action="cart" data-id="${esc(recipe.id)}" data-focus-key="cart:${esc(recipe.id)}">${inCart ? `담김 (${tongLabel}통)` : '+ 장바구니'}</button>
        </div>
      </article>`;
    }).join('');

    const grid = list.length
      ? `<div class="grid">${cards}</div>`
      : '<p class="empty">조건에 맞는 레시피가 없습니다.</p>';

    const html = `<div class="toolbar">
        <input class="search" id="search" type="search" enterkeyhint="search" placeholder="메뉴, 닭가슴살, 파스타 검색" value="${esc(state.query)}" aria-label="레시피 검색">
        ${modeToggle()}
      </div>
      <div class="scroller" aria-label="분류">${catChips}</div>
      <div class="scroller" aria-label="재료">
        <span class="tag-label">재료</span>
        ${tagChips}
      </div>
      ${grid}`;
    return { html, cards: list };
  }

  function modeToggle() {
    return `<div class="toggle" role="group" aria-label="표시 기준">
      <button type="button" data-action="mode" data-value="serving" aria-pressed="${state.mode === 'serving' ? 'true' : 'false'}">1인분</button>
      <button type="button" data-action="mode" data-value="batch" aria-pressed="${state.mode === 'batch' ? 'true' : 'false'}">대용량(밀프랩)</button>
    </div>`;
  }

  function renderCart() {
    const built = buildCart();
    const n = activeServings();
    const tongs = TONGS.map((value) => {
      const on = state.mode === 'batch' && state.servingsChoice === value;
      const disabled = state.mode === 'serving' ? 'disabled' : '';
      return `<button type="button" data-action="tong" data-value="${value}" aria-pressed="${on ? 'true' : 'false'}" ${disabled}>${value}통</button>`;
    }).join('');
    if (!selectedRecipes().length) {
      return `<div class="cart-head">${modeToggle()}<div class="tongs" aria-label="통 수">${tongs}</div></div>
        <p class="empty">담긴 레시피가 없습니다. 레시피에서 장바구니에 담아 주세요.</p>`;
    }
    const rows = built.rows.map((row) => {
      const checked = Boolean(state.checks[row.key]);
      const name = row.portions.length === 1 ? row.portions[0].name : ((row.price && row.price.name) || row.key);
      return `<li class="ing-row${checked ? ' done' : ''}" data-key="${esc(row.key)}" data-cost="${esc(Math.round(row.cost))}" data-qty="${esc(row.qty)}">
        <label class="ing-main">
          <input type="checkbox" data-action="check" data-key="${esc(row.key)}" ${checked ? 'checked' : ''} aria-label="${esc(name)} 체크">
          <span>
            <span class="iname">${esc(name)}</span>
            <span class="ipack">${esc(packageLabel(row.price))}</span>
          </span>
        </label>
        <span class="ing-side">
          <span class="need">${esc(needLabel(row))}</span>
          <span class="icost">${won(row.cost)}</span>
        </span>
      </li>`;
    }).join('');
    const extras = built.unpriced.map((row) => {
      const amount = row.portions.map((part) => formatAmount(part.amount, part.unit)).join(', ');
      return `<li class="ing-row" data-key="unpriced:${esc(row.name)}">
        <span class="ing-main"><span><span class="iname">${esc(row.name)}</span><span class="ipack">가격표에 없음</span></span></span>
        <span class="ing-side"><span class="need">${esc(amount)}</span><span class="icost">—</span></span>
      </li>`;
    }).join('');
    const remaining = built.rows.reduce((sum, row) => sum + (state.checks[row.key] ? 0 : row.cost), 0);
    const all = built.rows.reduce((sum, row) => sum + row.cost, 0);
    const extra = Math.round(all) !== Math.round(remaining)
      ? `<p>전체 ${won(all)} 중 체크한 재료를 뺐습니다.</p>`
      : '<p>넣은 양만큼의 원가입니다. 포장째 사면 더 들 수 있습니다.</p>';
    return `<div class="cart-head">
        ${modeToggle()}
        <div class="tongs" aria-label="통 수">${tongs}</div>
      </div>
      <div class="cart-title-row">
        <h2 class="cart-title">재료 &amp; 쿠팡 예상 원가 (${formatNum(n)}인분)</h2>
        <button type="button" class="reset" data-action="reset-checks">체크 초기화</button>
      </div>
      <ul>${rows}${extras}</ul>
      <div class="total" id="cart-total" data-remaining="${esc(Math.round(remaining))}" data-all="${esc(Math.round(all))}">
        <div><span>합계</span>${extra}</div>
        <strong>${won(remaining)}</strong>
      </div>`;
  }

  function renderDetail(recipe) {
    const servings = baseServings(recipe);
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
    const ingredients = groups.map((group) => {
      const lines = group.items.map((ing) => {
        const per = ing.amount == null ? (ing.unit || '약간') : formatAmount(ing.amount / servings, ing.unit);
        const note = ing.note ? `<span class="sub">${esc(ing.note)}</span>` : '';
        return `<li class="ing-line"><span>${esc(ing.name)}</span><b>${esc(formatAmount(ing.amount, ing.unit))}</b><b>${esc(per)}</b>${note}</li>`;
      }).join('');
      return `<h3 class="block-title">${esc(group.name)}</h3><ul>${lines}</ul>`;
    }).join('');
    const steps = (recipe.steps || []).map((step) => `<li>${esc(step)}</li>`).join('');
    const tips = (recipe.tips || []).map((tip) => `<li>${esc(tip)}</li>`).join('');
    const macros = recipe.macros || {};
    $('sheet').innerHTML = `<div class="sheet-card">
      <button type="button" class="back" data-action="close">닫기</button>
      <div class="sheet-title">
        <h2>${esc(recipe.name)}</h2>
        ${youtubeButton(recipe)}
      </div>
      <p class="desc" style="-webkit-line-clamp:4">${esc(recipe.hook || '')}</p>
      <p class="macros">${macroLine(recipe, 1)} · ${esc(macros.per || '1인분')} · ${esc(macros.source || '')}</p>
      ${recipe.servings_note ? `<p class="memo">${esc(recipe.servings_note)}</p>` : ''}
      <h3 class="block-title">재료 <span style="color:#8d877e;font-size:13px">${formatNum(servings)}인분 총량 · 오른쪽은 1인분</span></h3>
      ${ingredients}
      <h3 class="block-title">순서</h3>
      <ol class="steps">${steps}</ol>
      ${(recipe.equipment || []).length ? `<p class="memo">도구 · ${esc(recipe.equipment.join(', '))}</p>` : ''}
      ${tips ? `<h3 class="block-title">메모</h3><ul class="memo">${tips}</ul>` : ''}
    </div>`;
    $('sheet').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeSheet() {
    state.detailId = null;
    $('sheet').hidden = true;
    $('sheet').innerHTML = '';
    document.body.style.overflow = '';
  }

  function updateChrome(visibleCount) {
    const cartCount = selectedRecipes().length;
    $('count-pill').textContent = `${state.recipes.length}개`;
    $('recipe-badge').textContent = String(visibleCount);
    $('cart-badge').textContent = String(cartCount);
    document.querySelectorAll('.seg-btn').forEach((button) => {
      const on = button.dataset.tab === state.tab;
      button.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const when = dateOnly((state.pricesDoc && state.pricesDoc.checked_at) || (state.computedDoc && state.computedDoc.checked_at));
    $('asof').textContent = `쿠팡 기준일: ${when}`;
    $('refresh-note').hidden = !state.note;
    if (!navigator.onLine) sawOffline = true;
    $('net').hidden = !sawOffline;
  }

  function render(options) {
    if (!state.ready) return;
    const keepScroll = Boolean(options && options.keepScroll);
    const y = keepScroll ? window.scrollY : 0;
    const focusKey = document.activeElement && document.activeElement.dataset
      ? document.activeElement.dataset.focusKey
      : '';
    const panel = $('panel');
    if (state.tab === 'cart') {
      panel.innerHTML = renderCart();
      updateChrome(filteredRecipes().length);
    } else {
      const view = renderRecipes();
      panel.innerHTML = view.html;
      updateChrome(view.cards.length);
    }
    panel.setAttribute('aria-labelledby', `tab-${state.tab}`);
    if (focusKey && window.CSS && CSS.escape) {
      const next = document.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`);
      if (next) next.focus();
    }
    if (keepScroll) window.scrollTo(0, y);
  }

  function setTab(tab) {
    state.tab = tab === 'cart' ? 'cart' : 'recipes';
    saveStore();
    render();
    window.scrollTo(0, 0);
  }

  function onClick(event) {
    if (event.target.id === 'sheet') {
      closeSheet();
      return;
    }
    if (event.target.closest('a')) return;
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'open') {
      state.detailId = button.dataset.id;
      const recipe = state.recipes.find((item) => item.id === state.detailId);
      if (recipe) renderDetail(recipe);
      return;
    }
    if (action === 'close') {
      closeSheet();
      return;
    }
    if (action === 'cart') {
      const id = button.dataset.id;
      if (state.cart[id]) delete state.cart[id];
      else state.cart[id] = true;
      saveStore();
      render({ keepScroll: true });
      return;
    }
    if (action === 'mode') {
      state.mode = button.dataset.value === 'serving' ? 'serving' : 'batch';
      saveStore();
      render({ keepScroll: true });
      return;
    }
    if (action === 'category') {
      state.category = button.dataset.value || 'all';
      render();
      return;
    }
    if (action === 'tag') {
      state.tag = button.dataset.value || 'all';
      render();
      return;
    }
    if (action === 'tong') {
      const value = Number(button.dataset.value);
      if (TONGS.includes(value)) state.servingsChoice = value;
      state.mode = 'batch';
      saveStore();
      render({ keepScroll: true });
      return;
    }
    if (action === 'reset-checks') {
      state.checks = {};
      saveStore();
      render({ keepScroll: true });
    }
  }

  function onChange(event) {
    const input = event.target;
    if (!input.matches || !input.matches('input[data-action="check"]')) return;
    if (input.checked) state.checks[input.dataset.key] = true;
    else delete state.checks[input.dataset.key];
    saveStore();
    render({ keepScroll: true });
  }

  function onInput(event) {
    if (event.target.id !== 'search') return;
    state.query = event.target.value;
    if (event.isComposing) return;
    const caret = event.target.selectionStart;
    render();
    const search = $('search');
    if (search) {
      search.focus();
      if (caret != null) search.setSelectionRange(caret, caret);
    }
  }

  let bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    document.body.addEventListener('click', onClick);
    document.body.addEventListener('change', onChange);
    document.body.addEventListener('input', onInput);
    document.body.addEventListener('compositionend', (event) => {
      if (event.target.id !== 'search') return;
      state.query = event.target.value;
      render();
      const search = $('search');
      if (search) search.focus();
    });
    document.querySelector('.seg').addEventListener('click', (event) => {
      const button = event.target.closest('[data-tab]');
      if (button) setTab(button.dataset.tab);
    });
    $('refresh').addEventListener('click', () => {
      state.note = !state.note;
      $('refresh-note').hidden = !state.note;
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeSheet();
    });
    window.addEventListener('online', () => {
      sawOffline = false;
      if ($('net')) $('net').hidden = true;
    });
    window.addEventListener('offline', () => {
      sawOffline = true;
      if ($('net')) $('net').hidden = false;
    });
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'offline') {
          sawOffline = true;
          if ($('net')) $('net').hidden = false;
        }
      });
    }
  }

  async function fetchJson(path) {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(path);
    return response.json();
  }

  function registerSW() {
    if (!('serviceWorker' in navigator) || !pathOk()) return;
    navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE, updateViaCache: 'none' }).catch(() => {});
  }

  async function init() {
    bind();
    try {
      const [recipesDoc, pricesDoc, computedDoc] = await Promise.all([
        fetchJson('data/recipes.json'),
        fetchJson('data/prices_coupang.json'),
        fetchJson('data/prices_computed.json')
      ]);
      state.recipes = Array.isArray(recipesDoc.recipes) ? recipesDoc.recipes : [];
      state.pricesDoc = pricesDoc;
      state.computedDoc = computedDoc;
      state.priceByKey = new Map((pricesDoc.items || []).map((item) => [item.key, item]));
      state.costById = new Map((computedDoc.recipes || []).map((item) => [item.id, item]));
      loadStore();
      const known = new Set(state.recipes.map((recipe) => recipe.id));
      Object.keys(state.cart).forEach((id) => {
        if (!known.has(id)) delete state.cart[id];
      });
      state.ready = true;
      render();
      registerSW();
    } catch (err) {
      $('asof').textContent = '쿠팡 기준일: 불러오지 못함';
      $('panel').innerHTML = '<p class="empty">데이터를 불러오지 못했습니다. 한 번 연 뒤에는 오프라인에서도 열리고, 처음이라면 네트워크가 필요합니다.</p>';
    }
  }

  init();
})();
