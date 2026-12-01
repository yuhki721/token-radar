'use strict';
// Token Launch Radar: renders window.RADAR (set by ../data.js). Deterministic, no dependencies.
(function () {
  var D = window.RADAR;
  var view = document.getElementById('view');
  var state = { q: '', cat: '', chain: '', wl: false, sort: 'implied' };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) parent.appendChild(arguments[i]);
    return parent;
  }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  // Whole US dollars with thousands separators, computed by hand.
  function usd(n) {
    var s = String(Math.round(Math.abs(n)));
    var out = '';
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 === 0) out += ',';
      out += s.charAt(i);
    }
    return (n < 0 ? '-$' : '$') + out;
  }
  function pct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function mult(n) { return n.toFixed(4); }
  function hc(n) { return n.toFixed(2); }

  // ---------- haircut reasons (mirror lib/model.ts) ----------
  function ageReason(age) {
    if (age === null) return 'listing date unknown';
    if (age < 180) return 'listed under 180 days ago';
    if (age < 365) return 'listed 180-364 days ago';
    if (age < 1095) return 'listed 365-1094 days ago';
    return 'listed 1095 days or more ago';
  }
  function stabReason(c) {
    if (c === null || c === undefined) return '7-day change unknown';
    var a = Math.abs(c);
    if (a <= 5) return 'absolute 7-day change up to 5%';
    if (a <= 20) return 'absolute 7-day change up to 20%';
    if (a <= 50) return 'absolute 7-day change up to 50%';
    return 'absolute 7-day change above 50%';
  }
  function concReason(n) {
    if (n <= 1) return 'a single chain';
    if (n <= 3) return '2-3 chains';
    return '4 or more chains';
  }

  // ---------- hash routing ----------
  function parseHash() {
    var h = window.location.hash || '';
    if (h.charAt(0) === '#') h = h.slice(1);
    var q = '';
    var qi = h.indexOf('?');
    if (qi >= 0) { q = h.slice(qi + 1); h = h.slice(0, qi); }
    var params = {};
    if (q) {
      var parts = q.split('&');
      for (var i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        var eq = parts[i].indexOf('=');
        var k = eq < 0 ? parts[i] : parts[i].slice(0, eq);
        var v = eq < 0 ? '' : parts[i].slice(eq + 1);
        try { k = decodeURIComponent(k.replace(/\+/g, ' ')); v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { continue; }
        params[k] = v;
      }
    }
    return { path: h, params: params };
  }
  function hashFromState() {
    var p = [];
    if (state.cat) p.push('cat=' + encodeURIComponent(state.cat));
    if (state.chain) p.push('chain=' + encodeURIComponent(state.chain));
    if (state.q) p.push('q=' + encodeURIComponent(state.q));
    if (state.wl) p.push('wl=1');
    if (state.sort !== 'implied') p.push('sort=' + state.sort);
    return '#/' + (p.length ? '?' + p.join('&') : '');
  }

  // ---------- board ----------
  var boardCtl = null;

  function buildBoard() {
    var rows = D.rows;
    var cats = [], chains = [], seenC = {}, seenH = {};
    rows.forEach(function (r) {
      if (!seenC[r.category]) { seenC[r.category] = 1; cats.push(r.category); }
      r.chains.forEach(function (c) { if (!seenH[c]) { seenH[c] = 1; chains.push(c); } });
    });
    cats.sort(cmp); chains.sort(cmp);

    var wrap = el('div');
    var controls = el('div', 'controls');
    var q = el('input'); q.type = 'text'; q.placeholder = 'name or slug';
    var cat = el('select'), chain = el('select'), sort = el('select');
    cat.appendChild(new Option('All categories', ''));
    cats.forEach(function (c) { cat.appendChild(new Option(c, c)); });
    chain.appendChild(new Option('All chains', ''));
    chains.forEach(function (c) { chain.appendChild(new Option(c, c)); });
    sort.appendChild(new Option('Implied value', 'implied'));
    sort.appendChild(new Option('TVL', 'tvl'));
    sort.appendChild(new Option('7-day change', 'change'));
    var wl = el('input'); wl.type = 'checkbox';
    var count = el('span', 'count');

    function lab(text, ctl, cls) { var l = el('label', cls); add(l, el('span', null, text), ctl); return l; }
    var wlLab = el('label', 'inline'); add(wlLab, wl, el('span', null, 'Watchlist only'));
    add(controls, lab('Search', q), lab('Category', cat), lab('Chain', chain), wlLab, lab('Sort by', sort), count);

    var scroller = el('div', 'wrap');
    var table = el('table');
    var thead = el('thead'), htr = el('tr');
    [['Rank', 'num'], ['Protocol', ''], ['Category', ''], ['Chains', ''], ['TVL', 'num'], ['7d', 'num'],
     ['Implied value', 'num'], ['Range (low - high)', 'num'], ['Basis (multiple, haircuts)', '']].forEach(function (h) {
      add(htr, el('th', h[1], h[0]));
    });
    add(thead, htr);
    var tbody = el('tbody');
    add(table, thead, tbody); add(scroller, table);
    add(wrap, el('h2', null, 'Board'), controls, scroller);

    function push() {
      state.q = q.value; state.cat = cat.value; state.chain = chain.value; state.wl = wl.checked; state.sort = sort.value;
      window.history.replaceState(null, '', hashFromState());
      fill();
    }
    q.addEventListener('input', push);
    [cat, chain, sort, wl].forEach(function (c) { c.addEventListener('change', push); });

    function fill() {
      var needle = state.q.toLowerCase();
      var list = rows.filter(function (r) {
        if (state.cat && r.category !== state.cat) return false;
        if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
        if (state.wl && !r.watch) return false;
        if (needle && r.name.toLowerCase().indexOf(needle) < 0 && r.slug.toLowerCase().indexOf(needle) < 0) return false;
        return true;
      });
      list.sort(function (a, b) {
        var d = 0;
        if (state.sort === 'tvl') d = b.tvl_usd - a.tvl_usd;
        else if (state.sort === 'change') {
          var x = a.change_7d === null ? -Infinity : a.change_7d, y = b.change_7d === null ? -Infinity : b.change_7d;
          d = x === y ? 0 : (y > x ? 1 : -1);
        } else d = a.rank - b.rank;
        return d || cmp(a.slug, b.slug);
      });
      count.textContent = list.length + ' of ' + rows.length + ' protocols';
      tbody.textContent = '';
      list.forEach(function (r) {
        var tr = el('tr');
        tr.tabIndex = 0;
        var go = function () { window.location.hash = '#/p/' + encodeURIComponent(r.slug); };
        tr.addEventListener('click', go);
        tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
        var nameCell = el('td');
        var a = el('a', null, r.name); a.href = '#/p/' + encodeURIComponent(r.slug);
        a.addEventListener('click', function (e) { e.stopPropagation(); });
        add(nameCell, a);
        if (r.watch) nameCell.appendChild(el('span', 'tag', 'watchlist'));
        nameCell.appendChild(el('span', 'slug', r.slug));
        var ch = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '');
        var chg = el('td', 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), pct(r.change_7d));
        var b = r.basis, h = b.haircuts;
        var basis = 'x' + b.multiple_used.toFixed(2) + ' · age ' + hc(h.age) + ' · stab ' + hc(h.stability) + ' · conc ' + hc(h.concentration);
        add(tr, el('td', 'num', r.rank), nameCell, el('td', null, r.category), el('td', null, ch || 'n/a'),
          el('td', 'num', usd(r.tvl_usd)), chg, el('td', 'num', usd(r.implied_value_usd)),
          el('td', 'num', usd(r.implied_low_usd) + ' - ' + usd(r.implied_high_usd)), el('td', 'basis', basis));
        tbody.appendChild(tr);
      });
    }
    return { node: wrap, q: q, cat: cat, chain: chain, wl: wl, sort: sort, fill: fill };
  }

  function showBoard(params) {
    if (!boardCtl) boardCtl = buildBoard();
    state.q = params.q || '';
    state.cat = params.cat || '';
    state.chain = params.chain || '';
    state.wl = params.wl === '1' || params.wl === 'true';
    state.sort = params.sort === 'tvl' || params.sort === 'change' ? params.sort : 'implied';
    boardCtl.q.value = state.q;
    boardCtl.cat.value = state.cat; if (boardCtl.cat.value !== state.cat) { state.cat = ''; }
    boardCtl.chain.value = state.chain; if (boardCtl.chain.value !== state.chain) { state.chain = ''; }
    boardCtl.wl.checked = state.wl;
    boardCtl.sort.value = state.sort;
    view.textContent = '';
    view.appendChild(boardCtl.node);
    boardCtl.fill();
  }

  // ---------- detail ----------
  function showDetail(slug) {
    var r = null;
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) { r = D.rows[i]; break; }
    view.textContent = '';
    var back = el('a', null, '← Back to the board'); back.href = '#/';
    if (!r) { add(view, el('p', null, 'No protocol with slug "' + slug + '" is on the board.'), back); return; }
    var b = r.basis, h = b.haircuts;
    var card = el('div', 'card');
    var title = el('h2', null, r.name);
    if (r.watch) title.appendChild(el('span', 'tag', 'watchlist'));
    add(card, title, el('div', 'meta', r.slug + ' · rank ' + r.rank + ' of ' + D.rows.length));
    add(card, el('div', 'headline', usd(r.implied_value_usd)),
      el('div', 'range', 'Estimated range ' + usd(r.implied_low_usd) + ' to ' + usd(r.implied_high_usd) + ' (interquartile multiples). A model estimate, not a price or a promise.'));
    var facts = el('dl', 'facts');
    function fact(k, v, cls) { add(facts, el('dt', null, k), el('dd', cls, v)); }
    fact('Category', r.category);
    fact('Chains', r.chains.length ? r.chains.join(', ') : 'n/a');
    fact('TVL', usd(r.tvl_usd));
    fact('7-day TVL change', pct(r.change_7d), r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg');
    fact('Listed', r.listed_at === null ? 'unknown' : r.listed_at + ' (' + r.age_days + ' days before ' + D.as_of + ')');
    add(card, facts);

    add(card, el('h3', null, 'Basis'));
    var t = el('table'), tb = el('tbody');
    function row(a, bb, c) { var tr = el('tr'); add(tr, el('td', null, a), el('td', 'num', bb), el('td', null, c || '')); tb.appendChild(tr); }
    row('Comparables in category', b.comparables, b.comparables >= 8 ? 'category has 8 or more, so its own distribution is used' : 'fewer than 8, so the global distribution is used');
    row('Median multiple', mult(b.multiple_median), 'market cap / TVL');
    row('q25 multiple (used)', mult(b.multiple_q25), 'low end of the range');
    row('q75 multiple (used)', mult(b.multiple_q75), 'high end of the range');
    row('Cap multiple (p99)', mult(b.multiple_cap), 'outlier clamp');
    row('Multiple used', mult(b.multiple_used), 'shrunk toward the global median; the smaller of this and the cap is applied');
    row('Age haircut', 'x' + hc(h.age), ageReason(r.age_days));
    row('Stability haircut', 'x' + hc(h.stability), stabReason(r.change_7d));
    row('Concentration haircut', 'x' + hc(h.concentration), concReason(r.chains.length));
    add(t, tb); add(card, el('div', 'wrap', null)); card.lastChild.appendChild(t);

    add(card, el('h3', null, 'Farm plan'));
    var ol = el('ol', 'steps');
    r.farm_steps.forEach(function (s) { ol.appendChild(el('li', null, s)); });
    add(card, ol);
    add(view, back, card);
    window.scrollTo(0, 0);
  }

  // ---------- header, method, footer ----------
  function renderChrome() {
    document.getElementById('meta').textContent = 'Snapshot as of ' + D.as_of + '. Source: ' + D.source;
    document.getElementById('counts').textContent = 'TVL floor ' + usd(D.floor_usd) + ' · watchlist ' + D.watchlist_size + ' · board ' + D.board_size + ' protocols · model ' + D.model_version;
    var m = document.getElementById('method');
    function p(text) { return el('p', null, text); }
    function table(head, rows) {
      var t = el('table'), th = el('thead'), tr = el('tr');
      head.forEach(function (x) { tr.appendChild(el('th', null, x)); });
      th.appendChild(tr); t.appendChild(th);
      var tb = el('tbody');
      rows.forEach(function (r) { var q = el('tr'); r.forEach(function (x) { q.appendChild(el('td', null, x)); }); tb.appendChild(q); });
      t.appendChild(tb); return t;
    }
    function list(items) { var u = el('ul'); items.forEach(function (x) { u.appendChild(el('li', null, x)); }); return u; }
    add(m,
      el('h2', null, 'Method'),
      p('Every figure is an estimate computed from one sealed snapshot of the DefiLlama public API. Nothing else is used: no live prices, no fully diluted valuations, no forecasts.'),
      el('h3', null, '1. Comparables and the multiple'),
      p('Comparables are protocols that already have a token (market cap above zero) and TVL above zero. Their multiple is market cap divided by TVL. The snapshot carries market cap, not FDV, so every multiple here is market-cap/TVL.'),
      el('h3', null, '2. Distributions and shrinkage'),
      p('For each category (a missing category counts as Uncategorized) and for all comparables together, the sorted multiples give n, q25, median, q75 and p99 by linear interpolation. A category with n of 8 or more uses used = median x n/(n+8) + global median x 8/(n+8). The q25 and q75 shrink the same way. A category with n below 8 uses the global median, q25 and q75.'),
      el('h3', null, '3. Cap'),
      p('The effective multiple is the smaller of the used multiple and the cap. The cap is the category p99 when n is 8 or more, otherwise the global p99.'),
      el('h3', null, '4. Haircuts'),
      p('The three haircuts multiply together. Age is whole days from the listing date to the snapshot date.'),
      table(['Age', 'Factor'], [['under 180 days', '0.70'], ['180-364 days', '0.85'], ['365-1094 days', '1.00'], ['1095 days or more', '1.10'], ['unknown', '0.80']]),
      table(['Stability (absolute 7-day TVL change)', 'Factor'], [['unknown', '0.90'], ['up to 5%', '1.00'], ['up to 20%', '0.90'], ['up to 50%', '0.80'], ['above 50%', '0.65']]),
      table(['Concentration (chains)', 'Factor'], [['1 chain', '0.90'], ['2-3 chains', '1.00'], ['4 or more chains', '1.05']]),
      el('h3', null, '5. Implied value and range'),
      p('Implied value = max(1, round(TVL x effective multiple x age x stability x concentration)). The range uses the shrunk q25 for the low end and the shrunk q75 for the high end with the same haircuts, each at least 1, and is clamped so that low <= implied <= high. Multiples are shown to 4 decimals.'),
      el('h3', null, '6. Which protocols are on the board'),
      list([
        'Every watchlist protocol is included first, even if it would fail the filters below.',
        'Then protocols with no token id, no symbol and no market cap, and TVL below the floor, from the largest TVL down (ties by slug), until the board holds 200 rows.',
        'Excluded: categories CEX, Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking and Restaked BTC; names ending in a version marker such as V2 or 1.5; names containing the whole word wrapped, staked or staking; names starting with Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex or Gemini.',
        'Rows are ordered by implied value, largest first, ties by slug.'
      ]),
      el('h3', null, '7. Farm plan'),
      p('Six steps per protocol from a category template. The hold period follows the protocol age: 60 days under 180 days old, 45 days under a year, 30 days otherwise, 45 days if the age is unknown. Plans never state a yield or a launch date. Where the snapshot has no data, confirm in the official announcement.'),
      el('h3', null, 'Caveat'),
      p('The estimates only extend what tokenised peers in the same category are worth per dollar of TVL. They ignore token supply, unlock schedules, market conditions and whether a protocol will ever launch a token.'));
    document.getElementById('foot').textContent = 'Data: ' + D.source + '. Built for the make.fun token-radar-01 bounty.';
  }

  function route() {
    var h = parseHash();
    var m = /^\/p\/(.+)$/.exec(h.path);
    if (m) {
      var slug = m[1];
      try { slug = decodeURIComponent(slug); } catch (e) { /* keep raw */ }
      showDetail(slug);
    } else showBoard(h.params);
  }

  if (!D || !D.rows) {
    view.textContent = 'Data file ../data.js did not load.';
    return;
  }
  var wlSet = {};
  // Watchlist membership is not in the rows; the board marks rows through data.watchlist when present.
  if (D.watchlist) D.watchlist.forEach(function (s) { wlSet[s] = 1; });
  D.rows.forEach(function (r) { r.watch = !!wlSet[r.slug]; });
  renderChrome();
  window.addEventListener('hashchange', route);
  route();
})();
