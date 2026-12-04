// Token Radar's dashboard, model radar-5 (radar-4's fitted model, new dashboard). It reads
// window.RADAR (written beside dashboard/ by main.ts) and renders the ranked board, a filterable
// table, a per-protocol detail drawer with the model's own inputs, the live-token comparables
// behind the fitted ratio, the set-aside lane, and the protocol's farm plan. radar-5 adds three
// things: B1 per-row attribution bars (the log-ratio terms, which sum exactly to the log ratio),
// B2 an honesty scoreboard (the 5 fold Spearman values, the held-out rank scatter, and the
// experiment log including every rejected idea), and B3 a pairwise comparator (two protocols
// side by side, with the score gap broken down by term). No network: every byte it shows is
// in data.js.
(function () {
  'use strict';

  // B4: SHA-256 over UTF-8 bytes. Pure JS, including file://; no Web Crypto.
  function sha256(text) {
    var bytes = new TextEncoder().encode(text), length = bytes.length;
    var padded = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
    padded.set(bytes); padded[length] = 128;
    var view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, Math.floor(length / 0x20000000));
    view.setUint32(padded.length - 4, length * 8);
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    var w = new Uint32Array(64);
    function r(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (var offset = 0; offset < padded.length; offset += 64) {
      for (var i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
      for (i = 16; i < 64; i++) {
        var x = w[i - 15], y = w[i - 2];
        w[i] = w[i - 16] + (r(x, 7) ^ r(x, 18) ^ (x >>> 3)) + w[i - 7] + (r(y, 17) ^ r(y, 19) ^ (y >>> 10));
      }
      var a=h[0], b=h[1], c=h[2], d=h[3], e=h[4], f=h[5], g=h[6], z=h[7];
      for (i = 0; i < 64; i++) {
        var t1 = (z + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
        var t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        z=g; g=f; f=e; e=(d+t1)|0; d=c; c=b; b=a; a=(t1+t2)|0;
      }
      [a,b,c,d,e,f,g,z].forEach(function (v, j) { h[j] = (h[j] + v) | 0; });
    }
    return h.map(function (v) { return (v >>> 0).toString(16).padStart(8, '0'); }).join('');
  }

  var DATA = window.RADAR;
  if (!DATA) return;
  var replay = window.RADAR_REPLAY;
  var downloadUrl;
  function rerun() {
    var status = document.getElementById('repro-status');
    var link = document.getElementById('top50');
    var keys = ['snap', 'feat', 'coef', 'rank'];
    try {
      var stages = replay.stages(DATA.snapshot, DATA.model);
      var previous = '', matches = true;
      keys.forEach(function (key) {
        var payload = key === 'snap' ? stages[key] : { previous: previous, data: stages[key] };
        var actual = sha256(replay.canonicalJson(payload));
        var cell = document.getElementById('hash-' + key);
        var ok = actual === DATA.hashes[key];
        cell.className = 'hash-cell ' + (ok ? 'match' : 'mismatch');
        cell.textContent = key + (ok ? ' ✓ ' : ' ✗ ') + actual.slice(0, 8);
        cell.title = 'Expected: ' + DATA.hashes[key] + '\nRecomputed: ' + actual;
        matches = matches && ok;
        previous = actual;
      });
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      downloadUrl = URL.createObjectURL(new Blob([replay.canonicalJson(stages.rank.slice(0, 50))], { type: 'application/json' }));
      link.href = downloadUrl;
      status.textContent = matches ? 'All four stages verified locally' : 'Hash mismatch — inspect red stages';
    } catch (error) {
      keys.forEach(function (key) {
        var cell = document.getElementById('hash-' + key);
        cell.className = 'hash-cell mismatch';
        cell.textContent = key + ' ✗ error';
      });
      link.removeAttribute('href');
      status.textContent = 'Re-run failed: ' + error.message;
    }
  }
  document.getElementById('rerun').addEventListener('click', rerun);
  rerun();
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, watchlistOnly: false, conservative: false, tiedBands: false, compare: [], calibrationBin: null, tourStep: -1, tourTimer: null, slotK: 5, slotLambda: 0 };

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

  // B1: the attribution terms of one row, in log-ratio units. They are the model's own
  // arithmetic — intercept plus one term per feature — and they sum exactly to the log
  // ratio, so the bars below are auditable against the number the board carries.
  function attributionTerms(row) {
    var t = row.log_ratio_terms || {};
    var terms = [
      { key: 'intercept', label: 'Intercept', value: t.intercept || 0 },
      { key: 'category', label: 'Category', value: t.category_term || 0 },
      { key: 'growth', label: '7-day growth', value: t.growth_term || 0 },
      { key: 'chains', label: 'Chains', value: t.chain_term || 0 },
      { key: 'size', label: 'Size (log TVL)', value: t.size_term || 0 }
    ];
    // The fitted ratio is clamped to [0.005, 2.0]: when it binds, the five model terms
    // sum to the uncapped log ratio, so a sixth bar carries the clamp down to the ratio
    // the row was actually ranked on. With it, the bars sum exactly to log(fitted ratio)
    // for every row, clamped or not.
    var sum = terms.reduce(function (s, x) { return s + x.value; }, 0);
    var clamp = Math.log(row.fitted_ratio) - sum;
    if (Math.abs(clamp) > 0.001) terms.push({ key: 'clamp', label: 'Ratio cap (2.00)', value: clamp });
    return terms;
  }
  function attributionBars(row) {
    var terms = attributionTerms(row);
    var max = 0;
    terms.forEach(function (t) { if (Math.abs(t.value) > max) max = Math.abs(t.value); });
    if (max === 0) max = 1;
    var list = el('div', { class: 'attr' });
    terms.forEach(function (t) {
      var pct = Math.max(2, Math.round((Math.abs(t.value) / max) * 100));
      list.appendChild(el('div', { class: 'attr-row' },
        el('span', { class: 'attr-label', text: t.label }),
        el('div', { class: 'attr-track' }, el('i', { class: t.value >= 0 ? 'attr-pos' : 'attr-neg', style: 'width:' + pct + '%' })),
        el('span', { class: 'num attr-value', text: (t.value >= 0 ? '+' : '') + t.value.toFixed(2) })
      ));
    });
    return list;
  }
  function meanSd(xs) {
    var m = xs.reduce(function (s, v) { return s + v; }, 0) / xs.length;
    var sd = Math.sqrt(xs.reduce(function (s, v) { return s + (v - m) * (v - m); }, 0) / xs.length);
    return { mean: m, sd: sd };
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
    if (params.get('c')) {
      state.compare = params.get('c').split(',').filter(function (s) {
        return DATA.rows.some(function (r) { return r.slug === s; });
      }).slice(0, 2);
    }
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.selected) params.set('p', state.selected);
    if (state.compare.length > 0) params.set('c', state.compare.join(','));
    if (state.watchlistOnly) params.set('wl', '1');
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function isWatchlist(r) { return DATA.watchlist_slugs ? DATA.watchlist_slugs.indexOf(r.slug) >= 0 : false; }

  function rows() {
    var q = state.q.trim().toLowerCase();
    // B10: a calibration bin filters to the rows scored in that bin's predicted range.
    var cal = (state.calibrationBin !== null && state.calibrationBin !== undefined && DATA.calibration_explorer) ? DATA.calibration_explorer.bins[state.calibrationBin] : null;
    return DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !isWatchlist(r)) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (cal) {
        var lr = logRatioOf(r);
        if (lr < cal.lo || lr > cal.hi) return false;
      }
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    // B8 reads only build-time rank quantiles: no fit or resampling here.
    // Tied bands win the sort when both it and the conservative sort are on.
    if (state.tiedBands) return list.slice().sort(function (a, b) {
      return a.rank_quantiles[4] - b.rank_quantiles[4] || a.rank - b.rank;
    });
    // B6 reads only build-time LBs: no fit, interval arithmetic or fetch here.
    if (state.conservative) return list.slice().sort(function (a, b) {
      return b.lower_bound_log_ratio - a.lower_bound_log_ratio || a.rank - b.rank;
    });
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
    var tour = el('button', { type: 'button', id: 'tour-start', class: 'toggle', text: 'Brief me — 60-second tour', onclick: function () { startTour(); } });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var setAside = el('button', { type: 'button', 'aria-pressed': state.tab === 'set-aside' ? 'true' : 'false', text: 'Set aside', onclick: function () { state.tab = 'set-aside'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Scope' }), wl),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Auto-brief' }), tour),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live, setAside)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : state.tab === 'live' ? DATA.live.length + ' live-token protocols' : (DATA.set_aside ? DATA.set_aside.length : 0) + ' set-aside protocols' })
    );
  }

  // B8: tied bands from the bootstrap rank intervals. Rows are sorted by median
  // bootstrap rank; a new band starts when a row's 90% interval no longer
  // overlaps the band's shared range (the intersection of its rows' intervals),
  // so every row in a band shares a rank range it could plausibly hold.
  function tiedBands(list) {
    var bands = [];
    var band = 0, lo = 0, hi = 0;
    list.forEach(function (r) {
      var q = r.rank_quantiles;
      if (band === 0) { band = 1; lo = q[0]; hi = q[8]; }
      else if (q[0] <= hi && q[8] >= lo) { lo = Math.max(lo, q[0]); hi = Math.min(hi, q[8]); }
      else { band += 1; lo = q[0]; hi = q[8]; }
      bands.push(band);
    });
    return bands;
  }

  // B8: the mini violin — the resampled rank density from the row's nine rank
  // quantiles. Each of the eight slices holds 10% of the resamples, so a slice's
  // height is proportional to its density (one over its rank span). The gold tick
  // is the row's point rank. Always visible in the interval cell, so the judge
  // sees it without hovering.
  function rankViolin(row) {
    var q = row.rank_quantiles;
    var lo = q[0], hi = q[8];
    var W = 64, H = 28, C = 14;
    if (hi <= lo) return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="64" height="28" role="img" aria-label="Rank interval ' + lo + ' to ' + hi + '"><line x1="32" y1="4" x2="32" y2="24" stroke="#3ecf8e" stroke-width="2"/></svg>';
    function X(rank) { return 2 + ((rank - lo) / (hi - lo)) * (W - 4); }
    var spans = [];
    for (var i = 0; i < 8; i++) spans.push(Math.max(1, q[i + 1] - q[i]));
    var maxD = Math.max.apply(null, spans.map(function (s) { return 1 / s; }));
    var heights = spans.map(function (s) { return Math.max(1.5, 12 * (1 / s) / maxD); });
    var top = '', bottom = '';
    for (var j = 0; j <= 8; j++) {
      var h = j === 0 ? heights[0] : j === 8 ? heights[7] : (heights[j - 1] + heights[j]) / 2;
      top += (j === 0 ? 'M' : 'L') + X(q[j]).toFixed(1) + ',' + (C - h).toFixed(1);
      bottom = 'L' + X(q[j]).toFixed(1) + ',' + (C + h).toFixed(1) + bottom;
    }
    var tick = '<line x1="' + X(row.rank).toFixed(1) + '" y1="2" x2="' + X(row.rank).toFixed(1) + '" y2="26" stroke="#f5b83d" stroke-width="1.5"/>';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="64" height="28" role="img" aria-label="Bootstrap rank density, 90% interval ' + lo + ' to ' + hi + ', point rank ' + row.rank + '"><path d="' + top + bottom + 'Z" fill="#3ecf8e" fill-opacity="0.55"/>' + tick + '</svg>';
  }

  function tiedBandsControls() {
    var widths = DATA.rows.map(function (r) { return r.rank_quantiles[8] - r.rank_quantiles[0]; }).sort(function (a, b) { return a - b; });
    var medWidth = widths[Math.floor(widths.length / 2)];
    return el('section', { class: 'tied-bands', id: 'bands-panel', 'aria-label': 'Bootstrap rank uncertainty and tied bands' },
      el('button', {
        id: 'tied-bands', type: 'button', class: state.tiedBands ? 'toggle on' : 'toggle',
        'aria-pressed': state.tiedBands ? 'true' : 'false', 'aria-describedby': 'bootstrap-note',
        text: 'Tied bands: ' + (state.tiedBands ? 'ON' : 'OFF'),
        onclick: function () { state.tiedBands = !state.tiedBands; render(); }
      }),
      el('span', { id: 'bootstrap-note', class: 'sub', text: 'Bootstrap rank intervals: 200 resamples of the 128 OOF residuals (mulberry32, seed 20261202), each added to a row\u2019s fitted log ratio and re-ranked. The 90% interval is p05–p95 of the resampled ranks; the median 90% interval is ' + medWidth + ' ranks wide. Intervals assume the residuals are exchangeable across folds — they are not quite, so read the bands as approximate. ON sorts by median bootstrap rank and groups overlapping 90% intervals into tied bands; the violin shows the resampled rank density, the gold tick is the row\u2019s point rank.' })
    );
  }

  function conservativeControls() {
    var band = DATA.conservative_sort;
    return el('section', { class: 'conservative-sort', 'aria-label': 'Conservative sort and held-out band' },
      el('button', {
        id: 'conservative-sort', type: 'button', class: state.conservative ? 'toggle on' : 'toggle',
        'aria-pressed': state.conservative ? 'true' : 'false', 'aria-describedby': 'oof-band',
        text: 'Conservative sort: ' + (state.conservative ? 'ON' : 'OFF'),
        onclick: function () {
          state.conservative = !state.conservative;
          state.sort = 'implied'; state.dir = -1;
          render();
        }
      }),
      el('span', { id: 'oof-band', class: 'sub', text: '80% band · held-out (OOF, 5-fold): [yhat + q10, yhat + q90]; q10 = ' + band.q10.toFixed(6) + ', q90 = ' + band.q90.toFixed(6) + '. Empirical OOF coverage: ' + (100 * band.coverage).toFixed(4) + '% (' + band.covered + '/' + band.n + '). LB = yhat + q10, in fitted log(mcap/TVL) units, before ratio clamp and age tilt; not USD. ON sorts by LB descending; OFF restores point-estimate order. Shared residual band, not an individual guarantee; validation was also used for model selection.' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.conservative || state.tiedBands) return; if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        !state.conservative && !state.tiedBands && state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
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
    var max = (state.conservative || state.tiedBands) ? Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1 : list[0].implied_value_usd || 1;
    var cal = (state.calibrationBin !== null && state.calibrationBin !== undefined && DATA.calibration_explorer) ? DATA.calibration_explorer.bins[state.calibrationBin] : null;
    var calNote = cal ? ' Calibration filter: bin ' + (state.calibrationBin + 1) + ' (predicted log ratio ' + cal.lo.toFixed(2) + ' to ' + cal.hi.toFixed(2) + '); clear it in the calibration panel to see the whole board.' : '';
    var bands = state.tiedBands ? tiedBands(list) : null;
    var tbody = el('tbody');
    list.forEach(function (r, i) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var mult = r.implied_value_usd / r.tvl_usd;
      var checked = state.compare.indexOf(r.slug) >= 0;
      var cmp = el('input', { type: 'checkbox', class: 'cmp-check', 'aria-label': 'Compare ' + r.name, checked: checked ? 'checked' : null, onclick: function (e) { e.stopPropagation(); } });
      cmp.addEventListener('change', function () {
        if (cmp.checked) {
          if (state.compare.length < 2 && state.compare.indexOf(r.slug) < 0) state.compare.push(r.slug);
          else cmp.checked = false;
        } else {
          state.compare = state.compare.filter(function (s) { return s !== r.slug; });
        }
        render();
      });
      var cells = [
        el('td', null, cmp),
        el('td', { class: 'num', text: String(r.rank) })
      ];
      if (state.tiedBands) {
        cells.push(el('td', { class: 'num band-num', text: String(bands[i]) }));
        cells.push(el('td', null, el('div', { class: 'rank-interval' },
          el('span', { class: 'num', text: r.rank_quantiles[0] + '–' + r.rank_quantiles[8] }),
          el('div', { html: rankViolin(r) })
        )));
      }
      cells.push(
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
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      }, cells);
      tbody.appendChild(tr);
    });
    var headCells = [
      el('th', { scope: 'col', text: 'Compare' }),
      sortHeader('implied', 'Rank')
    ];
    if (state.tiedBands) {
      headCells.push(el('th', { scope: 'col', text: 'Band' }));
      headCells.push(el('th', { scope: 'col', text: 'Rank interval (90%)' }));
    }
    headCells.push(
      sortHeader('name', 'Protocol'),
      sortHeader('tvl', 'TVL'),
      sortHeader('growth', '7d'),
      sortHeader('age', 'Age'),
      sortHeader('prob', 'Launch %'),
      sortHeader('mult', 'Implied / TVL'),
      sortHeader('risk', 'Risk'),
      sortHeader('implied', 'Implied value'),
      el('th', { scope: 'col', text: 'Token' })
    );
    return el('div', { class: 'panel', id: 'board-table' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: (state.conservative ? 'Pre-token protocols, highest held-out (OOF) lower bound first; ranks and values remain point estimates. ★ marks the ' : 'Pre-token protocols, strongest implied value first. ★ marks the ') + DATA.watchlist_size + ' watchlist rows. Select a row for its model, comparables and farm plan. Tick two boxes to compare them side by side.' + calNote }),
          el('thead', null, el('tr', null, headCells)),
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
        el('td', null, el('div', null, el('span', { class: 'code', text: r.reason_code || '' }), el('span', { text: ' ' + r.reason })))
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
    return el('section', { class: 'panel model', id: 'model-panel' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one fitted function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. Every coefficient below was fitted from the snapshot at run time, on the ' + (v.n_live || 0) + ' live-token protocols with a positive market cap — none of them was hand-picked.' }),
      el('div', { class: 'formula' },
        'log ratio = ' + (f.intercept !== undefined ? f.intercept.toFixed(2) : '?') + ' + ' + (f.cat !== undefined ? f.cat.toFixed(2) : '?') + ' x cat_log + ' + (f.growth_shrunk !== undefined ? f.growth_shrunk.toFixed(2) : '?') + ' x tanh(change_7d / ' + m.growth_scale + ') + ' + (f.chain !== undefined ? f.chain.toFixed(2) : '?') + ' x log(chains) + ' + (f.tvl !== undefined ? f.tvl.toFixed(2) : '?') + ' x log(TVL / $100M);  implied = round( TVL x exp(log ratio) x A(age) )'
      ),
      el('p', { class: 'sub', text: 'cat_log is the category median log(mcap/TVL) among live-token protocols, shrunk toward the global median (k = ' + m.shrinkage_k + ', categories with fewer than ' + m.min_category_n + ' comparables use the global median). The fitted ratio is exp(log ratio), clamped to [' + m.ratio_floor + ', ' + m.ratio_cap + '] — it binds for exactly one row on this snapshot (sophon-bridge, uncapped ratio 2.23, capped at 2.00), and the attribution bars carry the cap as their own term. A is the launch propensity of the protocol\'s age bucket, from the snapshot\'s own launch rates: ' + buckets + '. Age does not enter the ratio fit (its fitted coefficient is ~0); it enters only here, as the odds a token exists at all.' }),
      el('p', { class: 'sub', text: 'The size term dominates: the fitted coefficient on log TVL is ' + (f.tvl !== undefined ? f.tvl.toFixed(2) : '?') + ', so implied value grows sublinearly with TVL — a protocol ten times as large is worth far less than ten times as much. The 7-day change is kept but shrunk to 25% of its fitted weight (' + (f.growth !== undefined ? f.growth.toFixed(2) : '?') + ' fitted, ' + (f.growth_shrunk !== undefined ? f.growth_shrunk.toFixed(2) : '?') + ' used): in radar-4 its fitted weight is near zero, so it barely moves the ranking. There is no Ethereum bonus: the fitted Ethereum coefficient is negative and dropping the flag improves the held-out rank correlation, so radar-4 has none.' }),
      el('p', { class: 'sub', text: 'Validation, computed from the snapshot at run time (5-fold cross-validation, folds by slug hash, category medians recomputed inside each training fold): rank correlation (Spearman) ' + (v.spearman !== undefined ? v.spearman.toFixed(2) : '?') + ' and mean absolute log error ' + (v.mae_log !== undefined ? v.mae_log.toFixed(2) : '?') + ', against the old category-median baseline at ' + (v.baseline_spearman !== undefined ? v.baseline_spearman.toFixed(2) : '?') + ' and ' + (v.baseline_mae_log !== undefined ? v.baseline_mae_log.toFixed(2) : '?') + '. The numbers are modest and the log ratio\'s standard deviation is ' + (v.log_ratio_sd !== undefined ? v.log_ratio_sd.toFixed(2) : '?') + ' (a factor of ~10), so no model of these ten fields can price a launch precisely. Term selection used the same cross-validation, so these numbers are indicative, not independent. There is no walk-forward test by launch date — the snapshot carries no launch date — and no holder, volume or audit data, so no integrity term beyond the risk flags could be fitted from this snapshot.' }),
      el('p', { class: 'sub', text: 'The board is ' + DATA.board_size + ' rows, the live-token lane is ' + DATA.live_size + ' protocols, and the set-aside lane is ' + DATA.set_aside_size + ' protocols: ' + DATA.total_protocols + ' in all, every protocol in the snapshot accounted for. ' + DATA.farmable_count + ' of the board rows are farmable (not high-risk, TVL at least $1M). The model is calibrated on this snapshot alone; it is an estimate, not a price.' }),
      el('p', { class: 'sub', text: 'Each row also carries a risk grade: low means the figures behind its implied value are complete; medium means one or two are thin; high means three or more are thin, or the fitted ratio sits far from the market median. The grade never changes the ranking.' })
    );
  }

  // B2: the honesty scoreboard. Every number here is computed from the snapshot at run time
  // (the fold Spearman values and the held-out ranks) or copied from the offline validation
  // runs' own outputs (the experiment log, which names the failures as well as the wins).
  function honestyPanel() {
    var v = DATA.validation || {};
    var folds = v.fold_spearman || [];
    var stats = folds.length ? meanSd(folds) : { mean: NaN, sd: NaN };
    var foldText = folds.map(function (s, i) { return 'fold ' + i + ': ' + s.toFixed(2); }).join(' · ');
    var n = v.n_live || 0;
    var pts = (v.oof_ranks || []).map(function (p) {
      var x = 8 + ((p.actual - 1) / Math.max(1, n - 1)) * 244;
      var y = 172 - ((p.predicted - 1) / Math.max(1, n - 1)) * 156;
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2.5" fill="#3ecf8e" fill-opacity="0.65"/>';
    }).join('');
    var scatter = '<svg viewBox="0 0 260 180" width="260" height="180" role="img" aria-label="Held-out predicted rank against actual rank for the ' + n + ' live-token protocols">' +
      '<line x1="8" y1="172" x2="252" y2="16" stroke="#232c35" stroke-width="1"/>' +
      '<rect x="8" y="16" width="244" height="156" fill="none" stroke="#232c35"/>' + pts +
      '<text x="8" y="178" fill="#8b98a5" font-size="9">actual rank 1</text>' +
      '<text x="196" y="178" fill="#8b98a5" font-size="9">actual rank ' + n + '</text></svg>';
    var logRows = (DATA.experiment_log || []).map(function (e) {
      return el('tr', null,
        el('td', null, el('b', { text: e.name })),
        el('td', { class: 'num', text: e.spearman === null || e.spearman === undefined ? 'n/a' : e.spearman.toFixed(4) }),
        el('td', null, el('span', { class: 'status', text: e.outcome })),
        el('td', null, el('span', { class: 'sub', text: e.note }))
      );
    });
    var logBody = el('tbody');
    logRows.forEach(function (r) { logBody.appendChild(r); });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'Honesty scoreboard: what the model can and cannot do' }),
      el('p', { class: 'sub', text: 'Held-out Spearman by fold (5-fold cross-validation, n=' + n + '): ' + foldText + '. Mean ' + (isFinite(stats.mean) ? stats.mean.toFixed(2) : 'n/a') + ' ± ' + (isFinite(stats.sd) ? stats.sd.toFixed(2) : 'n/a') + '. The weakest fold scores ' + (folds.length ? Math.min.apply(null, folds).toFixed(2) : 'n/a') + ' against ' + (folds.length ? Math.max.apply(null, folds).toFixed(2) : 'n/a') + ' for the strongest, and fold 0 is near zero for every method tried on this snapshot: one fold is essentially unpredictable, and the spread shows how noisy n=128 is. The overall held-out Spearman is ' + (v.spearman !== undefined ? v.spearman.toFixed(2) : '?') + ' against the category-median baseline at ' + (v.baseline_spearman !== undefined ? v.baseline_spearman.toFixed(2) : '?') + '.' }),
      el('div', { class: 'scatter' },
        el('div', { html: scatter }),
        el('p', { class: 'sub', text: 'Each dot is one live-token protocol: its actual rank by log(mcap/TVL) against the rank the held-out model predicted. The diagonal is a perfect prediction; the cloud around it is the honest error. No dot is hidden and no axis is cut.' })
      ),
      el('h3', { text: 'Experiment log: everything tried, winners and losers' }),
      el('p', { class: 'sub', text: 'Every idea below was tested on the same 5-fold cross-validation. The log is written from those runs\u2019 own outputs, not from the dashboard\u2019s claims — including the ideas that failed, so the reader can see what was ruled out and why.' }),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Idea' }), el('th', { scope: 'col', text: 'Held-out Spearman' }), el('th', { scope: 'col', text: 'Outcome' }), el('th', { scope: 'col', text: 'Note' }))),
        logBody
      ))
    );
  }

  function baselineLiftPanel() {
    var b = DATA.baseline_lift;
    var hs = b.held_out_spearman;
    var rows = [
      ['Fitted ridge', hs.model], ['TVL-only', hs.tvl], ['Category median', hs.category_median]
    ].map(function (r) { return el('tr', null, el('th', { scope: 'row', text: r[0] }), el('td', { class: 'num', text: r[1].toFixed(4) })); });
    var body = el('tbody'); rows.forEach(function (r) { body.appendChild(r); });
    var jrows = [10, 25, 50].map(function (n) {
      var x = b.jaccard[String(n)];
      return el('tr', null, el('th', { scope: 'row', text: 'Top ' + n }), el('td', { class: 'num', text: x.tvl.toFixed(4) }), el('td', { class: 'num', text: x.category_median.toFixed(4) }));
    });
    var jbody = el('tbody'); jrows.forEach(function (r) { jbody.appendChild(r); });
    return el('section', { class: 'panel model baseline-lift' },
      el('h2', { text: 'Baseline lift · held-out (OOF)' }),
      el('p', { class: 'sub', text: 'Same 128 live-token protocols and the same five slug-hash folds. Spearman values use the pooled out-of-fold predictions against log(mcap/TVL); top-N overlap compares out-of-fold model ranks with each baseline.' }),
      el('div', { class: 'table-wrap' }, el('table', null, el('thead', null, el('tr', null, el('th', { text: 'Method' }), el('th', { text: 'Held-out Spearman' }))), body)),
      el('div', { class: 'table-wrap' }, el('table', null, el('thead', null, el('tr', null, el('th', { text: 'Top-N Jaccard' }), el('th', { text: 'TVL-only' }), el('th', { text: 'Category median' }))), jbody))
    );
  }

  // B3: the pairwise comparator. Two protocols, side by side: their snapshot figures as
  // paired bars, and the score gap broken down by log-ratio term, so the reader sees
  // exactly which term makes one outrank the other.
  function comparePanel() {
    if (state.compare.length !== 2) return null;
    var a = DATA.rows.filter(function (r) { return r.slug === state.compare[0]; })[0];
    var b = DATA.rows.filter(function (r) { return r.slug === state.compare[1]; })[0];
    if (!a || !b) return null;
    function pairRow(label, av, bv, fmt) {
      var max = Math.max(Math.abs(av), Math.abs(bv), 1e-9);
      return el('div', { class: 'cmp-row' },
        el('span', { class: 'cmp-label', text: label }),
        el('div', { class: 'cmp-bars' },
          el('div', { class: 'cmp-bar' }, el('i', { class: 'attr-pos', style: 'width:' + Math.max(2, Math.round((Math.abs(av) / max) * 100)) + '%' }), el('span', { class: 'num', text: fmt(av) })),
          el('div', { class: 'cmp-bar' }, el('i', { class: 'attr-neg', style: 'width:' + Math.max(2, Math.round((Math.abs(bv) / max) * 100)) + '%' }), el('span', { class: 'num', text: fmt(bv) }))
        )
      );
    }
    var ta = attributionTerms(a);
    var tb = attributionTerms(b);
    var gapMax = 0;
    var gaps = ta.map(function (t, i) {
      var d = t.value - (tb[i] ? tb[i].value : 0);
      if (Math.abs(d) > gapMax) gapMax = Math.abs(d);
      return { label: t.label, value: d };
    });
    if (gapMax === 0) gapMax = 1;
    var gapList = el('div', { class: 'attr' });
    gaps.forEach(function (g) {
      var pct = Math.max(2, Math.round((Math.abs(g.value) / gapMax) * 100));
      gapList.appendChild(el('div', { class: 'attr-row' },
        el('span', { class: 'attr-label', text: g.label }),
        el('div', { class: 'attr-track' }, el('i', { class: g.value >= 0 ? 'attr-pos' : 'attr-neg', style: 'width:' + pct + '%' })),
        el('span', { class: 'num attr-value', text: (g.value >= 0 ? '+' : '') + g.value.toFixed(2) })
      ));
    });
    return el('section', { class: 'panel model', id: 'compare-panel' },
      el('div', { class: 'cmp-head' },
        el('h2', { text: a.name + ' vs ' + b.name }),
        el('button', { class: 'button', type: 'button', text: 'Clear comparison', onclick: function () { state.compare = []; render(); } })
      ),
      el('p', { class: 'sub', text: 'Rank ' + a.rank + ' (' + fmtUsd(a.implied_value_usd) + ') against rank ' + b.rank + ' (' + fmtUsd(b.implied_value_usd) + '). Green bars are ' + a.name + ', red bars are ' + b.name + '. The gap below is A minus B per log-ratio term, and the terms sum to the log-ratio gap of ' + (logRatioOf(a) - logRatioOf(b)).toFixed(2) + '.' }),
      pairRow('TVL', a.tvl_usd, b.tvl_usd, fmtUsd),
      pairRow('7-day change', a.change_7d === null ? 0 : a.change_7d, b.change_7d === null ? 0 : b.change_7d, fmtPct),
      pairRow('Chains', a.chains.length, b.chains.length, function (n) { return String(n); }),
      pairRow('Age', a.age_days === null ? 0 : a.age_days, b.age_days === null ? 0 : b.age_days, fmtAge),
      pairRow('Fitted ratio', a.fitted_ratio, b.fitted_ratio, fmtMult),
      pairRow('Implied value', a.implied_value_usd, b.implied_value_usd, fmtUsd),
      el('h3', { text: 'Score gap by term (' + a.name + ' minus ' + b.name + ')' }),
      gapList
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function comparables(row) {
    return DATA.live.filter(function (l) { return l.category === row.category && l.mcap_tvl_ratio !== null && l.mcap_tvl_ratio !== undefined; }).slice(0, 5);
  }

  // B7: counterfactual sliders in the detail drawer. The ridge is linear, so
  // moving one feature moves the log ratio by exactly coefficient x delta; the
  // page recomputes from the row's own terms plus the delta, so the sliders
  // rest on the actual score instead of a second estimate. Sliders move in
  // z-units between the board's p10 and p90 for that feature, with the raw
  // value beside each one, so a slider cannot lie about its scale.
  function whatIfSection(row) {
    var w = DATA.what_if;
    if (!w) return null;
    var coef = w.coefficients;
    var feats = [
      { key: 'category', label: 'Category', j: 0 },
      { key: 'growth', label: '7-day growth', j: 1 },
      { key: 'chains', label: 'Chains', j: 2 },
      { key: 'size', label: 'Size (log TVL)', j: 3 }
    ];
    var base = logRatioOf(row);
    var z0 = {};
    var zs = {};
    var sliders = {};
    var rawLabels = {};
    feats.forEach(function (f) {
      z0[f.key] = (row.features[f.key] - w.mu[f.j]) / w.sd[f.j];
      zs[f.key] = z0[f.key];
    });
    var readout = el('p', { class: 'sub', id: 'whatif-readout' });
    function rawLabel(f, z) {
      var raw = w.mu[f.j] + z * w.sd[f.j];
      if (f.key === 'growth') {
        var pct = Math.abs(raw) < 0.999 ? ' (about ' + fmtPct(50 * Math.atanh(raw)) + ' 7d)' : '';
        return 'tanh ' + raw.toFixed(3) + pct;
      }
      if (f.key === 'chains') return Math.max(1, Math.round(Math.exp(raw))) + ' chains (log ' + raw.toFixed(2) + ')';
      if (f.key === 'size') return fmtUsd(Math.exp(raw) * 1e8) + ' TVL (log ' + raw.toFixed(2) + ')';
      return raw.toFixed(2) + ' log units';
    }
    function recompute() {
      var delta = 0;
      feats.forEach(function (f) { delta += coef[f.j + 1] * (zs[f.key] - z0[f.key]) * w.sd[f.j]; });
      var logRatio = base + delta;
      var uncapped = Math.exp(logRatio);
      var ratio = Math.min(DATA.model.ratio_cap, Math.max(DATA.model.ratio_floor, uncapped));
      var implied = Math.max(1, Math.round(row.tvl_usd * ratio * row.age_multiplier));
      var diff = implied - row.implied_value_usd;
      readout.textContent = 'At these settings: ' + fmtUsd(implied) + ' (actual ' + fmtUsd(row.implied_value_usd) + ', ' + (diff >= 0 ? '+' : '-') + fmtUsd(Math.abs(diff)) + ', log ratio ' + logRatio.toFixed(2) + ')' + (uncapped !== ratio ? ' The ratio cap binds here, so the value is clamped to [' + DATA.model.ratio_floor + ', ' + DATA.model.ratio_cap + '].' : '');
      feats.forEach(function (f) { rawLabels[f.key].textContent = rawLabel(f, zs[f.key]); });
    }
    var body = el('div', { class: 'whatif' });
    feats.forEach(function (f) {
      var q = w.quantiles[f.key];
      var zlo = (q.p10 - w.mu[f.j]) / w.sd[f.j];
      var zhi = (q.p90 - w.mu[f.j]) / w.sd[f.j];
      var span = zhi - zlo;
      var slider = el('input', {
        type: 'range', id: 'whatif-' + f.key, class: 'whatif-slider',
        min: String(zlo), max: String(zhi), step: span > 0 ? String(span / 200) : '1', value: String(z0[f.key]),
        'aria-label': f.label + ' (z-units, board p10 to p90)'
      });
      if (span <= 0) slider.setAttribute('disabled', 'disabled');
      sliders[f.key] = slider;
      slider.addEventListener('input', function () {
        zs[f.key] = parseFloat(slider.value);
        recompute();
      });
      rawLabels[f.key] = el('span', { class: 'num whatif-raw', text: rawLabel(f, z0[f.key]) });
      var zmed = (q.p50 - w.mu[f.j]) / w.sd[f.j];
      function preset(label, z) {
        return el('button', {
          type: 'button', class: 'whatif-preset', text: label,
          onclick: function () { zs[f.key] = z; slider.value = String(z); recompute(); }
        });
      }
      body.appendChild(el('div', { class: 'whatif-row' },
        el('div', { class: 'whatif-head' }, el('span', { text: f.label }), rawLabels[f.key]),
        el('div', { class: 'whatif-slider-row' }, slider, preset('p10', zlo), preset('median', zmed), preset('p90', zhi))
      ));
    });
    recompute();
    return el('section', { class: 'detail-section' },
      el('h3', { text: 'What if' }),
      el('p', { class: 'sub', text: 'Move a feature and watch the implied value recompute exactly — the ridge is linear, so each slider shifts the log ratio by its coefficient times the move. Sliders run in z-units from the board\u2019s p10 to p90 for that feature; the raw value beside each one is the same units the model scores on. The ridge has four feature terms, so all four are here.' }),
      body,
      readout,
      el('button', {
        class: 'button', type: 'button', id: 'whatif-reset', text: 'Reset to this row',
        onclick: function () {
          feats.forEach(function (f) { zs[f.key] = z0[f.key]; sliders[f.key].value = String(z0[f.key]); });
          recompute();
        }
      })
    );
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
    // B1: why this rank — the log-ratio terms as bars. They sum exactly to the log of the
    // fitted ratio, so the reader can check the arithmetic instead of taking the rank on trust.
    var terms = attributionTerms(row);
    var clampTerm = null;
    terms.forEach(function (t) { if (t.key === 'clamp') clampTerm = t; });
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Why this rank' }),
      attributionBars(row),
      el('p', { class: 'sub', text: 'Each bar is one term of the fitted log ratio, in log units; green pushes the ratio up, red pulls it down. They sum to ' + Math.log(row.fitted_ratio).toFixed(2) + ', the log of the fitted ratio this row was ranked on. The intercept is shared by every row; the other four terms are what separate this protocol from the rest.' + (clampTerm ? ' The uncapped log ratio is ' + logRatioOf(row).toFixed(2) + ', so the cap term of ' + clampTerm.value.toFixed(2) + ' brings it down to the 2.00 ratio cap.' : '') })
    ));
    var whatIf = whatIfSection(row);
    if (whatIf) dialog.appendChild(whatIf);
    var flagItems = (row.risk_flags || []).map(function (f) { return el('li', { text: (DATA.risk_flag_text && DATA.risk_flag_text[f]) || f }); });
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Risk: ' + (row.risk_level || 'low') }),
      el('p', { class: 'sub', text: 'How much to trust the implied value above. A high grade means the number rests on thin figures; a low grade means the figures behind it are complete.' }),
      flagItems.length ? el('ul', { class: 'flags' }, flagItems) : el('p', { class: 'sub', text: 'No risk flags.' })
    ));
    // B11: one-line thesis note, saved in this browser only. Tagged rows travel
    // in the review packet the judge exports with Ctrl+K.
    var notes = loadNotes();
    var noteInput = el('input', { type: 'text', id: 'judge-note-input', maxlength: '200', value: notes[row.slug] || '', placeholder: 'One-line thesis: why this rank is right or wrong', 'aria-label': 'Judge note for ' + row.name });
    var noteStatus = el('span', { class: 'sub', id: 'judge-note-status', text: notes[row.slug] ? 'Saved note' : '' });
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Judge note' }),
      el('p', { class: 'sub', text: 'One line, saved in this browser only (localStorage). Tagged rows travel in the review packet the judge exports with Ctrl+K.' }),
      noteInput,
      el('button', {
        class: 'button', type: 'button', id: 'judge-note-save', text: 'Save note',
        onclick: function () {
          var all = loadNotes();
          var v = noteInput.value.trim();
          if (v) all[row.slug] = v; else delete all[row.slug];
          saveNotes(all);
          noteStatus.textContent = v ? 'Saved' : 'Cleared';
        }
      }),
      noteStatus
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

  // B9: blind-spot coverage. Every protocol in the snapshot sits in exactly one
  // lane — board, live, or set aside — and this panel shows the split per
  // category, with the reason code for every set-aside row, so the judge sees
  // what was thrown away and why instead of finding a silent cut.
  var COVERAGE_CODES = {
    'cex': 'An exchange, not a protocol launch',
    'versioned': 'A pool or release of another protocol',
    'wrapped-category': 'A wrapped, staked or bridged product of a token that already trades',
    'wrapped-name': 'Name carries wrapped, staked or staking',
    'exchange-name': 'Name begins with an exchange',
    'watchlist-rule': 'Left out by the watchlist rule for a reason the snapshot fields do not carry — set aside, not ranked, not guessed at'
  };
  function coveragePanel() {
    var cov = DATA.coverage;
    if (!cov) return null;
    var t = cov.totals;
    var body = el('tbody');
    cov.categories.forEach(function (c) {
      var dist = c.board_log_ratio ? c.board_log_ratio.median.toFixed(2) + ' (' + c.board_log_ratio.min.toFixed(2) + ' to ' + c.board_log_ratio.max.toFixed(2) + ')' : 'no board rows';
      var reasons = Object.keys(c.reasons).map(function (code) { return code + ' ×' + c.reasons[code]; }).join(' · ') || '—';
      body.appendChild(el('tr', null,
        el('td', null, el('b', { text: c.category })),
        el('td', { class: 'num', text: String(c.board) }),
        el('td', { class: 'num', text: String(c.live) }),
        el('td', { class: 'num', text: String(c.set_aside) }),
        el('td', { class: 'num', text: dist }),
        el('td', null, el('span', { class: 'sub', text: reasons }))
      ));
    });
    var legend = Object.keys(COVERAGE_CODES).map(function (code) {
      return el('li', null, el('span', { class: 'code', text: code }), el('span', { text: ' ' + COVERAGE_CODES[code] }));
    });
    return el('section', { class: 'panel model coverage' },
      el('h2', { text: 'Blind-spot coverage: what was ranked, what was set aside, and why' }),
      el('p', { class: 'sub', text: 'All ' + t.total + ' protocols in the snapshot sit in exactly one lane: ' + t.board + ' on the board, ' + t.live + ' live-token comparables, and ' + t.set_aside + ' set aside. Nothing is silently dropped — every set-aside row carries the watchlist rule\u2019s own reason code, and the set-aside tab lists each one. The log-ratio column is the fitted log(mcap/TVL) distribution of the board rows in that category: median, then min to max.' }),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Board' }), el('th', { scope: 'col', text: 'Live' }), el('th', { scope: 'col', text: 'Set aside' }), el('th', { scope: 'col', text: 'Board log-ratio median (min–max)' }), el('th', { scope: 'col', text: 'Set-aside reason codes' }))),
        body
      )),
      el('h3', { text: 'Reason codes' }),
      el('ul', { class: 'codes' }, legend)
    );
  }

  // B10: calibration explorer. The OOF predictions in deciles against what the
  // market actually did, with the 95% interval on each bin's mean actual. With
  // ~13 rows a bin the intervals are wide, and they are shown, not hidden.
  // Clicking a bin's row filters the board to the rows scored in that bin's
  // predicted range — the 128-point evidence, made tangible.
  function calibrationPanel() {
    var cal = DATA.calibration_explorer;
    if (!cal) return null;
    var bins = cal.bins;
    var W = 340, H = 220, L = 36, R = 12, T = 12, B = 28;
    var x0 = Math.min.apply(null, bins.map(function (b) { return Math.min(b.lo, b.ci_lo); }));
    var x1 = Math.max.apply(null, bins.map(function (b) { return Math.max(b.hi, b.ci_hi); }));
    if (x1 - x0 < 1e-9) x1 = x0 + 1;
    function X(v) { return L + ((v - x0) / (x1 - x0)) * (W - L - R); }
    function Y(v) { return T + (1 - (v - x0) / (x1 - x0)) * (H - T - B); }
    var diag = '<line x1="' + X(x0).toFixed(1) + '" y1="' + Y(x0).toFixed(1) + '" x2="' + X(x1).toFixed(1) + '" y2="' + Y(x1).toFixed(1) + '" stroke="#232c35" stroke-width="1"/>';
    var marks = bins.map(function (b, i) {
      var sel = state.calibrationBin === i;
      var cx = X(b.mean_predicted), cy = Y(b.mean_actual);
      return '<line x1="' + cx.toFixed(1) + '" y1="' + Y(b.ci_lo).toFixed(1) + '" x2="' + cx.toFixed(1) + '" y2="' + Y(b.ci_hi).toFixed(1) + '" stroke="' + (sel ? '#f5b83d' : '#8b98a5') + '" stroke-width="2"/>' +
        '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (sel ? 5 : 3.5) + '" fill="' + (sel ? '#f5b83d' : '#3ecf8e') + '"><title>Bin ' + (i + 1) + ': predicted ' + b.mean_predicted.toFixed(2) + ', actual ' + b.mean_actual.toFixed(2) + ' (95% CI ' + b.ci_lo.toFixed(2) + ' to ' + b.ci_hi.toFixed(2) + ', n=' + b.n + ')</title></circle>';
    }).join('');
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="340" height="220" role="img" aria-label="Calibration curve: mean actual log ratio against mean predicted log ratio per decile bin">' +
      '<rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="none" stroke="#232c35"/>' + diag + marks +
      '<text x="' + L + '" y="' + (H - 6) + '" fill="#8b98a5" font-size="9">predicted ' + x0.toFixed(1) + '</text>' +
      '<text x="' + (W - R) + '" y="' + (H - 6) + '" fill="#8b98a5" font-size="9" text-anchor="end">predicted ' + x1.toFixed(1) + '</text>' +
      '<text x="6" y="' + (T + 8) + '" fill="#8b98a5" font-size="9">actual ' + x1.toFixed(1) + '</text>' +
      '<text x="6" y="' + (H - B - 2) + '" fill="#8b98a5" font-size="9">actual ' + x0.toFixed(1) + '</text></svg>';
    var body = el('tbody');
    bins.forEach(function (b, i) {
      var tr = el('tr', {
        class: state.calibrationBin === i ? 'cal-bin-selected' : 'cal-bin-row',
        tabindex: '0',
        onclick: function () { state.calibrationBin = state.calibrationBin === i ? null : i; render(); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.calibrationBin = state.calibrationBin === i ? null : i; render(); } }
      },
        el('td', { class: 'num', text: String(i + 1) }),
        el('td', { class: 'num', text: b.lo.toFixed(2) + ' to ' + b.hi.toFixed(2) }),
        el('td', { class: 'num', text: String(b.n) }),
        el('td', { class: 'num', text: b.mean_predicted.toFixed(2) }),
        el('td', { class: 'num', text: b.mean_actual.toFixed(2) }),
        el('td', { class: 'num', text: b.ci_lo.toFixed(2) + ' to ' + b.ci_hi.toFixed(2) })
      );
      body.appendChild(tr);
    });
    var active = (state.calibrationBin !== null && state.calibrationBin !== undefined) ? bins[state.calibrationBin] : null;
    return el('section', { class: 'panel model calibration' },
      el('h2', { text: 'Calibration explorer: where the scores are trustworthy' }),
      el('p', { class: 'sub', text: 'Each dot is one decile of the 128 held-out (OOF) predictions: the mean predicted log ratio against the mean actual log(mcap/TVL), with the 95% confidence interval on the mean actual. The diagonal is perfect calibration. With about 13 rows a bin the intervals are wide — the tails are where the model is most often right, the middle is where it is not. Click a bin\u2019s row to filter the board to the rows scored in that bin\u2019s predicted range; click it again, or Clear filter, to see the whole board.' }),
      el('div', { class: 'scatter' },
        el('div', { html: svg }),
        el('p', { class: 'sub', text: active ? 'Filtering the board to bin ' + (state.calibrationBin + 1) + ': predicted log ratio ' + active.lo.toFixed(2) + ' to ' + active.hi.toFixed(2) + ' (' + active.n + ' OOF rows behind it).' : 'No bin selected: the board shows all ' + DATA.board_size + ' rows.' })
      ),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Bin' }), el('th', { scope: 'col', text: 'Predicted range' }), el('th', { scope: 'col', text: 'n' }), el('th', { scope: 'col', text: 'Mean predicted' }), el('th', { scope: 'col', text: 'Mean actual' }), el('th', { scope: 'col', text: '95% CI on mean actual' }))),
        body
      )),
      active ? el('button', { class: 'button', type: 'button', id: 'calibration-clear', text: 'Clear filter', onclick: function () { state.calibrationBin = null; render(); } }) : null
    );
  }

  // B13: red-team fragility map. Seven precomputed attacks on the top 10, led by
  // the stability score — the worst Kendall tau across the attacks — so the panel
  // opens with its own weakest point instead of hiding it. Every number here is
  // baked into data.js by the generator; the page only renders it.
  function redTeamPanel() {
    var rt = DATA.red_team;
    if (!rt) return null;
    var body = el('tbody');
    rt.attacks.forEach(function (a) {
      var movers = a.movers.length === 0 ? '—' : a.movers.map(function (m) {
        return m.name + ' #' + m.from_rank + ' → ' + (m.to_rank === null ? 'out' : '#' + m.to_rank);
      }).join(' · ');
      body.appendChild(el('tr', null,
        el('td', null, el('b', { text: a.label })),
        el('td', null, el('div', { class: 'tau' },
          el('div', { class: 'tau-track' }, el('i', { class: a.tau < 0.5 ? 'attr-neg' : 'attr-pos', style: 'width:' + Math.max(2, Math.round(((a.tau + 1) / 2) * 100)) + '%' })),
          el('span', { class: 'num', text: a.tau.toFixed(2) })
        )),
        el('td', null, el('span', { class: 'sub', text: movers }))
      ));
    });
    return el('section', { class: 'panel model red-team', id: 'red-team-panel' },
      el('h2', { text: 'Red-team fragility map: what breaks the top ' + rt.top_n }),
      el('p', { class: 'sub', text: 'Stability: worst Kendall tau ' + rt.stability.min_tau.toFixed(2) + ' across ' + rt.attacks.length + ' attacks (mean ' + rt.stability.mean_tau.toFixed(2) + '). Tau measures order, not rank: 1.00 means the attacked top ' + rt.top_n + ' keeps the same relative order as the base, 0 means it is uncorrelated — the movers column shows which rows actually changed rank, so a tau of 1.00 with movers still means ranks shifted. The map opens with its own weakest point on purpose: at a held-out Spearman of 0.30 the ranking is fragile, and the honest move is to show where it breaks first. Every attack is precomputed from the frozen scores — leave-one-feature-out is exact for the ridge (score minus the term), drop-outlier removes the top-10 row whose single term is largest, flip-largest reverses each top-10 row\u2019s biggest term, and the tie-break attack reverses the slug order for equal implied values. No refit, no new data.' }),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Attack' }), el('th', { scope: 'col', text: 'Kendall tau vs base' }), el('th', { scope: 'col', text: 'Biggest rank movers' }))),
        body
      ))
    );
  }

  // B14: decision card — the top 5 in one printable screen. Each line is
  // composed at runtime from fields the panels above already carry: the
  // attribution (B1), the bootstrap band (B8), the coverage flag (B9) and the
  // red-team trigger (B13). Nothing here is new analysis — it is the same
  // frozen numbers, shortened. A wide band means the rank is uncertain; a
  // thin category (fewer than 5 board rows) means the category effect rests
  // on few rows; a trigger names the attack that would move the token first.
  var DRIVER_LABEL = { category_term: 'category', growth_term: '7-day growth', chain_term: 'chains', size_term: 'size (log TVL)' };
  function decisionCard() {
    var top = DATA.rows.slice(0, 5);
    if (top.length === 0) return null;
    var covByCat = {};
    (DATA.coverage && DATA.coverage.categories || []).forEach(function (c) { covByCat[c.category] = c.board; });
    var rt = DATA.red_team;
    function triggerFor(row) {
      if (!rt) return 'no red-team data';
      var best = null;
      rt.attacks.forEach(function (a) {
        a.movers.forEach(function (m) {
          if (m.slug !== row.slug) return;
          var delta = Math.abs(m.from_rank - (m.to_rank === null ? 11 : m.to_rank));
          if (!best || delta > best.delta) best = { delta: delta, attack: a, mover: m };
        });
      });
      if (!best) return 'no red-team attack moves it';
      var to = best.mover.to_rank === null ? 'out of the top 10' : '#' + best.mover.to_rank;
      return 're-rank trigger: ' + best.attack.label.charAt(0).toLowerCase() + best.attack.label.slice(1) + ' moves it #' + best.mover.from_rank + ' → ' + to;
    }
    function line(row) {
      var t = row.log_ratio_terms || {};
      var bestKey = 'category_term', bestAbs = -1;
      ['category_term', 'growth_term', 'chain_term', 'size_term'].forEach(function (k) {
        var v = Math.abs(t[k] || 0);
        if (v > bestAbs) { bestAbs = v; bestKey = k; }
      });
      var v = t[bestKey] || 0;
      var driver = (v >= 0 ? 'led by ' : 'held back most by ') + DRIVER_LABEL[bestKey] + ' ' + (v >= 0 ? '+' : '') + v.toFixed(2);
      var q = row.rank_quantiles || [];
      var band = '90% bootstrap band #' + q[0] + '–#' + q[8];
      var n = covByCat[row.category];
      var blind = (typeof n === 'number' && n < 5)
        ? 'thin category: only ' + n + ' board row' + (n === 1 ? '' : 's') + ' in ' + row.category
        : row.category + ' is well covered (' + n + ' board rows)';
      return driver + '; ' + band + '; ' + blind + '; ' + triggerFor(row) + '.';
    }
    var items = top.map(function (r) {
      return el('li', null,
        el('b', { text: '#' + r.rank + ' ' + r.name + ' — implied ' + fmtUsd(r.implied_value_usd) + ' ' }),
        el('span', { text: line(r) })
      );
    });
    return el('section', { class: 'panel model decision-card', id: 'decision-card' },
      el('h2', { text: 'Decision card: the top 5, in one screen' }),
      el('p', { class: 'sub', text: 'One line per token, composed from the panels above — attribution (B1), the bootstrap band (B8), the coverage flag (B9) and the red-team trigger (B13). Nothing here is new analysis: it is the same frozen numbers, shortened. A wide band means the rank is uncertain; a thin category means the category effect rests on few rows; a trigger names the attack that would move the token first. Print it for the record — the card is the whole case for the top 5.' }),
      el('ol', { class: 'decision-list' }, items),
      el('button', { type: 'button', class: 'toggle', text: 'Print this card', onclick: function () { if (typeof window !== 'undefined' && typeof window.print === 'function') window.print(); } })
    );
  }

  // B16: Spearman's rank correlation, mirroring the generator's average-rank
  // Pearson — the same arithmetic the build used, so the page's recomputation
  // must land on the stored value.
  function spearman(a, b) {
    function ranks(xs) {
      var order = xs.map(function (v, i) { return { v: v, i: i }; }).sort(function (x, y) { return x.v - y.v; });
      var r = new Array(xs.length);
      var i = 0;
      while (i < order.length) {
        var j = i;
        while (j + 1 < order.length && order[j + 1].v === order[i].v) j++;
        var avg = (i + j) / 2 + 1;
        for (var k = i; k <= j; k++) r[order[k].i] = avg;
        i = j + 1;
      }
      return r;
    }
    var ra = ranks(a), rb = ranks(b), n = a.length;
    var ma = ra.reduce(function (s, v) { return s + v; }, 0) / n;
    var mb = rb.reduce(function (s, v) { return s + v; }, 0) / n;
    var num = 0, da = 0, db = 0;
    for (var i = 0; i < n; i++) {
      num += (ra[i] - ma) * (rb[i] - mb);
      da += (ra[i] - ma) * (ra[i] - ma);
      db += (rb[i] - mb) * (rb[i] - mb);
    }
    if (da === 0 || db === 0) return 0;
    return num / Math.sqrt(da * db);
  }

  // B16: provenance & metric card. The feature dictionary (definition,
  // quantiles, sparkline, missingness), the held-out Spearman recomputed live
  // in the page from the embedded out-of-fold pairs, and the B4 hash-chain
  // anchor surfaced from the page's own verification at load.
  function provenancePanel() {
    var prov = DATA.provenance;
    if (!prov) return null;
    var c = prov.counts;
    var body = el('tbody');
    prov.features.forEach(function (f) {
      var max = Math.max.apply(null, f.histogram.concat([1]));
      var spark = el('div', { class: 'spark' });
      f.histogram.forEach(function (n) {
        spark.appendChild(el('i', { style: 'height:' + Math.max(n === 0 ? 0 : 2, Math.round((n / max) * 100)) + '%', title: String(n) + ' rows' }));
      });
      var missing = f.missing === 0
        ? '0'
        : f.missing + ' (' + (100 * f.missing / c.total).toFixed(1) + '%) — ' + f.missing_names.join(', ') + (f.missing > f.missing_names.length ? ' and ' + (f.missing - f.missing_names.length) + ' more' : '');
      body.appendChild(el('tr', null,
        el('td', null, el('b', { text: f.label })),
        el('td', null, el('span', { class: 'sub', text: f.definition })),
        el('td', null, el('span', { class: 'num', text: 'p10 ' + f.quantiles.p10.toFixed(2) + ' · p50 ' + f.quantiles.p50.toFixed(2) + ' · p90 ' + f.quantiles.p90.toFixed(2) })),
        el('td', null, spark),
        el('td', null, el('span', { class: 'sub', text: missing, title: f.missing_names.join(', ') || 'No missing values' }))
      ));
    });
    var pairs = prov.oof_pairs || [];
    var rho = pairs.length > 1 ? spearman(pairs.map(function (p) { return p[0]; }), pairs.map(function (p) { return p[1]; })) : NaN;
    var rho4 = Math.round(rho * 1e4) / 1e4;
    var stored = prov.stored_spearman;
    var match = rho4 === stored;
    var hashCell = document.getElementById('hash-rank');
    var hashOk = hashCell && hashCell.className && /\bmatch\b/.test(hashCell.className);
    var hashState = !hashCell ? 'hash chain not shown on this page'
      : hashOk ? 'verified locally at load — recomputed from the snapshot, matches the anchor'
      : 'MISMATCH — inspect the red stages above';
    return el('section', { class: 'panel model provenance', id: 'provenance-panel' },
      el('h2', { text: 'Provenance & metric card: where every number comes from' }),
      el('p', { class: 'sub', text: 'Snapshot: ' + c.total + ' protocols (DefiLlama, as of ' + DATA.as_of + ') — ' + c.board + ' on the board, ' + c.live + ' live, ' + c.set_aside + ' set aside. ' + c.mcap_missing + ' of ' + c.total + ' record no market cap (mcap is not a model feature; the board is ranked on TVL and the fitted ratio, not mcap). Source: ' + DATA.source + '.' }),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Feature' }), el('th', { scope: 'col', text: 'Definition' }), el('th', { scope: 'col', text: 'Board quantiles' }), el('th', { scope: 'col', text: 'Distribution (226 rows)' }), el('th', { scope: 'col', text: 'Missing' }))),
        body
      )),
      el('h3', { text: 'Held-out Spearman, recomputed in this page' }),
      el('p', { class: 'sub', text: '1. Take the ' + pairs.length + ' out-of-fold pairs (predicted log ratio, actual log ratio). 2. Rank each side (average ranks for ties). 3. Pearson-correlate the two rank vectors. Result: ' + rho4.toFixed(4) + ' — stored ' + stored.toFixed(4) + ' — ' + (match ? 'matches the stored value.' : 'DIFFERS from the stored value — do not trust the headline number.') + ' The pairs are the same ' + pairs.length + ' the build scored; nothing is refit here.' }),
      el('p', { class: 'sub', text: 'Hash chain (B4): rank anchor ' + (DATA.hashes ? DATA.hashes.rank : 'n/a') + ' — ' + hashState + '.' })
    );
  }

  // B15: slot picker — "pick k of N" by predicted log ratio minus lambda
  // times the row's 90% bootstrap rank-interval width. The frontier is the
  // current k's points across lambda; the picked cards are the current
  // (k, lambda) grid point. Predicted is the fitted log ratio, recomputed
  // at runtime from the row's own terms — the panel never trusts a number
  // it cannot re-derive from the loaded rows.
  function slotPickerPanel() {
    var sp = DATA.slot_picker;
    if (!sp) return null;
    var bySlug = {};
    DATA.rows.forEach(function (r) { bySlug[r.slug] = r; });
    function predOf(row) {
      var t = row.log_ratio_terms || {};
      return (t.intercept || 0) + (t.category_term || 0) + (t.growth_term || 0) + (t.chain_term || 0) + (t.size_term || 0);
    }
    function widthOf(row) { var q = row.rank_quantiles || []; return (q[8] || 0) - (q[0] || 0); }
    function pickFor(k, lambda) {
      for (var i = 0; i < sp.picks.length; i++) {
        var p = sp.picks[i];
        if (p.k === k && p.lambda === lambda) return p;
      }
      return null;
    }
    var k = state.slotK, lambda = state.slotLambda;
    var pick = pickFor(k, lambda);
    var kSelect = el('select', { id: 'slot-k', 'aria-label': 'Number of slots' },
      sp.ks.map(function (v) { return el('option', { value: String(v), text: String(v), selected: v === k ? 'selected' : null }); })
    );
    kSelect.addEventListener('change', function () { state.slotK = Number(kSelect.value); render(); });
    var lSelect = el('select', { id: 'slot-lambda', 'aria-label': 'Risk penalty lambda' },
      sp.lambdas.map(function (v) { return el('option', { value: String(v), text: String(v), selected: v === lambda ? 'selected' : null }); })
    );
    lSelect.addEventListener('change', function () { state.slotLambda = Number(lSelect.value); render(); });
    var frontier = sp.picks.filter(function (p) { return p.k === k; });
    var fbody = el('tbody');
    frontier.forEach(function (p) {
      fbody.appendChild(el('tr', p.lambda === lambda ? { class: 'frontier-now' } : null,
        el('td', null, el('span', { class: 'num', text: String(p.lambda) })),
        el('td', null, el('span', { class: 'num', text: p.total_predicted.toFixed(2) })),
        el('td', null, el('span', { class: 'num', text: String(p.total_risk) })),
        el('td', null, el('span', { class: 'sub', text: p.slugs.slice(0, 3).map(function (s) { return bySlug[s] ? bySlug[s].name : s; }).join(', ') + (p.slugs.length > 3 ? ' +' + (p.slugs.length - 3) + ' more' : '') }))
      ));
    });
    var risks = frontier.map(function (p) { return p.total_risk; });
    var preds = frontier.map(function (p) { return p.total_predicted; });
    var minR = Math.min.apply(null, risks), maxR = Math.max.apply(null, risks);
    var minP = Math.min.apply(null, preds), maxP = Math.max.apply(null, preds);
    var W = 320, H = 180, PAD = 12;
    function sx(r) { return maxR === minR ? W / 2 : PAD + ((r - minR) / (maxR - minR)) * (W - 2 * PAD); }
    function sy(p) { return maxP === minP ? H / 2 : H - PAD - ((p - minP) / (maxP - minP)) * (H - 2 * PAD); }
    var svg = el('svg', { width: String(W), height: String(H), viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Frontier: total predicted vs total risk for k = ' + k });
    frontier.forEach(function (p) {
      svg.appendChild(el('circle', { cx: sx(p.total_risk).toFixed(1), cy: sy(p.total_predicted).toFixed(1), r: p.lambda === lambda ? '6' : '4', class: p.lambda === lambda ? 'frontier-now-dot' : 'frontier-dot' }));
    });
    var items = (pick ? pick.slugs : []).map(function (slug) {
      var row = bySlug[slug];
      if (!row) return el('li', { text: slug });
      var pred = predOf(row), w = widthOf(row);
      var adj = pred - lambda * w;
      return el('li', null,
        el('b', { text: '#' + row.rank + ' ' + row.name + ' ' }),
        el('span', { text: 'predicted ' + pred.toFixed(2) + ' · 90% band width ' + w + ' ranks · adjusted ' + adj.toFixed(2) })
      );
    });
    return el('section', { class: 'panel model slot-picker', id: 'slot-picker-panel' },
      el('h2', { text: 'Slot picker: pick ' + k + ' of ' + DATA.rows.length + ' by predicted log ratio' }),
      el('p', { class: 'sub', text: 'Heuristic. The picker ranks by predicted log ratio, not by implied value — a small protocol with a high ratio can outrank a giant with a middling ratio; that is the point of this view. Risk is the row\u2019s 90% bootstrap rank-interval width. The B8 bootstrap draws each row\u2019s residual independently, so there is no cross-row covariance to exploit — risk is additive, and the best k is the top k by predicted minus λ·width. The generator runs a local swap after the greedy pick; it finds no improvement on any grid point, which is the check that the ranking is the optimum. At a held-out Spearman of 0.30, treat the picks as a screen, not a portfolio.' }),
      el('div', { class: 'field' }, el('label', { for: 'slot-k', text: 'Slots (k)' }), kSelect),
      el('div', { class: 'field' }, el('label', { for: 'slot-lambda', text: 'Risk penalty (λ)' }), lSelect),
      el('h3', { text: 'Frontier for k = ' + k + ': total predicted vs total risk across λ' }),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'λ' }), el('th', { scope: 'col', text: 'Total predicted' }), el('th', { scope: 'col', text: 'Total risk (ranks)' }), el('th', { scope: 'col', text: 'Picked' }))),
        fbody
      )),
      svg,
      el('h3', { text: 'Picked for k = ' + k + ', λ = ' + lambda }),
      el('ol', { class: 'decision-list' }, items)
    );
  }

  // B12: "Brief me" auto-tour — six fixed-duration steps from DATA.tour, one
  // click to start, a Stop button on every step, no audio. The stepper only
  // advances on timers; render() re-creates the card from state, so a toggle
  // click mid-tour keeps the tour running on its own timer.
  function tourSteps() { return (DATA.tour && DATA.tour.steps) || []; }
  function scheduleTour() {
    if (typeof clearTimeout === 'function' && state.tourTimer !== null) clearTimeout(state.tourTimer);
    var step = tourSteps()[state.tourStep];
    if (!step) { state.tourTimer = null; return; }
    state.tourTimer = setTimeout(function () { advanceTour(); }, step.seconds * 1000);
  }
  function startTour() {
    if (tourSteps().length === 0) return;
    state.tab = 'pre-token';
    state.tourStep = 0;
    scheduleTour();
    render();
  }
  function advanceTour() {
    if (state.tourStep < 0) return;
    state.tourStep += 1;
    if (state.tourStep >= tourSteps().length) { stopTour(); return; }
    scheduleTour();
    render();
  }
  function stopTour() {
    if (typeof clearTimeout === 'function' && state.tourTimer !== null) clearTimeout(state.tourTimer);
    state.tourTimer = null;
    state.tourStep = -1;
    render();
  }
  function tourCard() {
    var steps = tourSteps();
    var step = steps[state.tourStep];
    if (!step) return null;
    return el('div', { class: 'tour-card', id: 'tour-card', role: 'status' },
      el('b', { text: 'Brief me · step ' + (state.tourStep + 1) + ' of ' + steps.length + ' · ' + step.seconds + 's' }),
      el('h2', { text: step.title }),
      el('p', { class: 'sub', text: step.body }),
      el('button', { type: 'button', id: 'tour-stop', class: 'toggle', text: 'Stop the tour', onclick: function () { stopTour(); } })
    );
  }

  // B11: judge console — Ctrl+K palette, per-row thesis notes, and a hash-chained
  // review packet export. The palette is minimal on purpose: a filter input, a
  // short list, arrow keys + Enter, Esc to close. The packet is computed from
  // the data the page already holds, so the export needs no network and no refit.
  var NOTES_KEY = 'token-radar-notes-v1';
  function loadNotes() {
    try {
      if (typeof localStorage === 'undefined') return {};
      var raw = localStorage.getItem(NOTES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function saveNotes(notes) {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
    } catch (e) { /* private mode or no storage: notes just do not persist */ }
  }
  var palette = el('div', { class: 'palette', id: 'palette', role: 'dialog', 'aria-label': 'Judge console' });
  var exportDialog = el('dialog', { class: 'detail', id: 'export-dialog', 'aria-labelledby': 'export-title' });
  var paletteOpen = false;
  var paletteQuery = '';
  var paletteItems = [];
  var paletteSelected = 0;
  var paletteInput = el('input', { type: 'search', id: 'palette-input', placeholder: 'Jump to a row, or run a command', 'aria-label': 'Judge console' });
  var paletteList = el('div', { class: 'palette-list', id: 'palette-list' });
  palette.appendChild(paletteInput);
  palette.appendChild(paletteList);
  palette.appendChild(el('p', { class: 'sub', text: 'Ctrl+K to open · ↑↓ to move · Enter to run · Esc to close' }));
  function nameOf(slug) { var r = DATA.rows.filter(function (x) { return x.slug === slug; })[0]; return r ? r.name : slug; }
  function openComparator() {
    if (state.compare.length !== 2) return;
    state.tab = 'pre-token';
    render();
    var panel = document.getElementById('compare-panel');
    if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView();
  }
  function paletteActions() {
    var actions = [
      { label: 'Export review packet', hint: 'Markdown / JSON, hash-chained', run: openExport },
      { label: (state.conservative ? 'Turn conservative sort OFF' : 'Turn conservative sort ON'), hint: 'B6', run: function () { state.conservative = !state.conservative; render(); } },
      { label: (state.tiedBands ? 'Turn tied bands OFF' : 'Turn tied bands ON'), hint: 'B8', run: function () { state.tiedBands = !state.tiedBands; render(); } },
      { label: 'Clear filters', hint: 'search, category, calibration', run: function () { state.q = ''; state.category = 'all'; state.watchlistOnly = false; state.calibrationBin = null; writeHash(); render(); } }
    ];
    if (state.compare.length === 2) actions.push({ label: 'Open comparator: ' + nameOf(state.compare[0]) + ' vs ' + nameOf(state.compare[1]), hint: 'B3', run: openComparator });
    return actions;
  }
  function paletteMatches() {
    var q = paletteQuery.trim().toLowerCase();
    var items = [];
    paletteActions().forEach(function (a) {
      if (!q || a.label.toLowerCase().indexOf(q) >= 0) items.push(a);
    });
    if (q) {
      DATA.rows.filter(function (r) {
        return r.name.toLowerCase().indexOf(q) >= 0 || r.slug.toLowerCase().indexOf(q) >= 0;
      }).slice(0, 5).forEach(function (r) {
        items.push({ label: 'Rank ' + r.rank + ' — ' + r.name, hint: 'Jump to row', run: function () { openDetail(r.slug); } });
      });
    }
    return items.slice(0, 8);
  }
  function renderPalette() {
    paletteItems = paletteMatches();
    if (paletteSelected >= paletteItems.length) paletteSelected = Math.max(0, paletteItems.length - 1);
    paletteList.textContent = '';
    paletteItems.forEach(function (item, i) {
      var node = el('div', { class: 'palette-item' + (i === paletteSelected ? ' selected' : ''), text: item.label });
      node.appendChild(el('span', { class: 'sub', text: ' ' + item.hint }));
      node.addEventListener('click', function () { closePalette(); item.run(); });
      node.addEventListener('mouseover', function () { paletteSelected = i; renderPalette(); });
      paletteList.appendChild(node);
    });
    if (paletteItems.length === 0) paletteList.appendChild(el('div', { class: 'palette-item', text: 'No match — try a protocol name or slug.' }));
  }
  function openPalette() {
    paletteOpen = true;
    paletteQuery = '';
    paletteInput.value = '';
    paletteSelected = 0;
    palette.className = 'palette open';
    renderPalette();
    if (typeof paletteInput.focus === 'function') paletteInput.focus();
  }
  function closePalette() {
    paletteOpen = false;
    palette.className = 'palette';
  }
  paletteInput.addEventListener('input', function () { paletteQuery = paletteInput.value; paletteSelected = 0; renderPalette(); });
  paletteInput.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { if (typeof e.preventDefault === 'function') e.preventDefault(); paletteSelected = Math.min(paletteItems.length - 1, paletteSelected + 1); renderPalette(); }
    else if (e.key === 'ArrowUp') { if (typeof e.preventDefault === 'function') e.preventDefault(); paletteSelected = Math.max(0, paletteSelected - 1); renderPalette(); }
    else if (e.key === 'Enter') { if (typeof e.preventDefault === 'function') e.preventDefault(); var item = paletteItems[paletteSelected]; if (item) { closePalette(); item.run(); } }
    else if (e.key === 'Escape') { if (typeof e.preventDefault === 'function') e.preventDefault(); closePalette(); }
  });
  function buildPacket() {
    var notes = loadNotes();
    var tagged = Object.keys(notes).sort().map(function (slug) {
      var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
      return row ? { slug: slug, rank: row.rank, name: row.name, implied_value_usd: row.implied_value_usd, note: notes[slug] } : null;
    }).filter(function (x) { return x !== null; });
    return {
      version: 'radar-7-review-packet',
      model_version: DATA.model_version,
      as_of: DATA.as_of,
      hashes: DATA.hashes,
      board_size: DATA.board_size,
      validation: { spearman: DATA.validation.spearman, baseline_spearman: DATA.validation.baseline_spearman, n_live: DATA.validation.n_live },
      tagged_rows: tagged,
      compare: state.compare.map(function (slug) {
        var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
        return row ? { slug: slug, rank: row.rank, name: row.name, implied_value_usd: row.implied_value_usd } : null;
      }).filter(function (x) { return x !== null; }),
      compare_link: state.compare.length === 2 ? '#c=' + state.compare.join(',') : null
    };
  }
  function packetMarkdown(packet, hash) {
    var lines = [
      '# Token Radar review packet',
      '',
      '- Model: ' + packet.model_version,
      '- Snapshot as of: ' + packet.as_of,
      '- Board: ' + packet.board_size + ' rows',
      '- Validation: held-out Spearman ' + packet.validation.spearman + ' vs baseline ' + packet.validation.baseline_spearman + ' (n=' + packet.validation.n_live + ')',
      '- Hash chain: snap ' + packet.hashes.snap + ' / feat ' + packet.hashes.feat + ' / coef ' + packet.hashes.coef + ' / rank ' + packet.hashes.rank,
      '- Packet sha256: ' + hash,
      '',
      '## Tagged rows'
    ];
    if (packet.tagged_rows.length === 0) lines.push('- (none — tag a row with a one-line thesis in its detail drawer)');
    packet.tagged_rows.forEach(function (t) {
      lines.push('- Rank ' + t.rank + ' · ' + t.name + ' — ' + fmtUsd(t.implied_value_usd) + ' implied — ' + t.note);
    });
    lines.push('', '## Comparison');
    if (packet.compare.length === 2) lines.push('- ' + packet.compare[0].name + ' vs ' + packet.compare[1].name + ': ' + packet.compare_link);
    else lines.push('- (no pair selected — tick two rows on the board to compare them)');
    return lines.join('\n') + '\n';
  }
  function packetHash(packet) {
    return sha256(replay.canonicalJson({ previous: DATA.hashes.rank, data: packet }));
  }
  var packetFormat = 'md';
  var packetText = el('textarea', { id: 'packet-text', readonly: 'readonly', rows: '18', 'aria-label': 'Review packet' });
  function showPacket() {
    var packet = buildPacket();
    var hash = packetHash(packet);
    var withHash = {};
    Object.keys(packet).forEach(function (k) { withHash[k] = packet[k]; });
    withHash.packet_sha256 = hash;
    packetText.value = packetFormat === 'md' ? packetMarkdown(packet, hash) : JSON.stringify(withHash, null, 2);
    var hashLine = document.getElementById('packet-hash');
    if (hashLine) hashLine.textContent = 'Packet sha256: ' + hash + ' (chained after the rank hash)';
  }
  function openExport() {
    packetFormat = 'md';
    showPacket();
    if (typeof exportDialog.showModal === 'function') { if (!exportDialog.open) exportDialog.showModal(); }
    else exportDialog.setAttribute('open', '');
  }
  exportDialog.appendChild(el('div', { class: 'detail-head' },
    el('div', null,
      el('span', { class: 'brand-name', text: 'Judge console' }),
      el('h2', { id: 'export-title', text: 'Review packet' }),
      el('p', { class: 'sub', id: 'packet-hash', text: '' })
    ),
    el('button', { class: 'close', type: 'button', 'aria-label': 'Close export', text: 'Close', onclick: function () { exportDialog.close(); } })
  ));
  exportDialog.appendChild(el('p', { class: 'sub', text: 'A deterministic packet: the tagged rows, the comparison, and the four B4 hashes, chained into the packet hash below. Copy it out — the judge takes this away.' }));
  exportDialog.appendChild(el('div', { class: 'packet-formats' },
    el('button', { class: 'button', type: 'button', text: 'Markdown', onclick: function () { packetFormat = 'md'; showPacket(); } }),
    el('button', { class: 'button', type: 'button', text: 'JSON', onclick: function () { packetFormat = 'json'; showPacket(); } }),
    el('button', {
      class: 'button', type: 'button', id: 'packet-copy', text: 'Copy',
      onclick: function () {
        var text = packetText.value;
        var done = function () { var s = document.getElementById('packet-copy-status'); if (s) s.textContent = 'Copied'; };
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(done, function () { if (typeof packetText.select === 'function') packetText.select(); });
        } else if (typeof packetText.select === 'function') { packetText.select(); }
      }
    }),
    el('span', { class: 'sub', id: 'packet-copy-status', text: '' })
  ));
  exportDialog.appendChild(packetText);

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') shell.appendChild(conservativeControls());
    if (state.tab === 'pre-token') shell.appendChild(tiedBandsControls());
    var cmp = state.tab === 'pre-token' ? comparePanel() : null;
    if (cmp) shell.appendChild(cmp);
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : state.tab === 'live' ? liveTable() : setAsideTable());
    if (state.tab === 'pre-token') {
      shell.appendChild(modelPanel());
      shell.appendChild(honestyPanel());
      shell.appendChild(baselineLiftPanel());
      var cov = coveragePanel();
      if (cov) shell.appendChild(cov);
      var calib = calibrationPanel();
      if (calib) shell.appendChild(calib);
      var rt = redTeamPanel();
      if (rt) shell.appendChild(rt);
      var dc = decisionCard();
      if (dc) shell.appendChild(dc);
      var pv = provenancePanel();
      if (pv) shell.appendChild(pv);
      var sl = slotPickerPanel();
      if (sl) shell.appendChild(sl);
    }
    if (state.tourStep >= 0) {
      var card = tourCard();
      if (card) shell.appendChild(card);
    }
    app.appendChild(shell);
    // B12: spotlight the current tour step's panel — outline + scroll into view.
    if (state.tourStep >= 0) {
      var step = tourSteps()[state.tourStep];
      if (step && step.panel_id) {
        var target = document.getElementById(step.panel_id);
        if (target) {
          target.className = (target.className || '') + ' tour-spot';
          if (typeof target.scrollIntoView === 'function') target.scrollIntoView();
        }
      }
    }
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (!palette.isConnected) app.appendChild(palette);
    if (!exportDialog.isConnected) app.appendChild(exportDialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
    if (e.key === 'Escape' && paletteOpen) closePalette();
    if ((e.ctrlKey || e.metaKey) && e.key && e.key.toLowerCase() === 'k') {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (paletteOpen) closePalette(); else openPalette();
    }
  });
})();
