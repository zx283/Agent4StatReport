/* Formulas that the agents wrote as plain text are typeset here: beta_hat, n^{-1/2}, sum_i x_i <= c_n, ||a - b|| = O_p(1).

   A symbol starts a formula when it is the name of a Greek letter, or one letter with a subscript, a superscript or an
   accent (x_i, R^2, p-hat); so does one letter beside a relation sign (p = 50, n >= 4) and a square root.
   Single letters, numbers, operators, brackets and function calls next to such a symbol join it.
   Any other word ends the formula, so prose stays prose and identifiers of code (n_reps_paper, init_est) are left alone.
   The record is not changed: each formula keeps the text as written in its title. */
const plainMath = (() => {
  const L = 'A-Za-z\\u0370-\\u03FF', BR = '(?:[^{}]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*';
  const GREEK = 'epsilon|upsilon|Upsilon|lambda|Lambda|alpha|gamma|Gamma|delta|Delta|theta|Theta|kappa|sigma|Sigma|omega|Omega|beta|zeta|iota|eps|eta|rho|tau|phi|Phi|chi|psi|Psi|mu|nu|xi|Xi|pi|Pi';
  const BIG = 'limsup|liminf|argmax|argmin|sum|prod|max|min|sup|inf|lim|int';
  const ACCENT = {hat: '\\hat', bar: '\\bar', tilde: '\\tilde', dot: '\\dot', check: '\\check'};
  const WIDE = {sqrt: '\\sqrt', hat: '\\widehat', bar: '\\overline', tilde: '\\widetilde'};
  const NATIVE = new Set('exp log ln sin cos tan max min sup inf det lim limsup liminf Pr sum prod int'.split(' '));
  const FUNC = new Set('sqrt hat bar tilde exp log ln sin cos tan max min sup inf det tr diag rank sign sgn vec supp span var cov sd se logit expit argmax argmin median mean dim'.split(' '));
  const STOP = new Set('an as at be by do go he if in is it me my no of on or so to up us we vs cf eq ie eg df sd se id ok'.split(' '));
  const CODE = new Set('reps terms noise value split boot sims jobs iter grid seed size sizes list name names path file dir data args type mode rows cols'.split(' '));
  const OPS = {'->': '\\to ', '<=': '\\le ', '>=': '\\ge ', '!=': '\\ne ', '||': '\\|', '~': '\\sim ', '‖': '\\|', '−': '-', '·': '\\cdot ', '×': '\\times ',
    '∈': '\\in ', '±': '\\pm ', '≈': '\\approx ', '∼': '\\sim ', '∝': '\\propto ', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '→': '\\to '};
  const HEAD = new RegExp(`(?:(hat|bar|tilde)_)?(?:(${BIG})(?=[_^])|(${GREEK})|([${L}]))(\\d{0,2})(hat|bar|tilde)?`, 'y');
  const SUP = `\\^(\\{${BR}\\}|\\([${L}0-9+*-]{1,3}\\)|-\\d+/\\d+|1/\\d+|-?\\d+(?:\\.\\d+)?|-?(?:${GREEK}|[${L}])(?![${L}])|\\*)`;
  const SCRIPT = new RegExp(`(?:_|(-)(?=hat|bar|tilde))(hat|bar|tilde|dot|check|star)(?![${L}0-9])|_(\\{${BR}\\}|\\([${L}0-9]\\)|[${L}0-9]+)|${SUP}|(\\*)(?![${L}0-9(*])|('+)(?!(?:s|m|d|t|ve|ll|re)(?![${L}])|[A-Z][a-z])`, 'y');
  const RE = {sup: new RegExp(`${SUP}|('+)(?=[${L}(])(?!s(?![${L}]))`, 'y'), num: /\d+(?:\.\d+)?(?:[eE]([-+]?\d+))?%?/y, id: new RegExp(`[${L}][${L}0-9_]*`, 'y'),
    op: /->|<=|>=|!=|:=|\|\||[-+*\/=<>~|·×∈±≈∼∝≤≥≠→‖−]/y, code: /==|<-|=>|--|\/\/|\*\*|\+\+|[-+*\/]=/y, label: /\((?:[a-zA-Z]|[ivxIVX]{2,4}|\d{1,3}[a-z]?)\)/y,
    tex: /\\(?:[A-Za-z]+|.)/y, word: /['’][a-z]{1,2}(?![A-Za-z])/y, arrow: /(?:->|→) ?$/,
    notGreek: /^[ -](?:method|rule|distribution|distributed|prior|density|binomial|function|regression|kernel|mixture|process|family|noise|law|shape|rate|GLM|Poisson|variates?|random)/};
  const at = (re, s, i) => { re.lastIndex = i; return re.exec(s); };
  const greek = new RegExp(`^(?:${GREEK})$`), latin = /^[A-Za-z]$/, letter1 = new RegExp(`[${L}]`), inWord = new RegExp(`[${L}0-9_]`);
  const strip = x => x[0] === '{' ? x.slice(1, -1) : x;
  const inner = s => tex(tokens(s, true));

  /* One symbol with its accents and scripts, starting at s[i]: {end, tex, strong}, or null if this is not a symbol. */
  function atom(s, i) {
    const h = at(HEAD, s, i);
    if (!h || '._\\@#$'.includes(s[i - 1] || ' ') || /['"]/.test(s[i - 1] || '') && s[HEAD.lastIndex] === s[i - 1]) return null;        // a path, or a quoted name: 'beta'
    const [, before, big, name, letter, digits, glued] = h, base = name || letter;
    let j = HEAD.lastIndex, sub = '', sup = '', prime = '', word = '', m;
    const head = j;
    const accents = [before, glued].filter(Boolean);
    if (big && (before || digits || glued)) return null;
    if (glued && letter && latin.test(letter) && !before && (/[twcTWC]/.test(letter) && glued === 'hat' || digits)) return null;       // that, what, chat
    while ((m = at(SCRIPT, s, j))) {
      const [, , accent, below, above, star, primes] = m, after = SCRIPT.lastIndex;
      if (accent === 'star' || star) sup += '*';
      else if (accent) accents.push(accent);
      else if (below !== undefined) { if (sub) return null; sub = inner(strip(below)); word = below; }
      else if (above !== undefined) { if (sup && sup !== '*') return null; sup += above === '*' ? '*' : inner(strip(above)); }
      else if (s[i - 1] === "'") break;                                              // the closing quote of 'beta'
      else prime = primes;
      j = after;
    }
    if (s[j] === '_' || j === head && inWord.test(s[j] || '') || /^\.(?:py|R|csv|json|md|txt|rds|cpp|jl|sh|log|pdf|tex|npz|npy|pkl|ya?ml)\b/.test(s.slice(j, j + 7))) return null;
    const scripted = sub || sup || accents.length || prime && /[A-Za-z(]/.test(s[j] || '');
    if (big) return word && (word[0] === '{' || word.length <= 2) ? {end: j, strong: true,
      tex: `${big.startsWith('arg') ? `\\operatorname*{${big}}` : '\\' + big}_{${sub}}${sup ? `^{${sup}}` : ''}`} : null;
    if (name && !scripted && (/^[XP]i$/.test(name) || /^(?:delta|beta|gamma)$/i.test(name) && RE.notGreek.test(s.slice(j, j + 14)))) return null;
    if (/^(?:[A-Za-z]{2,}\d+|[A-Za-z]+\d{2,})$/.test(word) || digits && /^\w/.test(word)) return null;                            // labels of settings: A1_n100, p_cn0
    if (letter && latin.test(letter) && !accents.length && (/^[A-Z]{4,}$/.test(word) || /^[a-z]{3,}$/.test(word) && (word.length > 5 || CODE.has(word) || s[j] === '('))) return null;   // n_reps, d_correct(x), C_BULK
    let tex = name ? (name === 'eps' ? '\\varepsilon' : '\\' + name) : letter;
    for (const a of accents) tex = `${ACCENT[a]}{${tex}}`;
    if (digits) /^(?:sigma|tau|chi|[Rrs])$/.test(base) && digits === '2' && !sup ? sup = '2' : sub = sub ? `${digits},${sub}` : digits;
    return {end: j, strong: !!(name || scripted), shy: /^[aAI]$/.test(base) && !scripted && !digits,
      tex: tex + (sub ? `_{${sub}}` : '') + (sup || prime ? `^{${prime.replace(/'/g, '\\prime ')}${sup}}` : '')};
  }

  /* k: S a symbol that starts a formula, W what may join one, F a function name, O an operator, ( ) brackets, ',' and ' ', X prose. */
  function tokens(s, math) {
    const out = [], add = (k, a, b, tex, more) => { out.push({k, a, b, tex, ...more}); return b; };
    const raised = j => { const m = at(RE.sup, s, j); return m ? [RE.sup.lastIndex, m[2] ? m[2] : `^{${m[1] === '*' ? '*' : inner(strip(m[1]))}}`] : [j, '']; };
    const glue = c => c !== undefined && '()[]{}/*^+=|<>'.includes(c);
    for (let i = 0, m; i < s.length;) {
      const c = s[i];
      if (c === '\u0001') i = add('X', i, s.indexOf('\u0001', i + 1) + 1 || s.length);                     // a formula or code already set
      else if (c === ' ' || c === '\t' || math && c === '\n') i = add(' ', i, i + 1, ' ');
      else if ((m = at(RE.num, s, i))) {
        const [end, up] = raised(RE.num.lastIndex), [mant, exp] = m[0].replace('%', '').split(/[eE]/);
        const tex = (exp === undefined ? mant : (mant === '1' ? '' : mant + '\\times ') + `10^{${+exp}}`) + (m[0].endsWith('%') ? '\\%' : '') + up;
        i = add(up ? 'S' : 'W', i, end, tex, {shy: true});
      } else if (c === '√') {
        const t = s[i + 1] === '(' ? null : at(RE.num, s, i + 1) ? {end: RE.num.lastIndex, tex: s.slice(i + 1, RE.num.lastIndex)} : atom(s, i + 1);
        i = t ? add('S', i, t.end, `\\sqrt{${t.tex}}`) : add(s[i + 1] === '(' ? 'F' : 'X', i, i + 1, '\\sqrt', {name: 'sqrt'});
      } else if (letter1.test(c)) {
        const id = at(RE.id, s, i)[0], end = i + id.length, t = atom(s, i);
        const abbreviation = id.length === 1 && (s[i - 1] === '.' || s[end] === '.' && /[A-Za-z0-9]/.test(s[end + 1] || '') || at(RE.word, s, end)
          || /[smhd]/.test(id) && /\d $/.test(s.slice(Math.max(0, i - 2), i)) && !/[A-Za-z0-9_^]/.test(s[end] || ''));                                   // w.p., X's, 40 s
        if (t && !(abbreviation && !t.strong && !math)) i = add(t.strong ? 'S' : 'W', i, t.end, t.tex, {shy: t.shy, letter: !t.shy});
        else if (/^(?:infinity|infty|inf)$/.test(id) && RE.arrow.test(s.slice(Math.max(0, i - 3), i))) i = add('S', i, end, '\\infty ');                 // n -> infinity
        else if (s[i - 1] !== '.' && (FUNC.has(id) || /^[A-Z][A-Za-z]{1,11}$/.test(id)) && s[end] === '(' || /^(?:log|ln|exp)$/.test(id) && /^ [A-Za-z0-9(]/.test(s.slice(end, end + 2)))
          i = add('F', i, end, NATIVE.has(id) ? `\\${id} ` : `\\operatorname{${id}}`, {name: id});
        else if (/^[A-Za-z]{2}$/.test(id) && !/^[A-Z]{2}$/.test(id) && !STOP.has(id.toLowerCase()) && (glue(s[i - 1]) || glue(s[end]))) i = add('W', i, end, id, {shy: true});   // Kn, np
        else if (math) i = add('W', i, end, greek.test(id) ? `\\${id} ` : id === 'in' ? '\\in ' : id.length > 1 && (s[i - 1] === ' ' || s[end] === ' ') ? `\\text{${s[i - 1] === ' ' ? ' ' : ''}${id.replace(/_/g, '\\_')}${s[end] === ' ' ? ' ' : ''}}`   // a phrase: {j for all k}
          : id.length < 3 || /^(?:[ijkl]{3}|[b-df-hj-np-tv-z]{3,4})$/.test(id) ? id : `\\mathrm{${id.replace(/_/g, '\\_')}}`);
        else i = add('X', i, at(RE.word, s, end) ? RE.word.lastIndex : end);
      } else if (!math && at(RE.code, s, i)) i = add('X', i, RE.code.lastIndex);
      else if ((m = at(RE.op, s, i))) {
        const [end, up] = /^(?:\|\|?|‖)$/.test(m[0]) ? raised(RE.op.lastIndex) : [RE.op.lastIndex, ''];                               // ||x||^2
        i = add('O', i, end, (OPS[m[0]] || (m[0] === '|' && s[i - 1] === ' ' && s[i + 1] === ' ' ? '\\mid ' : m[0])) + up, {op: m[0]});
      }
      else if ('∞∂∇'.includes(c)) i = add('W', i, i + 1, c);
      else if ('([{'.includes(c)) i = !math && at(RE.label, s, i) && (i === 0 || /\s/.test(s[i - 1])) ? add('X', i, RE.label.lastIndex) : add('(', i, i + 1, c === '{' ? '\\{' : c, {ch: c});
      else if (')]}'.includes(c)) { const [end, up] = raised(i + 1); i = add(')', i, end, (c === '}' ? '\\}' : c) + up, {ch: c, up}); }
      else if (c === ',') i = add(',', i, i + 1, ',');
      else if (math && (m = at(RE.tex, s, i))) i = add('W', i, RE.tex.lastIndex, m[0] + ' ');
      else i = add('X', i, i + 1, math ? ('%#&$_'.includes(c) ? '\\' + c : c === '^' || c === '\\' || c === '~' ? '' : c) : undefined);
    }
    return out;
  }

  const PAIR = {'(': ')', '[': ']', '{': '}'}, RELATION = new Set('-> → <= >= != = < > ~ ≤ ≥ ≠ ≈ ∼ ∈ ∝'.split(' '));     // 'with probability >= 1 - delta' keeps its >=
  function tex(ts) {
    let out = '';
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (t.k === 'F' && WIDE[t.name] && ts[i + 1] && ts[i + 1].k === '(') {       // sqrt(...) and hat(...) take their argument
        let depth = 0, j = i + 1;
        for (; j < ts.length; j++) if (ts[j].k === '(') depth++; else if (ts[j].k === ')' && !--depth) break;
        if (j < ts.length) { out += `${WIDE[t.name]}{${tex(ts.slice(i + 2, j))}}${ts[j].up}`; i = j; continue; }
      }
      out += t.tex;
    }
    return out;
  }

  return function (text, keep) {
    const cache = plainMath.cache, all = tokens(text, false), src = ts => text.slice(ts[0].a, ts[ts.length - 1].b);
    const set = ts => {
      const code = tex(ts), key = code;
      if (!cache.has(key)) { try { cache.set(key, katex.renderToString(code, {throwOnError: true, strict: 'ignore'})); } catch (e) { cache.set(key, null); } }
      if (cache.get(key) === null) return null;
      if (plainMath.log) plainMath.log.push([src(ts), code]);
      keep.push(`<span class="pm" title="${src(ts).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">${cache.get(key)}</span>`);
      return `\u0001${keep.length - 1}\u0001`;
    };
    const piece = ts => {                    // one candidate formula: drop what hangs at its ends, then typeset it if a symbol is left
      let a = 0, b = ts.length;
      const even = op => ts.slice(a, b).filter(t => t.op === op).length % 2 === 0, bar = t => (t.op === '|' || t.op === '||' || t.op === '‖') && even(t.op);
      const next = (i, d) => { while (ts[i] && ts[i].k === ' ') i += d; return ts[i]; };
      for (let again = true; again && a < b;) {
        const l = ts[a], r = ts[b - 1]; again = true;
        if (l.k === ' ' || l.k === ',' || l.k === 'O' && !bar(l) && !(RELATION.has(l.op) && b - a > 1) && !((l.op === '-' || l.op === '−') && b - a > 1 && ts[a + 1].k !== ' ' && !/[A-Za-z0-9]/.test(text[l.a - 1] || ''))
          || l.shy && b - a > 1 && ts[a + 1].k === ' ' && (next(a + 1, 1) || {}).k !== 'O') a++;
        else if (r.k === ' ' || r.k === ',' || r.k === 'F' || r.k === 'O' && !bar(r) || r.shy && b - a > 1 && ts[b - 2].k === ' ' && (next(b - 2, -1) || {}).k !== 'O') b--;
        else again = false;
      }
      const mid = ts.slice(a, b), side = x => x.length ? src(x) : '';
      const formula = (t, i) => t.k === 'S' || t.name === 'sqrt' && mid[i + 1] && mid[i + 1].k === '('
        || RELATION.has(t.op) && [next(a + i - 1, -1), next(a + i + 1, 1)].some(u => u && u.letter && u.a >= mid[0].a && u.b <= mid[mid.length - 1].b);   // p = 50, n >= 4
      if (!mid.some(formula)) return side(ts);
      return side(ts.slice(0, a)) + (set(mid) ?? mid.map(t => t.k === 'S' ? set([t]) ?? src([t]) : src([t])).join('')) + side(ts.slice(b));
    };
    const run = ts => {                      // split at brackets without a partner and at commas outside brackets
      const open = [], cut = new Set();
      ts.forEach((t, i) => {
        if (t.k === '(') open.push(i);
        else if (t.k === ')') { if (open.length && PAIR[ts[open[open.length - 1]].ch] === t.ch) open.pop(); else cut.add(i); }
        else if (t.k === ',' && !open.length) cut.add(i);
      });
      open.forEach(i => cut.add(i));
      let depth = 0;                         // a comma inside a bracket that turned out to have no partner
      ts.forEach((t, i) => { if (cut.has(i)) return; if (t.k === '(') depth++; else if (t.k === ')') depth--; else if (t.k === ',' && !depth) cut.add(i); });
      let out = '', part = [];
      ts.forEach((t, i) => { if (cut.has(i)) { out += (part.length ? piece(part) : '') + src([t]); part = []; } else part.push(t); });
      return out + (part.length ? piece(part) : '');
    };
    let out = '', part = [];
    for (const t of all) { if (t.k === 'X') { out += (part.length ? run(part) : '') + text.slice(t.a, t.b); part = []; } else part.push(t); }
    return out + (part.length ? run(part) : '');
  };
})();
plainMath.cache = new Map();
if (typeof module !== 'undefined') module.exports = plainMath;
