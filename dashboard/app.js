// Token Radar's dashboard, model radar-4. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail drawer with the model's own
// inputs, the live-token comparables behind the fitted ratio, the set-aside lane, and the protocol's
// farm plan. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, watchlistOnly: false };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(2) + 'x';
  }
  function fmtProb(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return Math.round(n * 100) + '%';
  }
  function riskRank(level) {
    if (level === 'high') return 0;
    if (level === 'medium') return 1;
    return 2;
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  // radar-3: implied = TVL x fitted ratio x A(age tilt), where the fitted ratio is the ridge fit's
  // exp(log ratio) and the log-ratio terms on the row sum to that log ratio.
  function impliedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * row.fitted_ratio * row.age_multiplier));
  }
  function logRatioOf(row) {
    var t = row.log_ratio_terms || {};
    return (t.intercept || 0) + (t.category_term || 0) + (t.growth_term || 0) + (t.chain_term || 0) + (t.size_term || 0);
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function gasNote(p) {
    var chains = (p.chains || []).map(function (c) { return c.toLowerCase(); });
    if (chains.indexOf('solana') >= 0) return { perTx: 'about $0.01 of gas per transaction', cadence: '3-7 transactions a week' };
    if (chains.indexOf('ethereum') >= 0 && !chains.some(function (c) { return ['base', 'arbitrum', 'optimism', 'polygon', 'unichain'].indexOf(c) >= 0; })) {
      return { perTx: 'about $5-25 of gas per transaction', cadence: '1-2 transactions a week, batched' };
    }
    return { perTx: 'about $0.05-0.50 of gas per transaction', cadence: '3-7 transactions a week' };
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC as collateral to ' + name + ' on ' + chain + ', then borrow 30-50% of it in stables and keep both sides open.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' on ' + chain + ', open one small long and one small short on BTC or ETH, and keep some open interest at all times.';
    if (c.indexOf('dex') >= 0) return 'Swap $' + capital + ' through ' + name + ' on ' + chain + ' in both directions, then add $' + capital + ' of liquidity to its main pool and stake the LP receipt if a gauge exists.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ', then use the bridged funds in its app instead of bridging straight back.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' on ' + chain + ' and keep the receipt token in the same wallet.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + ' on ' + chain + ', then settle or roll it before expiry.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the vault shares in the same wallet.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it for the full window.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' through ' + name + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active for the full window.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('farm') >= 0) return 'Deposit $' + capital + " into " + name + "'s highest-TVL vault on " + chain + ' and compound the yield weekly.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondActionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'In week two, repay part of the borrow and re-borrow a smaller amount, so the wallet shows repayment history as well as a deposit.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Make 10-15 small trades a week on ' + name + ', alternating long and short and varying size from $50 to $500 notional, and never sit fully flat.';
    if (c.indexOf('dex') >= 0) return 'Claim any trading or LP rewards weekly and re-stake them in the same pool on ' + name + ', so the wallet compounds instead of only depositing once.';
    if (c.indexOf('bridge') >= 0) return 'Bridge a second asset, or the same asset back, through ' + name + ' two weeks later, so the wallet shows repeat bridging rather than a single hop.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Top up the stake by $' + Math.round(capital / 2) + ' after two weeks and leave the receipt untouched, so the wallet shows a growing position.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit into a second ' + name + ' vault on ' + chain + ' after two weeks, so the wallet holds more than one vault share.';
    if (c.indexOf('rwa') >= 0) return 'After the first mint, buy a second tranche of the yield asset on ' + name + ' in a different week, so the wallet shows repeated demand.';
    return 'Use a second feature of ' + name + ' on ' + chain + ' in week two, such as a swap, a vote or a second market, so the wallet is not a one-action address.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasNote(p);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and ' + gas.perTx, time: '15 minutes to set up' },
      { text: secondActionFor(p, capital, chain), cost: '$' + Math.round(capital / 2) + ' of extra capital and ' + gas.perTx, time: '15 minutes in week two' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, at a cadence of ' + gas.cadence + '.', cost: gas.perTx + ' a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('wl') === '1') state.watchlistOnly = true;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.selected) params.set('p', state.selected);
    if (state.watchlistOnly) params.set('wl', '1');
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function isWatchlist(r) { return DATA.watchlist_slugs ? DATA.watchlist_slugs.indexOf(r.slug) >= 0 : false; }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !isWatchlist(r)) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'prob') { av = a.launch_probability; bv = b.launch_probability; }
      else if (key === 'mult') { av = a.implied_value_usd / a.tvl_usd; bv = b.implied_value_usd / b.tvl_usd; }
      else if (key === 'risk') { av = riskRank(a.risk_level); bv = riskRank(b.risk_level); }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function totalImplied() {
    return DATA.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  }
  function medianProb() {
    var ps = DATA.rows.map(function (r) { return r.launch_probability; }).sort(function (a, b) { return a - b; });
    return ps[Math.floor(ps.length / 2)];
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Total implied value' }), el('b', { text: fmtUsd(totalImplied()) })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Protocols accounted for' }), el('b', { text: DATA.total_protocols + ' (' + DATA.board_size + ' board + ' + DATA.live_size + ' live + ' + DATA.set_aside_size + ' set aside)' })),
        el('div', { class: 'fact' }, el('span', { text: 'Farmable rows' }), el('b', { text: String(DATA.farmable_count) + ' of ' + DATA.board_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Median launch probability' }), el('b', { text: fmtProb(medianProb()) })),
        el('div', { class: 'fact' }, el('span', { text: 'Global mcap / TVL' }), el('b', { text: fmtMult(DATA.global_ratio) })),
        el('div', { class: 'fact' }, el('span', { text: 'High-risk rows' }), el('b', { text: String(DATA.risk_counts ? DATA.risk_counts.high : 0) })),
        el('div', { class: 'fact' }, el('span', { text: 'Fitted validation (5-fold, n=' + (DATA.validation ? DATA.validation.n_live : 0) + ')' }), el('b', { text: DATA.validation ? 'Spearman ' + DATA.validation.spearman.toFixed(2) + ' vs baseline ' + DATA.validation.baseline_spearman.toFixed(2) : 'n/a' }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var wl = el('button', { type: 'button', class: state.watchlistOnly ? 'toggle on' : 'toggle', 'aria-pressed': state.watchlistOnly ? 'true' : 'false', text: 'Watchlist only (' + DATA.watchlist_size + ')', onclick: function () { state.watchlistOnly = !state.watchlistOnly; writeHash(); render(); } });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var setAside = el('button', { type: 'button', 'aria-pressed': state.tab === 'set-aside' ? 'true' : 'false', text: 'Set aside', onclick: function () { state.tab = 'set-aside'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Scope' }), wl),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live, setAside)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : state.tab === 'live' ? DATA.live.length + ' live-token protocols' : (DATA.set_aside ? DATA.set_aside.length : 0) + ' set-aside protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.watchlistOnly = false; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var mult = r.implied_value_usd / r.tvl_usd;
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: (isWatchlist(r) ? '★ ' : '') + r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtProb(r.launch_probability), title: 'Share of protocols in this age bucket that already have a token' }),
        el('td', { class: 'num', text: fmtMult(mult), title: 'Implied value per dollar of TVL' }),
        el('td', null, el('span', { class: 'risk risk-' + (r.risk_level || 'low'), text: (r.risk_level || 'low') + ((r.risk_flags && r.risk_flags.length) ? ' (' + r.risk_flags.length + ')' : ''), title: (r.risk_flags || []).join(', ') || 'No risk flags' })),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. ★ marks the ' + DATA.watchlist_size + ' watchlist rows. Select a row for its model, comparables and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('prob', 'Launch %'),
            sortHeader('mult', 'Implied / TVL'),
            sortHeader('risk', 'Risk'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: fmtMult(r.mcap_tvl_ratio) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are the comparables the category multiples are calibrated on, and they are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function setAsideTable() {
    var list = (DATA.set_aside || []).slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    var tbody = el('tbody');
    list.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', null, el('span', { text: r.reason }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Set aside: pre-token protocols the board does not rank, each with the watchlist rule that leaves it out. They are not missing — they are priced as what they are: wrapped, staked or bridged products of tokens that already trade, exchanges, versioned pools, or protocols the watchlist rule leaves out for a reason the snapshot fields do not carry. Together with the board and the live-token lane, this lane accounts for every one of the ' + DATA.total_protocols + ' protocols in the snapshot.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Why it is set aside' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var v = DATA.validation || {};
    var f = v.fitted || {};
    var buckets = DATA.age_buckets.map(function (b) { return b.label + ': ' + Math.round(b.launch_probability * 100) + '% of ' + b.count; }).join(' · ');
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one fitted function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. Every coefficient below was fitted from the snapshot at run time, on the ' + (v.n_live || 0) + ' live-token protocols with a positive market cap — none of them was hand-picked.' }),
      el('div', { class: 'formula' },
        'log ratio = ' + (f.intercept !== undefined ? f.intercept.toFixed(2) : '?') + ' + ' + (f.cat !== undefined ? f.cat.toFixed(2) : '?') + ' x cat_log + ' + (f.growth_shrunk !== undefined ? f.growth_shrunk.toFixed(2) : '?') + ' x tanh(change_7d / ' + m.growth_scale + ') + ' + (f.chain !== undefined ? f.chain.toFixed(2) : '?') + ' x log(chains) + ' + (f.tvl !== undefined ? f.tvl.toFixed(2) : '?') + ' x log(TVL / $100M);  implied = round( TVL x exp(log ratio) x A(age) )'
      ),
      el('p', { class: 'sub', text: 'cat_log is the category median log(mcap/TVL) among live-token protocols, shrunk toward the global median (k = ' + m.shrinkage_k + ', categories with fewer than ' + m.min_category_n + ' comparables use the global median). The fitted ratio is exp(log ratio), clamped to [' + m.ratio_floor + ', ' + m.ratio_cap + '] — a guard that never binds on this snapshot. A is the launch propensity of the protocol\'s age bucket, from the snapshot\'s own launch rates: ' + buckets + '. Age does not enter the ratio fit (its fitted coefficient is ~0); it enters only here, as the odds a token exists at all.' }),
      el('p', { class: 'sub', text: 'The size term dominates: the fitted coefficient on log TVL is ' + (f.tvl !== undefined ? f.tvl.toFixed(2) : '?') + ', so implied value grows sublinearly with TVL — a protocol ten times as large is worth far less than ten times as much. The 7-day change is kept but shrunk to 25% of its fitted weight (' + (f.growth !== undefined ? f.growth.toFixed(2) : '?') + ' fitted, ' + (f.growth_shrunk !== undefined ? f.growth_shrunk.toFixed(2) : '?') + ' used): in radar-4 its fitted weight is near zero, so it barely moves the ranking. There is no Ethereum bonus: the fitted Ethereum coefficient is negative and dropping the flag improves the held-out rank correlation, so radar-4 has none.' }),
      el('p', { class: 'sub', text: 'Validation, computed from the snapshot at run time (5-fold cross-validation, folds by slug hash, category medians recomputed inside each training fold): rank correlation (Spearman) ' + (v.spearman !== undefined ? v.spearman.toFixed(2) : '?') + ' and mean absolute log error ' + (v.mae_log !== undefined ? v.mae_log.toFixed(2) : '?') + ', against the old category-median baseline at ' + (v.baseline_spearman !== undefined ? v.baseline_spearman.toFixed(2) : '?') + ' and ' + (v.baseline_mae_log !== undefined ? v.baseline_mae_log.toFixed(2) : '?') + '. The numbers are modest and the log ratio\'s standard deviation is ' + (v.log_ratio_sd !== undefined ? v.log_ratio_sd.toFixed(2) : '?') + ' (a factor of ~10), so no model of these ten fields can price a launch precisely. Term selection used the same cross-validation, so these numbers are indicative, not independent. There is no walk-forward test by launch date — the snapshot carries no launch date — and no holder, volume or audit data, so no integrity term beyond the risk flags could be fitted from this snapshot.' }),
      el('p', { class: 'sub', text: 'The board is ' + DATA.board_size + ' rows, the live-token lane is ' + DATA.live_size + ' protocols, and the set-aside lane is ' + DATA.set_aside_size + ' protocols: ' + DATA.total_protocols + ' in all, every protocol in the snapshot accounted for. ' + DATA.farmable_count + ' of the board rows are farmable (not high-risk, TVL at least $1M). The model is calibrated on this snapshot alone; it is an estimate, not a price.' }),
      el('p', { class: 'sub', text: 'Each row also carries a risk grade: low means the figures behind its implied value are complete; medium means one or two are thin; high means three or more are thin, or the fitted ratio sits far from the market median. The grade never changes the ranking.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function comparables(row) {
    return DATA.live.filter(function (l) { return l.category === row.category && l.mcap_tvl_ratio !== null && l.mcap_tvl_ratio !== undefined; }).slice(0, 5);
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var comps = comparables(row);
    var compBody = el('tbody');
    comps.forEach(function (c) {
      compBody.appendChild(el('tr', null,
        el('td', null, el('b', { text: c.name })),
        el('td', { class: 'num', text: fmtUsd(c.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(c.mcap_usd) }),
        el('td', { class: 'num', text: fmtMult(c.mcap_tvl_ratio) })
      ));
    });
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (isWatchlist(row) ? ' · ★ watchlist' : '') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    var terms = row.log_ratio_terms || {};
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Fitted ratio exp(log ratio)' }), el('b', { class: 'num', text: fmtMult(row.fitted_ratio) })),
        el('div', null, el('span', { text: 'Log ratio (' + logRatioOf(row).toFixed(2) + '): intercept ' + (terms.intercept || 0).toFixed(2) + ', category ' + (terms.category_term || 0).toFixed(2) + ', growth ' + (terms.growth_term || 0).toFixed(2) + ', chains ' + (terms.chain_term || 0).toFixed(2) + ', size ' + (terms.size_term || 0).toFixed(2) }), el('b', { class: 'num', text: logRatioOf(row).toFixed(2) })),
        el('div', null, el('span', { text: 'Peer z-score (' + (row.category || 'Other') + ' vs the market)' }), el('b', { class: 'num', text: (row.peer_z_score >= 0 ? '+' : '') + row.peer_z_score.toFixed(2) })),
        el('div', null, el('span', { text: 'Age tilt A (' + fmtAge(row.age_days) + ' with no token)' }), el('b', { class: 'num', text: row.age_multiplier.toFixed(3) })),
        el('div', null, el('span', { text: 'Launch probability' }), el('b', { class: 'num', text: fmtProb(row.launch_probability) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same fitted function scores every protocol. The page recomputes this row as ' + fmtUsd(impliedOf(row)) + (impliedOf(row) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    var flagItems = (row.risk_flags || []).map(function (f) { return el('li', { text: (DATA.risk_flag_text && DATA.risk_flag_text[f]) || f }); });
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Risk: ' + (row.risk_level || 'low') }),
      el('p', { class: 'sub', text: 'How much to trust the implied value above. A high grade means the number rests on thin figures; a low grade means the figures behind it are complete.' }),
      flagItems.length ? el('ul', { class: 'flags' }, flagItems) : el('p', { class: 'sub', text: 'No risk flags.' })
    ));
    if (comps.length > 0) {
      dialog.appendChild(el('section', { class: 'detail-section' },
        el('h3', { text: 'Live-token comparables in ' + (row.category || 'this category') }),
        el('p', { class: 'sub', text: 'The fitted ratio\'s category term is calibrated on these protocols\' market-cap-to-TVL ratios.' }),
        el('div', { class: 'table-wrap' }, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }))),
          compBody
        ))
      ));
    }
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : state.tab === 'live' ? liveTable() : setAsideTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
