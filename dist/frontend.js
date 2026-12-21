const STORAGE_QUERY = 'lqs_last_query_v1';
const STORAGE_BOOKS = 'lqs_cached_books_v1';
const STORAGE_PINS = 'lqs_pinned_books_v1';
const STORAGE_AUTORESTORE = 'lqs_autorestore_v1';

function readStr(key, fallback = '') {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch {
    return fallback;
  }
}

function writeStr(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch {}
}

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

function cleanLabel(text) {
  return String(text || '')
    .replace(/^[\s✓✔•]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function setReactInputValue(input, nextValue) {
  const prevValue = input.value;
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(input, nextValue);
  } else {
    input.value = nextValue;
  }
  const tracker = input._valueTracker;
  if (tracker) {
    tracker.setValue(prevValue);
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function isVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function setup(ctx) {
  let savedQuery = readStr(STORAGE_QUERY, '');
  let cachedBooks = readJSON(STORAGE_BOOKS, []);
  let pinnedBooks = readJSON(STORAGE_PINS, []);
  let autoRestore = readStr(STORAGE_AUTORESTORE, '1') !== '0';

  if (!Array.isArray(cachedBooks)) cachedBooks = [];
  if (!Array.isArray(pinnedBooks)) pinnedBooks = [];

  let activeDrawerTab = null;
  let sheetOpen = false;
  let activeInput = null;
  let activePopover = null;
  let currentActiveBook = '';
  let lastKnownQueryText = '';
  let pendingRaf = 0;
  let suppressSaveUntil = 0;
  let kbInset = 0;
  let vpHeight = window.innerHeight;
  let selectTimer = null;

  const removeStyle = ctx.dom.addStyle(`
    /* --- Patch pada dropdown Lorebook bawaan --- */
    .lqs-popover {
      overscroll-behavior: contain !important;
      max-height: min(72vh, calc(var(--lqs-vp-h, 100vh) - 90px)) !important;
    }

    .lqs-sticky-head {
      position: sticky !important;
      top: 0 !important;
      z-index: 6 !important;
      background: var(--lumiverse-bg-elevated, #1a1512) !important;
      padding-bottom: 4px !important;
    }

    .lqs-list-scroll {
      overflow-y: auto !important;
      overscroll-behavior: contain !important;
      -webkit-overflow-scrolling: touch !important;
      touch-action: pan-y !important;
    }

    .lqs-popover [role="option"],
    .lqs-popover [cmdk-item],
    .lqs-popover button,
    .lqs-popover li {
      white-space: normal !important;
      word-break: break-word !important;
      overflow: visible !important;
      text-overflow: unset !important;
      line-height: 1.32 !important;
      height: auto !important;
      min-height: 40px !important;
    }

    .lqs-popover [role="option"] *,
    .lqs-popover [cmdk-item] *,
    .lqs-popover button *,
    .lqs-popover li * {
      white-space: normal !important;
      overflow: visible !important;
      text-overflow: unset !important;
    }

    /* --- UI ekstensi (terpisah dari pohon React dropdown) --- */
    #lqs-root {
      --lqs-bg: var(--lumiverse-bg, #120f0d);
      --lqs-surface: var(--lumiverse-bg-elevated, #1d1815);
      --lqs-text: var(--lumiverse-text, #f0e8df);
      --lqs-accent: var(--lumiverse-primary, #d8bfa4);
      --lqs-border: rgba(255, 255, 255, 0.14);
      --lqs-muted: rgba(240, 232, 223, 0.65);
      font-family: inherit;
      color: var(--lqs-text);
    }

    #lqs-root * {
      box-sizing: border-box;
    }

    .lqs-fab {
      position: fixed;
      right: 14px;
      bottom: calc(18px + var(--lqs-kb-inset, 0px));
      z-index: 9990;
      display: none;
      align-items: center;
      gap: 6px;
      padding: 9px 14px;
      border-radius: 999px;
      border: 1px solid var(--lqs-border);
      background: var(--lqs-surface);
      color: var(--lqs-text);
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
      cursor: pointer;
      touch-action: manipulation;
    }

    .lqs-fab.is-visible {
      display: inline-flex;
    }

    .lqs-bar {
      position: fixed;
      left: 12px;
      right: 12px;
      bottom: calc(12px + var(--lqs-kb-inset, 0px));
      z-index: 9992;
      display: none;
      align-items: center;
      gap: 6px;
      padding: 7px 9px;
      border-radius: 12px;
      border: 1px solid var(--lqs-border);
      background: var(--lqs-surface);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.52);
    }

    .lqs-bar.is-visible {
      display: flex;
    }

    .lqs-bar-label {
      flex: 1;
      min-width: 0;
      font-size: 12px;
      color: var(--lqs-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .lqs-btn {
      border: 1px solid var(--lqs-border);
      background: rgba(255, 255, 255, 0.06);
      color: var(--lqs-text);
      border-radius: 8px;
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      flex-shrink: 0;
      min-height: 32px;
      touch-action: manipulation;
    }

    .lqs-btn.is-active {
      border-color: var(--lqs-accent);
      color: var(--lqs-accent);
    }

    .lqs-backdrop {
      position: fixed;
      inset: 0;
      z-index: 9994;
      display: none;
      background: rgba(0, 0, 0, 0.6);
    }

    .lqs-backdrop.is-open {
      display: block;
    }

    .lqs-sheet {
      position: fixed;
      left: 0;
      right: 0;
      bottom: var(--lqs-kb-inset, 0px);
      z-index: 9995;
      display: none;
      flex-direction: column;
      max-height: min(82vh, calc(var(--lqs-vp-h, 100vh) - 24px));
      background: var(--lqs-surface);
      border-top: 1px solid var(--lqs-border);
      border-radius: 18px 18px 0 0;
      box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.6);
      overflow: hidden;
    }

    .lqs-sheet.is-open {
      display: flex;
    }

    .lqs-sheet-head {
      flex-shrink: 0;
      padding: 12px 14px 10px;
      border-bottom: 1px solid var(--lqs-border);
      background: var(--lqs-surface);
    }

    .lqs-sheet-title-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }

    .lqs-sheet-title {
      font-size: 15px;
      font-weight: 700;
      color: var(--lqs-text);
    }

    .lqs-sheet-tools {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .lqs-search-wrap {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .lqs-search-input {
      flex: 1;
      min-width: 0;
      height: 40px;
      padding: 0 12px;
      border-radius: 10px;
      border: 1px solid var(--lqs-border);
      background: var(--lqs-bg);
      color: var(--lqs-text);
      font-size: 14px;
      outline: none;
    }

    .lqs-search-input:focus {
      border-color: var(--lqs-accent);
    }

    .lqs-sheet-meta {
      margin-top: 6px;
      font-size: 11px;
      color: var(--lqs-muted);
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }

    .lqs-sheet-list {
      flex: 1;
      min-height: 140px;
      overflow-y: auto;
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
      touch-action: pan-y;
      padding: 8px 10px 18px;
    }

    .lqs-item {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: rgba(255, 255, 255, 0.03);
    }

    .lqs-item.is-current {
      border-color: var(--lqs-accent);
      background: rgba(216, 191, 164, 0.12);
    }

    .lqs-item-pick {
      flex: 1;
      min-width: 0;
      text-align: left;
      padding: 11px 12px;
      background: transparent;
      border: none;
      color: var(--lqs-text);
      font-size: 14px;
      line-height: 1.35;
      word-break: break-word;
      cursor: pointer;
      touch-action: manipulation;
    }

    .lqs-item-pin {
      width: 40px;
      height: 40px;
      border: none;
      background: transparent;
      color: var(--lqs-muted);
      font-size: 17px;
      cursor: pointer;
      flex-shrink: 0;
      touch-action: manipulation;
    }

    .lqs-item-pin.is-pinned {
      color: var(--lqs-accent);
    }

    .lqs-empty {
      padding: 20px 12px;
      text-align: center;
      font-size: 13px;
      color: var(--lqs-muted);
      line-height: 1.5;
    }
  `);

  const injectedWrapper = ctx.dom.inject('body', '<div id="lqs-root"></div>');
  const root = injectedWrapper.querySelector('#lqs-root') || injectedWrapper;

  function applyViewportVars() {
    root.style.setProperty('--lqs-kb-inset', `${kbInset}px`);
    root.style.setProperty('--lqs-vp-h', `${vpHeight}px`);
    document.documentElement.style.setProperty('--lqs-vp-h', `${vpHeight}px`);
  }

  // Build floating button
  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'lqs-fab';
  fab.textContent = '⌕ Lore';
  fab.setAttribute('aria-label', 'Buka Quick Search Lorebook');

  // Build helper bar when native dropdown is open
  const bar = document.createElement('div');
  bar.className = 'lqs-bar';

  const barLabel = document.createElement('span');
  barLabel.className = 'lqs-bar-label';

  const barRestoreBtn = document.createElement('button');
  barRestoreBtn.type = 'button';
  barRestoreBtn.className = 'lqs-btn';
  barRestoreBtn.title = 'Otomatis isi ulang pencarian terakhir saat dropdown dibuka';

  const barClearBtn = document.createElement('button');
  barClearBtn.type = 'button';
  barClearBtn.className = 'lqs-btn';
  barClearBtn.textContent = '× Clear';

  const barSheetBtn = document.createElement('button');
  barSheetBtn.type = 'button';
  barSheetBtn.className = 'lqs-btn is-active';
  barSheetBtn.textContent = 'Full List';

  bar.append(barLabel, barRestoreBtn, barClearBtn, barSheetBtn);

  // Build bottom sheet
  const backdrop = document.createElement('div');
  backdrop.className = 'lqs-backdrop';

  const sheet = document.createElement('div');
  sheet.className = 'lqs-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Quick Search Lorebook');

  const sheetHead = document.createElement('div');
  sheetHead.className = 'lqs-sheet-head';

  const titleRow = document.createElement('div');
  titleRow.className = 'lqs-sheet-title-row';

  const titleEl = document.createElement('div');
  titleEl.className = 'lqs-sheet-title';
  titleEl.textContent = 'Quick Search Lorebook';

  const toolsEl = document.createElement('div');
  toolsEl.className = 'lqs-sheet-tools';

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'lqs-btn';
  refreshBtn.textContent = 'Sync';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'lqs-btn';
  closeBtn.textContent = 'Tutup';

  toolsEl.append(refreshBtn, closeBtn);
  titleRow.append(titleEl, toolsEl);

  const searchWrap = document.createElement('div');
  searchWrap.className = 'lqs-search-wrap';

  const sheetInput = document.createElement('input');
  sheetInput.type = 'search';
  sheetInput.className = 'lqs-search-input';
  sheetInput.placeholder = 'Cari lorebook (nggak bakal ilang pas scroll)...';
  sheetInput.autocomplete = 'off';
  sheetInput.value = savedQuery;

  const sheetClearBtn = document.createElement('button');
  sheetClearBtn.type = 'button';
  sheetClearBtn.className = 'lqs-btn';
  sheetClearBtn.textContent = '×';
  sheetClearBtn.setAttribute('aria-label', 'Hapus pencarian');

  searchWrap.append(sheetInput, sheetClearBtn);

  const metaEl = document.createElement('div');
  metaEl.className = 'lqs-sheet-meta';
  const countEl = document.createElement('span');
  const statusEl = document.createElement('span');
  metaEl.append(countEl, statusEl);

  sheetHead.append(titleRow, searchWrap, metaEl);

  const listEl = document.createElement('div');
  listEl.className = 'lqs-sheet-list';

  sheet.append(sheetHead, listEl);
  root.append(fab, bar, backdrop, sheet);

  function findSearchInput() {
    const inputs = document.querySelectorAll(
      'input[placeholder*="Search world books" i], input[placeholder*="world book" i], input[placeholder*="Search lorebook" i]'
    );
    for (const el of inputs) {
      if (root.contains(el)) continue;
      if (isVisible(el)) return el;
    }
    return null;
  }

  function hasNewEntryButton(scope) {
    const btns = scope.querySelectorAll('button');
    for (const b of btns) {
      if (root.contains(b)) continue;
      if (/^\+?\s*new entry$/i.test((b.textContent || '').trim()) && isVisible(b)) {
        return b;
      }
    }
    return null;
  }

  function isLorebookPanelVisible() {
    if (activeDrawerTab === 'lorebook') return true;
    if (findSearchInput()) return true;
    if (!hasNewEntryButton(document)) return false;
    const headings = document.querySelectorAll('h1, h2, h3, h4, div, span');
    for (const h of headings) {
      if (root.contains(h)) continue;
      if (h.children.length === 0 && (h.textContent || '').trim() === 'Lorebook' && isVisible(h)) {
        return true;
      }
    }
    return false;
  }

  function findPopoverRoot(input) {
    let node = input.parentElement;
    let best = node;
    for (let depth = 0; depth < 8 && node && node !== document.body; depth += 1) {
      const rect = node.getBoundingClientRect();
      if (rect.height >= window.innerHeight * 0.92 || hasNewEntryButton(node)) {
        break;
      }
      if (node.querySelector('button, [role="option"], [cmdk-item], li')) {
        best = node;
      }
      const cs = window.getComputedStyle(node);
      if (
        cs.position === 'fixed' ||
        cs.position === 'absolute' ||
        node.getAttribute('role') === 'listbox' ||
        node.hasAttribute('data-radix-popper-content-wrapper')
      ) {
        if (rect.height > 80 && node.querySelector('button, [role="option"], [cmdk-item], li')) {
          best = node;
          break;
        }
      }
      node = node.parentElement;
    }
    return best;
  }

  function tagPopover(popover, input) {
    if (!popover || !input) return;
    popover.classList.add('lqs-popover');

    let head = input.parentElement;
    while (head && head.parentElement && head.parentElement !== popover && head.parentElement.contains(input)) {
      const ps = window.getComputedStyle(head.parentElement);
      if (ps.overflowY === 'auto' || ps.overflowY === 'scroll') break;
      head = head.parentElement;
    }
    if (head && head !== popover) {
      head.classList.add('lqs-sticky-head');
    }

    const candidates = popover.querySelectorAll('div, ul');
    for (const el of candidates) {
      if (el.contains(input)) continue;
      if (el.matches('button, [role="option"], [cmdk-item], li')) continue;
      const cs = window.getComputedStyle(el);
      if (
        cs.overflowY === 'auto' ||
        cs.overflowY === 'scroll' ||
        (el.children.length >= 2 && el.scrollHeight > el.clientHeight + 4)
      ) {
        el.classList.add('lqs-list-scroll');
      }
    }
  }

  function getOptionElements(popover, input) {
    if (!popover) return [];
    let items = Array.from(popover.querySelectorAll('[role="option"], [cmdk-item], button, li'))
      .filter((el) => !root.contains(el) && !el.contains(input) && el !== input)
      .filter((el) => isVisible(el) && cleanLabel(el.textContent).length > 0);

    if (items.length === 0) {
      const scrollBox = popover.querySelector('.lqs-list-scroll') || popover;
      items = Array.from(scrollBox.children)
        .filter((el) => !el.contains(input) && el !== input)
        .filter((el) => isVisible(el) && cleanLabel(el.textContent).length > 0);
    }
    return items;
  }

  function harvestBooks(popover, input) {
    const items = getOptionElements(popover, input);
    if (items.length === 0) return;

    const seen = [];
    for (const el of items) {
      const raw = el.textContent || '';
      const label = cleanLabel(raw);
      if (!label) continue;
      if (/^[✓✔]/.test(raw.trim())) {
        currentActiveBook = label;
      }
      if (!seen.includes(label)) {
        seen.push(label);
      }
    }

    if (seen.length === 0) return;

    const isUnfiltered = !input.value.trim();
    if (isUnfiltered) {
      cachedBooks = seen;
    } else {
      const merged = [...cachedBooks];
      for (const name of seen) {
        if (!merged.includes(name)) merged.push(name);
      }
      cachedBooks = merged;
    }
    writeJSON(STORAGE_BOOKS, cachedBooks);
  }

  function findDropdownTrigger() {
    const newEntryBtn = hasNewEntryButton(document);
    const maxTop = newEntryBtn ? newEntryBtn.getBoundingClientRect().top + 10 : window.innerHeight * 0.45;
    const minTop = 40;
    const buttons = Array.from(document.querySelectorAll('button')).filter((b) => {
      if (root.contains(b) || !isVisible(b)) return false;
      const r = b.getBoundingClientRect();
      if (r.top < minTop || r.top > maxTop) return false;
      const text = (b.textContent || '').trim();
      if (!text || /^\+?\s*new entry$/i.test(text) || /^[+×x⋮]$/i.test(text)) return false;
      return r.width >= 110;
    });

    const preferred = buttons.find(
      (b) =>
        b.getAttribute('role') === 'combobox' ||
        b.hasAttribute('aria-haspopup') ||
        b.hasAttribute('aria-expanded')
    );
    if (preferred) return preferred;

    buttons.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
    return buttons[0] || null;
  }

  function setSavedQuery(nextVal) {
    savedQuery = nextVal;
    writeStr(STORAGE_QUERY, savedQuery);
    updateHelperBar();
  }

  function updateHelperBar() {
    barRestoreBtn.textContent = autoRestore ? 'Auto: ON' : 'Auto: OFF';
    barRestoreBtn.classList.toggle('is-active', autoRestore);

    const preview = activeInput ? activeInput.value : savedQuery;
    if (preview !== lastKnownQueryText) {
      lastKnownQueryText = preview;
      barLabel.textContent = preview ? `Tersimpan: "${preview}"` : 'Search siap & sticky';
    }
  }

  function bindNativeInput(input) {
    if (input.dataset.lqsBound === '1') return;
    input.dataset.lqsBound = '1';

    const onInput = () => {
      if (Date.now() < suppressSaveUntil) return;
      if (document.activeElement === input) {
        setSavedQuery(input.value);
        if (sheetOpen && sheetInput.value !== input.value) {
          sheetInput.value = input.value;
          renderSheetList();
        }
      }
    };

    input.addEventListener('input', onInput);

    // Auto-restore saved query when popover mounts fresh and empty
    if (autoRestore && savedQuery && !input.value) {
      suppressSaveUntil = Date.now() + 180;
      requestAnimationFrame(() => {
        if (!input.isConnected || input.value) return;
        setReactInputValue(input, savedQuery);
        updateHelperBar();
      });
    }
  }

  function renderSheetList() {
    const query = sheetInput.value.trim().toLowerCase();
    const filtered = cachedBooks.filter((name) => !query || name.toLowerCase().includes(query));

    filtered.sort((a, b) => {
      const ap = pinnedBooks.includes(a) ? 0 : 1;
      const bp = pinnedBooks.includes(b) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return 0;
    });

    listEl.textContent = '';
    countEl.textContent = `${filtered.length} dari ${cachedBooks.length} lorebook`;
    statusEl.textContent = savedQuery ? `Filter tersimpan` : `Ketuk Sync untuk muat semua`;

    if (cachedBooks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'lqs-empty';
      empty.textContent = 'Belum ada daftar tersimpan. Ketuk tombol "Sync" di kanan atas atau buka dropdown Lorebook sekali supaya daftarnya terbaca otomatis.';
      listEl.appendChild(empty);
      return;
    }

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'lqs-empty';
      empty.textContent = `Tidak ada lorebook yang cocok dengan "${sheetInput.value.trim()}".`;
      listEl.appendChild(empty);
      return;
    }

    for (const name of filtered) {
      const row = document.createElement('div');
      row.className = 'lqs-item';
      if (name === currentActiveBook) row.classList.add('is-current');

      const pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'lqs-item-pick';
      pickBtn.textContent = name === currentActiveBook ? `✓ ${name}` : name;
      pickBtn.addEventListener('click', () => selectBook(name));

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      const isPinned = pinnedBooks.includes(name);
      pinBtn.className = isPinned ? 'lqs-item-pin is-pinned' : 'lqs-item-pin';
      pinBtn.textContent = isPinned ? '★' : '☆';
      pinBtn.setAttribute('aria-label', isPinned ? 'Lepas pin' : 'Pin lorebook');
      pinBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (pinnedBooks.includes(name)) {
          pinnedBooks = pinnedBooks.filter((item) => item !== name);
        } else {
          pinnedBooks = [name, ...pinnedBooks];
        }
        writeJSON(STORAGE_PINS, pinnedBooks);
        renderSheetList();
      });

      row.append(pickBtn, pinBtn);
      listEl.appendChild(row);
    }
  }

  function openSheet() {
    sheetOpen = true;
    if (activeInput) {
      const pop = findPopoverRoot(activeInput);
      if (pop) harvestBooks(pop, activeInput);
    }
    sheetInput.value = savedQuery;
    backdrop.classList.add('is-open');
    sheet.classList.add('is-open');
    fab.classList.remove('is-visible');
    renderSheetList();
    setTimeout(() => {
      if (sheetOpen) sheetInput.focus();
    }, 60);
  }

  function closeSheet() {
    sheetOpen = false;
    backdrop.classList.remove('is-open');
    sheet.classList.remove('is-open');
    scheduleSync();
  }

  function syncFromNativeDropdown() {
    const existingInput = findSearchInput();
    if (existingInput) {
      const pop = findPopoverRoot(existingInput);
      tagPopover(pop, existingInput);
      suppressSaveUntil = Date.now() + 200;
      setReactInputValue(existingInput, '');
      setTimeout(() => {
        const popAfter = findPopoverRoot(existingInput);
        if (popAfter) harvestBooks(popAfter, existingInput);
        renderSheetList();
      }, 120);
      return;
    }

    const trigger = findDropdownTrigger();
    if (!trigger) {
      statusEl.textContent = 'Dropdown belum ketemu';
      return;
    }
    trigger.click();

    let attempts = 0;
    const poll = () => {
      attempts += 1;
      const input = findSearchInput();
      if (input) {
        const pop = findPopoverRoot(input);
        tagPopover(pop, input);
        suppressSaveUntil = Date.now() + 200;
        setReactInputValue(input, '');
        setTimeout(() => {
          const popNow = findPopoverRoot(input);
          if (popNow) harvestBooks(popNow, input);
          renderSheetList();
        }, 120);
        return;
      }
      if (attempts < 8) {
        selectTimer = setTimeout(poll, 80);
      }
    };
    clearTimeout(selectTimer);
    selectTimer = setTimeout(poll, 90);
  }

  function selectBook(targetName) {
    closeSheet();

    const tryPick = (input) => {
      const pop = findPopoverRoot(input);
      if (!pop) return false;
      const items = getOptionElements(pop, input);
      const exact = items.find((el) => cleanLabel(el.textContent) === targetName);
      if (exact) {
        exact.click();
        currentActiveBook = targetName;
        return true;
      }
      return false;
    };

    const runWithInput = (input) => {
      if (tryPick(input)) return;
      suppressSaveUntil = Date.now() + 220;
      setReactInputValue(input, targetName);
      setTimeout(() => {
        if (tryPick(input)) return;
        const pop = findPopoverRoot(input);
        const fallback = getOptionElements(pop, input).find((el) =>
          cleanLabel(el.textContent).toLowerCase().includes(targetName.toLowerCase())
        );
        if (fallback) {
          fallback.click();
          currentActiveBook = cleanLabel(fallback.textContent);
        }
      }, 100);
    };

    const openInput = findSearchInput();
    if (openInput) {
      runWithInput(openInput);
      return;
    }

    const trigger = findDropdownTrigger();
    if (!trigger) return;
    trigger.click();

    let attempts = 0;
    const poll = () => {
      attempts += 1;
      const input = findSearchInput();
      if (input) {
        runWithInput(input);
        return;
      }
      if (attempts < 8) {
        selectTimer = setTimeout(poll, 80);
      }
    };
    clearTimeout(selectTimer);
    selectTimer = setTimeout(poll, 90);
  }

  function syncUI() {
    pendingRaf = 0;
    const input = findSearchInput();
    activeInput = input;

    if (input) {
      activePopover = findPopoverRoot(input);
      tagPopover(activePopover, input);
      bindNativeInput(input);
      harvestBooks(activePopover, input);
    } else {
      activePopover = null;
    }

    const loreVisible = isLorebookPanelVisible();
    fab.classList.toggle('is-visible', loreVisible && !sheetOpen && !input);
    bar.classList.toggle('is-visible', Boolean(input) && !sheetOpen);
    updateHelperBar();
  }

  function scheduleSync() {
    if (pendingRaf) return;
    pendingRaf = requestAnimationFrame(syncUI);
  }

  // Event listeners
  fab.addEventListener('click', openSheet);
  backdrop.addEventListener('click', closeSheet);
  closeBtn.addEventListener('click', closeSheet);
  refreshBtn.addEventListener('click', syncFromNativeDropdown);
  barSheetBtn.addEventListener('click', openSheet);

  barRestoreBtn.addEventListener('click', () => {
    autoRestore = !autoRestore;
    writeStr(STORAGE_AUTORESTORE, autoRestore ? '1' : '0');
    updateHelperBar();
  });

  barClearBtn.addEventListener('click', () => {
    setSavedQuery('');
    sheetInput.value = '';
    const input = findSearchInput();
    if (input) {
      suppressSaveUntil = Date.now() + 180;
      setReactInputValue(input, '');
      input.focus();
    }
    updateHelperBar();
  });

  sheetInput.addEventListener('input', () => {
    setSavedQuery(sheetInput.value);
    renderSheetList();
  });

  sheetClearBtn.addEventListener('click', () => {
    sheetInput.value = '';
    setSavedQuery('');
    renderSheetList();
    sheetInput.focus();
  });

  const onViewportResize = () => {
    if (!window.visualViewport) return;
    vpHeight = Math.round(window.visualViewport.height);
    const diff = Math.max(0, window.innerHeight - vpHeight - Math.round(window.visualViewport.offsetTop));
    if (diff > 60) {
      kbInset = diff;
    }
    applyViewportVars();
  };

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onViewportResize);
    window.visualViewport.addEventListener('scroll', onViewportResize);
  }

  const unsubKb = ctx.ui.events.onKeyboardChange((state) => {
    kbInset = state.insetBottom || 0;
    vpHeight = state.viewportHeight || window.innerHeight;
    applyViewportVars();
  });

  const unsubDrawer = ctx.ui.events.onDrawerChange((state) => {
    activeDrawerTab = state && state.open ? state.tabId : null;
    if (!state || !state.open) {
      if (sheetOpen) closeSheet();
    }
    scheduleSync();
  });

  const observer = new MutationObserver((mutations) => {
    let externalChange = false;
    for (const m of mutations) {
      if (!root.contains(m.target)) {
        externalChange = true;
        break;
      }
    }
    if (externalChange) scheduleSync();
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });

  applyViewportVars();
  scheduleSync();

  return () => {
    if (pendingRaf) cancelAnimationFrame(pendingRaf);
    clearTimeout(selectTimer);
    observer.disconnect();
    unsubKb();
    unsubDrawer();
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', onViewportResize);
      window.visualViewport.removeEventListener('scroll', onViewportResize);
    }
    removeStyle();
    ctx.dom.cleanup();
  };
}
