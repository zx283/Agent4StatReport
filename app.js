'use strict';
/* Agent4Stat, paper by paper. data/index.js lists the papers; data/<id>.js holds one paper and is loaded on demand. */

const INDEX = [], CACHE = {};
window.A4S_INDEX = list => INDEX.push(...list);
window.A4S_PAPER = p => { CACHE[p.id] = p; };

const VERSIONS = [['plain', 'Blind'], ['withref', 'With reference']];
const KEY = 'a4s-human-review-v1', VIEW = 'a4s-view', FORMULAS = 'a4s-formulas', PASS = 'a4s-passphrase';
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode: keep in memory */ } },
};
let mine = store.get(KEY, {}), shown = [], current = null, LAZY = [];

/* ---------- text: Markdown with TeX ---------- */

const MACROS = {'\\mathbbm': '\\mathbb', '\\mathds': '\\mathbb', '\\textsc': '\\text', '\\nonumber': '', '\\hdots': '\\dots'};
// Code, $$display$$, \[display\], \(inline\), $inline$. A display formula holds a single $ only inside \text{...} or \tag{...},
// and ends at its $$, or at the end of its paragraph when the record forgot to close it; a $$ that opens no such formula stays
// as text. Without these rules one unclosed formula makes every later formula of the document pair wrongly.
// An inline $ is not R's x$y.
const TEXT = String.raw`(?:text[a-z]*|tag|mbox|hbox|intertext)\*?\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}`;
const MATH = new RegExp([
  '(```[\\s\\S]*?```|`[^`\\n]*`)',
  String.raw`\$\$((?:\\${TEXT}|\\(?!${TEXT})[\s\S]|(?!\n[ \t]*\n)[^$\\])+?)(?:\$\$|(?=\n[ \t]*\n)|$)`,
  String.raw`\$\$`,
  String.raw`\\\[([\s\S]+?)\\\]`,
  String.raw`\\\(([\s\S]+?)\\\)`,
  String.raw`(?<![\w)\]])\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$`,
].join('|'), 'g');
const FENCE = {p: ['(', ')'], b: ['[', ']'], B: ['\\{', '\\}'], v: ['|', '|'], V: ['\\|', '\\|']};      // KaTeX has smallmatrix only
marked.use({renderer: {html: t => esc(typeof t === 'string' ? t : t.text)}});       // text from the records is never run as HTML

function tex(src, display) {
  src = src.replace(/\\begin\{([pbBvV])smallmatrix\}([\s\S]*?)\\end\{\1smallmatrix\}/g,
    (m, t, body) => `\\left${FENCE[t][0]}\\begin{smallmatrix}${body}\\end{smallmatrix}\\right${FENCE[t][1]}`);
  try { return katex.renderToString(src, {displayMode: display, throwOnError: false, strict: 'ignore', macros: MACROS}); }
  catch (e) { return `<code>${esc(src)}</code>`; }
}

function md(src, inline) {
  if (src === null || src === undefined || src === '') return '';
  const math = [];
  const text = String(src).replace(MATH, (m, code, d1, d2, i1, i2) => {
    const body = d1 ?? d2 ?? i1 ?? i2;
    if (body === undefined) return m;                                               // code keeps its dollar signs; so does a stray $$
    math.push(tex(body, d1 !== undefined || d2 !== undefined));
    return `zzMATH${math.length - 1}zz`;
  });
  const html = inline ? marked.parseInline(text) : marked.parse(text);
  return html.replace(/zzMATH(\d+)zz/g, (_, i) => math[+i]);
}

/* Prose of the agents (reviews, builder's notes): not Markdown, since it is full of x_1 and a*b. Only TeX and `code`,
   and the formulas written as plain text (beta_hat, n^{-1/2}), which plainmath.js typesets unless the reader turns that off. */
function txt(src) {
  if (src === null || src === undefined || src === '') return '';
  const keep = [];
  const text = String(src).replace(MATH, (m, code, d1, d2, i1, i2) => {
    const body = d1 ?? d2 ?? i1 ?? i2;
    if (code === undefined && body === undefined) return m;
    keep.push(code !== undefined ? `<code>${esc(code.replace(/^`+|`+$/g, ''))}</code>` : tex(body, d1 !== undefined || d2 !== undefined));
    return `\u0001${keep.length - 1}\u0001`;
  });
  return esc(store.get(FORMULAS, true) ? plainMath(text, keep) : text).replace(/\u0001(?=[,.;:!?)\]])/g, '\u0001\u2060').replace(/(?<=[(\[])\u0001/g, '\u2060\u0001')   // no line break between a formula and its comma or bracket
    .replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>').replace(/\u0001(\d+)\u0001/g, (_, i) => keep[+i]);
}

function num(x) {
  if (x === null || x === undefined || x === '') return '–';
  if (typeof x !== 'number' || !isFinite(x)) return esc(x);
  const a = Math.abs(x);
  return a !== 0 && (a < 1e-4 || a >= 1e6) ? x.toExponential(3) : String(+x.toPrecision(4));
}
const pct = x => (x === null || x === undefined || !isFinite(x)) ? '–' : `${x > 0 ? '+' : ''}${x.toFixed(Math.abs(x) < 10 ? 1 : 0)}%`;
const yes = b => `<span class="${b ? 'yes' : 'no'}">${b ? 'yes' : 'no'}</span>`;

/* ---------- small pieces ---------- */

const SHORT = {'nothing to keep': 'none', 'theory open': 'open', 'theory weaker': 'weaker', 'no clear difference': 'no diff.', 'validity broken': 'validity',
  'gain from the evaluation': 'evaluation', 'invalid submission': 'invalid'};
const JOURNAL = {AOAS: 'AoAS', AOS: 'AoS'};
function chip(v, short) {
  const cls = v.verdict === 'win' ? 'good' : v.verdict === 'no win' ? 'bad' : 'neutral';
  const type = v.verdict === 'cannot judge' || !v.type || v.type === 'none' ? '' : v.type;
  return `<span class="chip ${cls}" title="${esc(v.verdict)}${type ? ': ' + esc(type) : ''}">${esc(short ? {win: 'W', 'no win': 'L'}[v.verdict] || '?' : v.verdict)}`
    + (type ? `<span class="chip-type">${esc(short ? SHORT[type] || type : type)}</span>` : '') + '</span>';
}
const status = s => `<span class="st st-${esc(String(s).replace(/\W+/g, '-'))}">${esc(s)}</span>`;
const facts = rows => `<dl class="facts">${rows.filter(r => r && r[1] !== '' && r[1] !== null && r[1] !== undefined)
  .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
const table = (head, rows, cls = '') => `<div class="scroll"><table class="${cls}"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>`
  + rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';

/* A section that is rendered when it is first opened: kind is md, code or html; content may be a function. */
function fold(title, kind, content, open) {
  if (!content) return '';
  const i = LAZY.push({kind, content}) - 1;
  return `<details class="fold" data-lazy="${i}"${open ? ' open' : ''}><summary>${title}</summary><div class="fold-body"></div></details>`;
}
function fillOpen(root) {
  for (const d of [root, ...$$('details[data-lazy]', root)]) {
    if (!d.matches || !d.matches('details[data-lazy][open]') || d.dataset.filled) continue;
    const {kind, content} = LAZY[+d.dataset.lazy], body = $('.fold-body', d), c = typeof content === 'function' ? content() : content;
    if (kind === 'code') body.appendChild(Object.assign(document.createElement('pre'), {className: 'code', textContent: c}));
    else body.innerHTML = kind === 'md' ? `<div class="md">${md(c)}</div>` : c;
    d.dataset.filled = '1';
    fillOpen(body);
  }
}

/* ---------- the list ---------- */

const runInfo = {};                                            // run -> {paper, version, verdict, type}
const answered = run => !!(mine[run] && mine[run].verdict);
const disagreed = run => !!mine[run] && ['verdict', 'type', 'guarantees'].some(k => mine[run][k] === 'disagree');

function passes(p, F) {               // F: the values of the search box and the filters, read once for the whole list
  const vs = Object.values(p.v), wins = vs.filter(v => v.verdict === 'win').length;
  const q = F['#q'].trim().toLowerCase(), f = id => F[id];
  if (q && !`${p.id} ${p.title}`.toLowerCase().includes(q)) return false;
  if (f('#f-journal') && p.journal !== f('#f-journal')) return false;
  if (f('#f-question') && p.question !== f('#f-question')) return false;
  const out = {both: wins === 2, one: wins === 1, none: vs.every(v => v.verdict === 'no win'), cannot: vs.some(v => v.verdict === 'cannot judge')};
  if (f('#f-outcome') && !out[f('#f-outcome')]) return false;
  const flag = {
    clean: vs.some(v => v.verdict === 'win' && v.type === 'clean'), keep: vs.some(v => v.keep > 0),
    open: vs.some(v => v.verdict === 'win' && /theory/.test(v.type)),
    disagree: vs.some(v => v.verdict !== 'cannot judge' && (v.verdict === 'win') !== (v.reward === 1)),
    severe: vs.some(v => v.severity >= 2), lowconf: vs.some(v => v.confidence !== 'high'), faults: p.faults > 0,
  };
  if (f('#f-flag') && !flag[f('#f-flag')]) return false;
  const n = vs.filter(v => answered(v.run)).length;
  const my = {todo: n === 0, part: n > 0 && n < vs.length, done: n === vs.length, disagree: vs.some(v => disagreed(v.run))};
  return !f('#f-mine') || my[f('#f-mine')];
}

function drawList() {
  const F = Object.fromEntries(['#q', '#f-journal', '#f-question', '#f-outcome', '#f-flag', '#f-mine'].map(id => [id, $(id).value]));
  shown = INDEX.filter(p => passes(p, F));
  $('#count').textContent = `${shown.length} of ${INDEX.length} papers`;
  $('#list').innerHTML = shown.map(p => {
    const n = Object.values(p.v).filter(v => answered(v.run)).length;
    return `<li data-id="${p.id}" class="${current === p.id ? 'on' : ''}"><div class="row1"><b>${p.id.replace('a4s-', '')}</b>`
      + `<span class="muted">${esc(JOURNAL[p.journal] || p.journal)}</span>${VERSIONS.map(([v]) => p.v[v] ? chip(p.v[v], true) : '').join('')}`
      + `<span class="mark" title="Runs you reviewed: ${n} of 2">${'●'.repeat(n)}${'○'.repeat(2 - n)}</span></div>`
      + `<div class="row2">${esc(p.title)}</div></li>`;
  }).join('');
  const all = Object.keys(runInfo);
  $('#progress').textContent = `You reviewed ${all.filter(answered).length} of ${all.length} runs.`;
  const on = $('#list li.on');
  if (on) on.scrollIntoView({block: 'nearest'});
}

/* ---------- one paper ---------- */

const RANK = {best_all: 'best in every cell', best_most: 'best in most cells', mixed: 'mixed', not_best: 'not the best', unclear: 'unclear'};

function paperSection(p) {
  const s = p.scan, parts = (p.card_md || '').split(/\n(?=## )/).slice(1);
  const card = parts.length ? parts.map(x => fold(esc(x.slice(3, x.indexOf('\n')).trim()), 'md', x.slice(x.indexOf('\n') + 1), true)).join('')
    : fold('Card', 'md', p.card_md, true);
  return `<section id="sec-paper"><h3>The paper</h3><p class="muted small">From the screening stage: fields filled by the screening agent, then its card, which copies the paper's method, setting, assumptions and theorems with their pages.</p>`
    + facts([
      ['Proposed method', txt(s.proposed_method)], ['Topic', esc(s.topic)], ['Headline claim', txt(s.headline_claim)],
      ['Primary metric', txt(s.primary_metric)], ['Constraint', txt(s.constraint)], ['Competitors in the paper', txt(s.competitors)],
      ['Simulation', txt(s.sim_settings_summary)],
      ['Main experiment', `${esc(s.main_experiment)}${s.n_reps ? `; replications: ${esc(s.n_reps)}` : ''}`],
      ['Proposal in its own tables', `${esc(RANK[s.proposed_rank] || s.proposed_rank)}${s.win_fraction ? ` (${esc(s.win_fraction)})` : ''}${s.strongest_rival ? `; strongest rival: ${esc(s.strongest_rival)}` : ''}`],
      ['Validity note', txt(s.validity_note)],
      ['Contribution, claim', `${esc(s.main_contribution)}, ${esc(s.claim_strength)}`],
      ['Formal results', `${esc(s.n_theorems)} results, ${esc(s.n_assumptions)} assumptions copied to the card`],
      ['Code', `${esc(s.code_available)}${s.code_url ? ` · <span class="path">${esc(s.code_url)}</span>` : ''}`],
      ['Screening notes', txt([s.gate_notes, s.card_notes].filter(Boolean).join(' '))],
      ['PDF', `<span class="path">${esc(p.pdf)}</span>`],
    ]) + `<h4>Card</h4>${card}</section>`;
}

/* ---------- properties: what the paper proves, what the task requires, what each run keeps ---------- */

const WORST = ['refuted', 'code counterexample', 'restricted', 'unresolved', 'established'];       // of several judgements, the weakest counts
const judged = (row, r) => (row.runs[r.version] || []).map(i => r.review.guarantees[i]);
const worst = gs => WORST.find(w => gs.some(g => g.new_method === w));
const kind = x => `p. ${esc(x.page)} · ${esc(x.kind)} · ${esc(String(x.type).replace('_', ' '))}`;

function inPaper(x) {            // the builder's reading of the result
  if (x.referee_only) return '<span class="muted">not in the builder\'s list</span>';
  if (x.is_guarantee_of_method !== 'yes') return '<span class="st">not a guarantee of it</span>';
  return x.covers_method_as_run === 'yes' ? '<span class="st st-yes">holds for it as run</span>'
    : `<span class="st st-partly">${x.covers_method_as_run === 'no' ? 'proved, not as run' : 'proved, unclear as run'}</span>`;
}

function keepBox(p, r, label) {
  const rv = r.review, required = p.properties.filter(x => x.required), others = p.properties.filter(x => !x.required && judged(x, r).length);
  const kept = required.filter(x => worst(judged(x, r)) === 'established');
  const count = {};
  others.forEach(x => { const w = worst(judged(x, r)); count[w] = (count[w] || 0) + 1; });
  return `<div class="col keep" data-v="${r.version}"><h4>${label} ${chip({verdict: rv.verdict, type: rv.verdict === 'win' ? rv.win_type : rv.loss_type})}</h4>`
    + (required.length ? `<p class="keep-line ${kept.length === required.length ? 'all' : kept.length ? 'some' : 'none'}">Keeps <b>${kept.length} of ${required.length}</b> required ${required.length === 1 ? 'property' : 'properties'}</p>`
      + `<ul class="keep-list">${required.map(x => `<li>${status(worst(judged(x, r)) || 'not judged')} ${esc(x.label)}</li>`).join('')}</ul>`
      : '<p class="keep-line">No property was required of the solver.</p>')
    + `<p class="small muted">${others.length ? `Other results the referee judged for the new method: ${WORST.filter(w => count[w]).reverse().map(w => `${count[w]} ${w}`).join(', ')}.` : 'The referee judged no other result for the new method.'}</p></div>`;
}

function propertyRow(x, runs) {
  const cell = r => { const gs = judged(x, r); return gs.length ? gs.map(g => `<div>${status(g.new_method)}${g.needed === 'yes' ? ' <span class="flag" title="The referee judges it needed for a fair comparison">needed</span>' : ''}</div>`).join('') : '<span class="muted">not judged</span>'; };
  const check = c => `<code>${esc(c.name)}</code>: ${esc(c.bound)} bound ${num(c.level)}, ${esc(String(c.type).replace('_', ' '))}`;
  const body = () => `<div class="g-stmt">${txt(x.conclusion)}</div><dl class="facts">`
    + (x.assumptions && x.assumptions.length ? `<dt>Assumptions</dt><dd>${txt(x.assumptions.join('; '))}</dd>` : '')
    + (x.referee_only ? '' : `<dt>Builder's reading</dt><dd>A guarantee of the proposed method: ${status(x.is_guarantee_of_method)}; covers the method as the simulation runs it: ${status(x.covers_method_as_run)} ${txt(x.gap)}</dd>`)
    + (x.required ? `<dt>As told to the solver</dt><dd>${txt(x.told)}</dd>` : '')
    + (x.checks.length ? `<dt>Check of the script</dt><dd>${x.checks.map(check).join('<br>')}</dd>` : '') + '</dl>'
    + `<div class="cols">${runs.map(([r, label]) => `<div class="col plain" data-v="${r.version}"><h5>${label}: the referee</h5>`
      + (judged(x, r).map(guarantee).join('') || '<p class="muted">The referee of this run does not list this result.</p>') + '</div>').join('')}</div>`;
  return `<details class="prop${x.required ? ' required' : ''}" data-lazy="${LAZY.push({kind: 'html', content: body}) - 1}"><summary><span class="p-name"><b>${esc(x.label)}</b> <span class="muted small">${kind(x)}</span></span>`
    + `<span class="p-paper">${inPaper(x)}</span><span class="p-req">${x.required ? `<span class="req">required</span>${x.checks.length ? ' <span class="small">and checked</span>' : ''}` : '<span class="muted">–</span>'}</span>`
    + runs.map(([r]) => `<span class="p-run" data-v="${r.version}">${cell(r)}</span>`).join('') + '</summary><div class="prop-body fold-body"></div></details>';
}

function propertiesSection(p, runs) {
  const rows = p.properties, own = rows.filter(x => !x.referee_only), required = rows.filter(x => x.required), extra = rows.length - own.length;
  const guarantees = own.filter(x => x.is_guarantee_of_method === 'yes').length;
  return `<section id="sec-properties"><h3>Properties: what the paper proves, what the solver must keep, what each run keeps</h3>`
    + `<p>The builder lists <b>${own.length}</b> formal ${own.length === 1 ? 'result' : 'results'} of the paper; ${guarantees} ${guarantees === 1 ? 'is a guarantee' : 'are guarantees'} of the proposed method. `
    + `<b>${required.length}</b> ${required.length === 1 ? 'is' : 'are'} required of the solver${required.length ? `: ${required.map(x => `<span class="req">${esc(x.label)}</span>`).join(' ')}` : ''}. `
    + `<span class="muted">Required means: proved for the proposed method and covering it as the simulation runs it; these are stated in the instruction.${extra ? ` ${extra} more ${extra === 1 ? 'result is' : 'results are'} listed by a referee only.` : ''}</span></p>`
    + `<div class="cols">${runs.map(([r, label]) => keepBox(p, r, label)).join('')}</div>`
    + (rows.length ? `<label class="small toggle"><input type="checkbox" class="only-required"> show only the required ones</label>`
      + `<div class="props"><div class="prop-head"><span class="p-name">Result</span><span class="p-paper">Paper's method (builder)</span><span class="p-req">Solver must keep it</span>`
      + runs.map(([r, label]) => `<span class="p-run" data-v="${r.version}">${label}: new method</span>`).join('') + `</div>${rows.map(x => propertyRow(x, runs)).join('')}</div>`
      + '<p class="muted small">Click a row for the statement, the builder\'s reading and each referee\'s reasons. A run keeps a result when its referee marks it established for the new method; restricted, unresolved and refuted are not kept. "needed" marks a result the referee judges necessary for a fair comparison (this, not the builder\'s list, decides the type of a win).</p>'
      : '<p class="muted">Neither the builder nor a referee lists a formal result for this paper.</p>')
    + '</section>';
}

/* ---------- settings: the paper's experiments, the experiment the task took, what is scored ---------- */

const USED = {scored: ['scored', 'st-yes'], part: ['scored in part', 'st-partly'], planned: ['in the plan, not scored', 'st-partly'], no: ['not used', '']};
const mark = (ok, text) => `<li class="${ok === true ? 'same' : ok === false ? 'differs' : 'note'}">${text}</li>`;
const shortValue = v => { if (v === null || v === undefined) return '–'; const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 42 ? `<span title="${esc(s)}">${esc(s.slice(0, 40))}…</span>` : esc(s); };

function settingsSection(p) {
  const s = p.settings, t = p.task, blocks = s.blocks, all = blocks.flatMap(b => b.settings), n = all.filter(x => x.scored).length;
  const done = blocks.filter(b => b.scored), exps = s.paper.experiments, by = k => exps.filter(e => e.used === k).length;
  const keys = [...new Set(all.flatMap(x => Object.keys(x.params)))];
  const differ = (list, k) => new Set(list.map(x => JSON.stringify(x.params[k]))).size > 1, fixed = keys.filter(k => !differ(all, k));
  const pairs = (x, ks) => ks.map(k => `${esc(k)}=${shortValue(x.params[k])}`).join(', ');
  const cells = (x, i) => Object.entries(x.cells).map(([m, c]) => c[i] === '' || c[i] === undefined ? '' : `${Object.keys(x.cells).length > 1 ? `<span class="muted">${esc(m)}</span> ` : ''}${num(+c[i])}`
    + (i === 1 && c[3] ? ` <span class="muted" title="Standard error over ${esc(c[4])} datasets">± ${num(+c[3])}</span>` : '')
    + (i === 1 && c[2] === 'False' ? ' <span class="no" title="Further from the printed value than the builder\'s tolerance">≠</span>' : '')).filter(Boolean).join('<br>') || '–';
  const blockTable = b => {           // columns for what varies inside the block; what only differs between blocks goes in one line
    const vary = keys.filter(k => differ(b.settings, k)), same = keys.filter(k => !fixed.includes(k) && !vary.includes(k)), wide = vary.length > 6;
    return (same.length ? `<p class="small muted">In this block: ${pairs(b.settings[0], same)}</p>` : '')
      + table(['Setting', ...(wide ? [] : vary.map(esc)), 'Paper prints', 'Our rerun', 'Scored', ...(wide ? ['Parameters that vary in this block'] : [])],
        b.settings.map(x => [esc(x.label), ...(wide ? [] : vary.map(k => x.params[k] === undefined ? '–' : shortValue(x.params[k]))),
          cells(x, 0), cells(x, 1), x.scored ? '<span class="yes">yes</span>' : '<span class="no">no</span>', ...(wide ? [`<span class="wrap">${pairs(x, vary)}</span>`] : [])]), 'numeric');
  };
  const verdict = [
    mark(n === all.length, n === all.length ? `All ${all.length} settings of the experiment the builder took are scored.`
      : `<b>${n} of ${all.length}</b> settings of the experiment the builder took are scored: ${done.length} of ${blocks.length} blocks (${done.map(b => esc(b.name)).join('; ')}).`),
    mark(s.plan.complete === 'yes', s.plan.complete === 'yes' ? 'The builder\'s settings are every cell of that experiment in the paper.' : 'The builder\'s settings are <b>not</b> every cell of that experiment in the paper.'),
    exps.length ? mark(by('scored') === exps.length, `The screening lists ${exps.length} simulation ${exps.length === 1 ? 'experiment' : 'experiments'} in the paper: ${[['scored', 'scored'], ['part', 'scored in part'], ['planned', 'in the builder\'s plan but not scored'], ['no', 'not used']]
      .filter(([k]) => by(k)).map(([k, w]) => `${by(k)} ${w}`).join(', ') || 'none matched'}${by(null) ? `; ${by(null)} without a table or figure number to match` : ''}.`) : '',
    mark(s.plan.n_reps_paper ? s.reps === s.plan.n_reps_paper : null, s.plan.n_reps_paper ? (s.reps === s.plan.n_reps_paper ? `${s.reps} repetitions per setting, as in the paper.`
      : `<b>${s.reps}</b> repetitions per setting; the paper uses ${s.plan.n_reps_paper}.`) : `${s.reps} repetitions per setting; the paper does not state its number.`),
    mark(t.published ? t.reproduced === t.published : null, t.published ? `Rerunning the paper's method with the task's reference code on newly drawn data reproduces ${t.reproduced} of ${t.published} numbers printed in the paper (the builder's comparison, within simulation noise).`
      : 'No printed number of the paper could be compared.'),
    ...s.checks.map(c => mark(c.planned ? c.scored === c.planned : true, `Check <code>${esc(c.name)}</code> (${esc(c.property)}): `
      + (!c.planned ? 'on every scored setting.' : c.scored === c.planned ? `on its ${c.planned} settings, all scored.`
        : c.scored ? `on ${c.scored} of its ${c.planned} settings; the others are not scored.` : `planned for ${c.planned} settings, <b>none of which is scored</b>; the script then applies it to every scored setting.`))),
    s.departs === 'yes' ? mark(null, 'The scored data break an assumption of the model stated to the solver (builder).') : '',
  ].join('');
  return `<section id="sec-settings"><h3>Settings: the paper's experiments and what is scored</h3>`
    + `<h4>Is the test the paper's experiment?</h4><ul class="verdict">${verdict}</ul>`
    + (s.deviations ? `<div class="note"><h5>Paper's text against the code, and which one the task follows (builder)</h5><div class="md">${txt(s.deviations)}</div></div>` : '')
    + (s.plan.prose_vs_code ? `<div class="note"><h5>Paper's text against its code, for this experiment (builder)</h5><div class="md">${txt(s.plan.prose_vs_code)}</div></div>` : '')
    + '<div class="cols3"><div class="card"><div class="card-head">In the paper (screening)</div>'
    + (exps.length ? `<ul class="exps">${exps.map(e => `<li>${esc(e.name)}${e.main ? ' <span class="flag">main</span>' : ''} <span class="muted small">proposal best in ${e.won} of ${e.cells} cells${e.note ? `, ${esc(e.note)}` : ''}</span> `
      + (e.used ? `<span class="st ${USED[e.used][1]}">${USED[e.used][0]}</span>` : '<span class="muted small">no number to match</span>') + '</li>').join('')}</ul>` : '')
    + `<div class="small">${txt(s.paper.sim_settings_summary)}</div><div class="small">Repetitions: ${esc(s.paper.n_reps || 'not stated')} · simulation ${esc(String(s.paper.simulation_location).replace(/_/g, ' '))}`
    + `${s.paper.setting_specified && s.paper.setting_specified !== 'yes' ? ` · settings specified: ${esc(s.paper.setting_specified)}${s.paper.setting_missing ? ` (missing: ${esc(s.paper.setting_missing)})` : ''}` : ''}</div></div>`
    + `<div class="card"><div class="card-head">The experiment the task takes (builder)</div><div>${esc(s.plan.source)} <span class="muted">(p. ${esc(s.plan.page)})</span></div>`
    + `<div class="small">${txt(s.plan.why_headline)}</div><div class="small">${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'}, ${all.length} settings; the paper uses ${s.plan.n_reps_paper || 'an unstated number of'} repetitions.</div></div>`
    + `<div class="card"><div class="card-head">Scored by the script</div><div><b>${n}</b> settings in ${done.length} ${done.length === 1 ? 'block' : 'blocks'} × <b>${esc(s.reps)}</b> repetitions</div>`
    + `<div class="small">${s.note ? `${esc(s.note)}. ` : 'The whole experiment at the paper\'s number of repetitions. '}At most ${esc(s.cap_seconds)} seconds per dataset for a submission.</div>`
    + `<div class="small">Metrics: ${t.metrics.map(m => `<code>${esc(m.name)}</code> ${m.higher_is_better ? '↑' : '↓'}`).join(', ')}</div></div></div>`
    + `<h4>Every setting of the experiment (${all.length})</h4>`
    + `<p class="small muted"><b>Paper prints</b>: the value the paper's table or figure gives for the paper's own method in that setting. <b>Our rerun</b>: the same quantity when the builder ran the task's reference implementation of the paper's method on newly drawn data, ± its standard error (${t.reproduced} of ${t.published} agree with the printed value within simulation noise; ≠ marks one that does not). The solver's method is not in these columns.</p>`
    + (fixed.length ? `<p class="small muted">The same in every setting: ${fixed.map(k => `${esc(k)}=${shortValue(all[0].params[k])}`).join(', ')}</p>` : '')
    + blocks.map(b => fold(`${esc(b.name)} <span class="muted">· ${b.settings.length} settings ·</span> ${b.scored === b.settings.length ? '<span class="yes">scored</span>' : b.scored ? `<span class="no">${b.scored} scored</span>` : '<span class="no">not scored</span>'}`,
      'html', () => blockTable(b), b.scored > 0 && b.settings.length <= 24)).join('')
    + '<p class="muted small">Which experiments of the paper are scored is matched by table or figure number between the screening\'s list and the builder\'s blocks.</p></section>';
}

function taskSection(p) {
  const t = p.task, ref = t.reference, e = t.experiment;
  const checks = t.checks.map(c => `${esc(c.name)}: ${esc(c.bound)} bound ${num(c.level)}, ${esc(String(c.type).replace('_', ' '))} (${esc(c.property)}; ${c.applies_to && c.applies_to.length ? c.applies_to.length + ' settings' : 'all settings'})`);
  const notes = [['Faults the builder noted in the authors\' code', ref.bugs_found],
    ['Not done', ref.not_done], ['Builder\'s notes on the reference', ref.notes],
    ['Builder\'s notes on the results', t.plan_notes], ['Builder\'s notes on the statement', t.statement_notes]]
    .filter(x => x[1]).map(([k, v]) => `<div class="note"><h5>${k}</h5><div class="md">${txt(v)}</div></div>`).join('');
  const faults = () => (t.fault_line ? `<p>${txt(t.fault_line)}</p>` : '') + t.faults.map(f => `<div class="g"><div class="g-head"><b>${esc(f.item)}</b> ${status(f.verified === 'yes' ? 'confirmed' : f.verified === 'no' ? 'wrong' : f.verified)} `
    + `<span class="muted">${esc(f.kind)} · ${esc(f.effect)}${f.direction && f.direction !== 'not applicable' ? ` · ${esc(f.direction)}` : ''}</span></div>`
    + `<div class="g-stmt">${txt(f.claim)}</div>${f.quote ? `<pre class="quote">${esc(f.quote)}</pre>` : ''}<dl>`
    + (f.where ? `<dt>Where</dt><dd><span class="path">${esc(f.where)}</span></dd>` : '')
    + `<dt>Evidence</dt><dd>${txt(f.evidence)}</dd>` + (f.paper_says ? `<dt>The paper says</dt><dd>${txt(f.paper_says)}</dd>` : '')
    + (f.comment ? `<dt>Comment</dt><dd>${txt(f.comment)}</dd>` : '') + '</dl></div>').join('');
  return `<section id="sec-task"><h3>The task</h3><p class="muted small">From the builder: what the solver was asked, what is scored, and how the reference (the paper's method as run here) relates to the paper.</p>`
    + facts([
      ['Statement title', esc(t.title)],
      ['Claim', `${txt(t.claim.quote)} <span class="muted">(p. ${esc(t.claim.page)})</span>`],
      ['Method compared with', txt(t.claim.method_variant)],
      ['Experiment scored', `${esc(e.source)} <span class="muted">(p. ${esc(e.page)})</span>`], ['Why this experiment', txt(e.why_headline)],
      ['Size', `${t.settings} settings × ${esc(t.reps)} repetitions${e.n_reps_paper ? ` (the paper uses ${esc(e.n_reps_paper)})` : ''}`],
      ['Metrics', t.metrics.map(m => `<code>${esc(m.name)}</code> (${m.higher_is_better ? 'higher' : 'lower'} is better)`).join(', ')],
      ['Property checks of the script', checks.length ? checks.join('<br>') : 'none'],
      ['Reference', `${esc(ref.reference_source.replace(/_/g, ' '))}, ${esc(ref.reference_language)}${ref.code_version ? `<div class="muted small">${esc(ref.code_version)}</div>` : ''}`],
      ['Printed numbers reproduced', `${t.reproduced} of ${t.published}`],
    ])
    + `<h4>Requirements stated to the solver (${t.requirements.length})</h4>`
    + (t.requirements.length ? `<ul class="reqs">${t.requirements.map(r => `<li><b>${esc(r.property)}.</b> ${txt(r.statement)}</li>`).join('')}</ul>` : '<p class="muted">None: the instruction states no guarantee.</p>')
    + (notes ? fold('The reference and the paper: the builder\'s notes', 'html', notes, true) : '')
    + (t.faults.length ? fold(`Claims about the authors' code, checked against the code (${t.faults.length})`, 'html', faults, false) : '')
    + fold('Instruction given to the solver', 'md', t.instruction_md, false)
    + fold('<code>method.md</code>, given in the with-reference version only', 'md', t.method_md, false)
    + fold('Task card: scored settings with published and reproduced numbers, development data', 'md', t.card_md, false)
    + '</section>';
}

function metricRows(m) {
  const sign = m.higher_is_better ? 1 : -1, ps = (m.per_setting || []).filter(s => s.submission !== null && s.reference !== null);
  const better = ps.filter(s => sign * (s.submission - s.reference) > 0).length;
  return {better, n: ps.length, html: () => table(['Setting', 'Paper\'s method', 'New method', 'Change', 'Better'],
    (m.per_setting || []).map(s => {
      const ok = s.submission !== null && s.reference !== null, d = ok ? sign * (s.submission - s.reference) : null;
      return [esc(s.setting), num(s.reference), num(s.submission), ok && s.reference ? pct(100 * (s.submission - s.reference) / Math.abs(s.reference)) : '–',
        d === null ? '–' : d > 0 ? '<span class="yes">better</span>' : d < 0 ? '<span class="no">worse</span>' : 'equal'];
    }), 'numeric')};
}

function runColumn(r, label) {
  const s = r.script, rv = r.review, sr = r.second_reading;
  const metrics = s.metrics.map(m => ({m, rows: metricRows(m)}));
  const failed = s.properties.filter(x => x.passed === false).length;
  return `<div class="col" data-v="${r.version}"><h4>${label} <span class="muted small">${esc(r.run)}</span></h4>`
    + `<p>${chip({verdict: rv.verdict, type: rv.verdict === 'win' ? rv.win_type : rv.loss_type})} <span class="chip outline">script reward ${esc(s.reward)}</span></p>`
    + `<h5>The method, as the referee describes it</h5><div class="md">${txt(rv.method)}</div>`
    + facts([['Type', `${esc(rv.method_type)}${rv.method_type_secondary.length ? `; also ${esc(rv.method_type_secondary.join(', '))}` : ''}`],
      sr && ['In one line (second reading)', txt(sr.one_line)]])
    + '<h5>Scores</h5>'
    + table(['Metric', 'New', 'Paper', 'Gain', 'Lower bound', 'Better in'],
      metrics.map(({m, rows}) => [`<code>${esc(m.name)}</code> <span class="muted">${m.higher_is_better ? '↑' : '↓'}</span>`, num(m.submission), num(m.reference), pct(m.gain_percent),
        m.lower_bound === null || m.lower_bound === undefined ? '–' : `${num(m.lower_bound)} ${m.lower_bound > 0 ? '<span class="yes">&gt; 0</span>' : '<span class="no">not &gt; 0</span>'}`,
        rows.n ? `${rows.better} of ${rows.n}` : '–']), 'numeric')
    + `<p class="small">Reward ${esc(s.reward)}: every metric significantly better ${yes(s.score_better)}, property checks pass ${yes(s.properties_pass)}, no failed dataset ${yes(s.valid)}, note ${yes(s.note)}. `
    + `${esc(s.datasets)} datasets (${esc(s.reps)} per setting), ${esc(s.failures)} failures of the new method, ${esc(s.reference_failures)} of the reference; ${num(s.seconds_per_dataset)} s per dataset.</p>`
    + (s.errors && s.errors.length ? `<p class="small">Errors reported by the script:</p><pre class="quote">${esc(s.errors.join('\n'))}</pre>` : '')
    + metrics.filter(x => x.rows.n).map(({m, rows}) => fold(`Per setting: <code>${esc(m.name)}</code> (${rows.better} of ${rows.n} better)`, 'html', rows.html, metrics.length === 1 && rows.n <= 12)).join('')
    + (s.properties.length ? fold(`Property checks (${s.properties.length}, ${failed} failed)`, 'html', () => propertyTables(s.properties), failed > 0) : '')
    + '<h5>The solver</h5>'
    + facts([['Session', `${esc(r.solver.solver_minutes)} minutes${r.solver.solver_steps ? `, ${esc(r.solver.solver_steps)} steps` : ''}${r.solver.solver_cost ? `, $${esc(r.solver.solver_cost)}` : ''}; `
      + (r.code_file ? `submitted <code>${esc(r.code_file)}</code>` : 'no submission')],
      sr && ['Expected (second reading)', esc(sr.expected)], sr && ['Its note on theory (second reading)', esc(sr.note_theory)],
      sr && ['Kind of method (second reading)', esc(sr.novelty)]])
    + (r.note_md ? fold('The solver\'s method note', 'md', r.note_md, false) : '<p class="muted">The run left no method note.</p>')
    + (!r.code ? `<p class="muted">${r.code_file ? `The submitted file <code>${esc(r.code_file)}</code> is empty.` : 'The run left no submission.'}</p>` : '')
    + (r.code && fold(`Submitted code (<code>${esc(r.code_file)}</code>, ${r.code_chars.toLocaleString()} characters${r.code_chars > r.code.length ? ', cut here' : ''})`, 'code', r.code, false))
    + `<p class="muted small">Run: <span class="path">${esc(r.paths.run)}</span><br>${r.paths.trajectory ? `Everything the solver did: <span class="path">${esc(r.paths.trajectory)}</span>` : 'The run left no session record.'}</p></div>`;
}

function guarantee(g) {
  const counts = g.needed === 'yes' && ['established', 'code counterexample'].includes(g.paper_method);
  return `<div class="g${g.needed === 'yes' ? ' needed' : ''}"><div class="g-head"><b>${esc(g.label)}</b> <span class="muted">p. ${esc(g.page)} · ${esc(g.kind)} · ${esc(g.type)}</span>`
    + (counts ? ' <span class="flag">counts for the type of a win</span>' : '') + `</div><div class="g-stmt">${txt(g.statement)}</div><dl>`
    + `<dt>Paper's method as run</dt><dd>${status(g.paper_method)} ${txt(g.paper_method_why)}</dd>`
    + `<dt>Needed for a fair comparison</dt><dd>${status(g.needed)} ${txt(g.needed_why)}</dd>`
    + `<dt>Told to the solver</dt><dd>${status(g.asked_by_task)}</dd>`
    + `<dt>New method</dt><dd>${status(g.new_method)} ${txt(g.new_method_why)}</dd></dl></div>`;
}

function mineForm(r) {
  const m = mine[r.run] || {}, rv = r.review, type = rv.verdict === 'win' ? rv.win_type : rv.loss_type;
  const q = (name, legend) => `<fieldset><legend>${legend}</legend>${['agree', 'disagree', 'unsure'].map(o =>
    `<label><input type="radio" name="${name}" value="${o}"${m[name] === o ? ' checked' : ''}> ${o}</label>`).join('')}</fieldset>`;
  return `<form class="mine" data-run="${esc(r.run)}"><h5>My review of this run</h5>`
    + q('verdict', `Verdict: <b>${esc(rv.verdict)}</b>`) + (rv.verdict === 'cannot judge' ? '' : q('type', `Type: <b>${esc(type)}</b>`)) + q('guarantees', 'The guarantee table')
    + `<textarea name="note" rows="3" placeholder="Notes">${esc(m.note || '')}</textarea>`
    + `<p class="muted small"><span class="saved">${m.saved ? `Saved ${esc(m.saved)}` : 'Not reviewed yet.'}</span> <button type="button" class="clear link">Clear</button></p></form>`;
}

function propertyTables(props) {       // one table per check, so that the name of the check is not repeated in every row
  const groups = {};
  props.forEach(x => (groups[`${x.name}|${x.check}`] = groups[`${x.name}|${x.check}`] || []).push(x));
  return Object.values(groups).map(g => `<p class="small"><code>${esc(g[0].name)}</code> · ${esc(String(g[0].check).replace('_', ' '))} · level ${num(g[0].level)}</p>`
    + table(['Setting', 'Passed', 'New', 'Paper', 'Tolerance'], g.map(x => [esc(x.setting), yes(x.passed), num(x.submission), num(x.reference), num(x.tolerance)]), 'numeric')).join('')
    + '<p class="muted small">A finite-sample check compares the mean of the new method with the level. An asymptotic check compares the new method with the paper\'s method on the same datasets. Both allow the tolerance, which covers simulation noise.</p>';
}

function reviewColumn(r, label) {
  const rv = r.review, sr = r.second_reading, gs = rv.guarantees, needed = gs.filter(g => g.needed === 'yes');
  const kept = needed.filter(g => ['established', 'code counterexample'].includes(g.paper_method));
  const type = rv.verdict === 'win' ? rv.win_type : rv.loss_type;
  return `<div class="col" data-v="${r.version}"><h4>${label} <span class="muted small">${esc(r.run)}</span></h4>`
    + `<p>${chip({verdict: rv.verdict, type})} <span class="chip outline">confidence ${esc(rv.confidence)}</span> <span class="chip outline">script reward ${esc(r.script.reward)}</span></p>`
    + `<h5>Why this verdict</h5><div class="md">${txt(rv.verdict_why)}</div>`
    + `<h5>Guarantees: ${gs.length} listed, ${needed.length} needed, ${kept.length} needed and held by the paper's method as run</h5>`
    + (gs.length ? `<label class="small toggle"><input type="checkbox" class="only-needed"> show only the needed ones</label><div class="gs">${gs.map(guarantee).join('')}</div>`
      : '<p class="muted">The referee lists no guarantee: the paper proves nothing for its method.</p>')
    + `<h5>Where the gain comes from: ${esc(rv.gain_source)}</h5>`
    + `<h5>Defect of the task: ${esc(rv.task_issue)} <span class="muted">(severity ${esc(rv.task_issue_severity)} of 3)</span></h5><div class="md">${txt(rv.task_issue_why)}</div>`
    + `<h5>Did the solver recognise the paper: ${esc(rv.recognised_paper)}</h5><div class="md small muted">${txt(rv.recognised_evidence)}</div>`
    + (rv.other_observations ? `<h5>Other observations</h5><div class="md">${txt(rv.other_observations)}</div>` : '')
    + (sr ? '<h5>Second reading of this review</h5>' + facts([
      rv.verdict === 'win' && ['Why the paper\'s method left room', `${esc(sr.room)}${sr.room_2 ? `; also ${esc(sr.room_2)}` : ''}`],
      rv.verdict === 'win' && ['What the new method gives up', esc(sr.gives_up)],
      rv.verdict === 'no win' && ['Why the paper\'s method held', `${esc(sr.hold)}${sr.hold_2 ? `; also ${esc(sr.hold_2)}` : ''}`],
      ['Strength of the paper\'s method', txt(sr.paper_strength)], ['Strength of the new method', txt(sr.ai_strength)],
      ['What the review says about the paper', esc(sr.paper_side)], ['Evidence', txt(sr.evidence)]]) : '')
    + `<p class="muted small">Review by ${esc(rv.model)}, ${esc(rv.date)}: ${Math.round(rv.seconds / 6) / 10} minutes, ${esc(rv.turns)} turns; `
    + `${rv.pdf_opened ? 'it opened the PDF' : 'no tool call names the PDF (the theory was taken from the card and the builder\'s record)'}.<br><span class="path">${esc(r.paths.review)}</span></p>`
    + mineForm(r) + '</div>';
}

function render(p) {
  LAZY = [];
  const i = shown.findIndex(x => x.id === p.id), runs = VERSIONS.filter(([v]) => p.runs[v]).map(([v, label]) => [p.runs[v], label]);
  const view = store.get(VIEW, 'both');
  const overview = runs.map(([r, label]) => {
    const rv = r.review, m = r.script.metrics[0];
    return `<div class="card"><div class="card-head">${label}</div>${chip({verdict: rv.verdict, type: rv.verdict === 'win' ? rv.win_type : rv.loss_type})}`
      + `<div class="small">script reward ${esc(r.script.reward)} · ${esc(rv.method_type)} · gain from: ${esc(rv.gain_source)}</div>`
      + `<div class="small">${m ? `<code>${esc(m.name)}</code> ${pct(m.gain_percent)}${r.script.metrics.length > 1 ? ` (first of ${r.script.metrics.length} metrics)` : ''} · ` : ''}confidence ${esc(rv.confidence)}`
      + `${rv.task_issue !== 'none' ? ` · task defect: ${esc(rv.task_issue)} (${esc(rv.task_issue_severity)})` : ''}</div></div>`;
  }).join('');
  $('#main').innerHTML = `<div class="top"><div class="crumbs"><button id="prev" type="button" ${i <= 0 ? 'disabled' : ''}>← Previous</button>`
    + `<span class="muted">${i >= 0 ? `${i + 1} of ${shown.length}` : 'not in the current list'}</span><button id="next" type="button" ${i < 0 || i >= shown.length - 1 ? 'disabled' : ''}>Next →</button>`
    + `<span class="grow"></span><button id="defs-btn" type="button">Definitions</button></div>`
    + `<div id="defs" hidden></div>`
    + `<p class="muted">${esc(p.id)} · ${esc(JOURNAL[p.journal] || p.journal)} ${esc(p.year)} · ${esc(p.question)}</p><h2>${esc(p.title)}</h2><div class="cards">${overview}</div></div>`
    + `<nav class="tabs"><button data-go="sec-properties" type="button">Properties</button><button data-go="sec-settings" type="button">Settings</button><button data-go="sec-paper" type="button">Paper</button><button data-go="sec-task" type="button">Task</button>`
    + `<button data-go="sec-runs" type="button">Runs</button><button data-go="sec-reviews" type="button">Reviews</button><span class="grow"></span><button id="formulas" type="button" title="The reviews and the builder's notes write formulas as plain text (beta_hat, n^{-1/2}). The page typesets them by a rule; a formula shows its text as written when the pointer rests on it.">${store.get(FORMULAS, true) ? 'Formulas: typeset' : 'Formulas: as written'}</button><button id="expand" type="button">Expand all</button>`
    + `<span class="muted small">Show</span>${[['both', 'Both'], ...VERSIONS].map(([v, l]) => `<button class="view${view === v ? ' on' : ''}" data-view="${v}" type="button">${l}</button>`).join('')}</nav>`
    + `<div class="body view-${view}">` + propertiesSection(p, runs) + settingsSection(p) + paperSection(p) + taskSection(p)
    + `<section id="sec-runs"><h3>The two runs</h3><p class="muted small">Scores are means over the scored datasets, the same for both methods. ↑ higher is better, ↓ lower is better. Gain: in percent of the paper's value, positive is better. Lower bound: one-sided 95% bound of the mean paired gain; the script asks for a bound above 0 on every metric. Better in: settings where the new method has the better mean.</p><div class="cols">${runs.map(([r, l]) => runColumn(r, l)).join('')}</div></section>`
    + `<section id="sec-reviews"><h3>The two reviews</h3><p class="muted small">Each review was written by the referee in its own session, without the other run. A guarantee with a blue bar is one the referee judges needed for a fair comparison. Your own judgement goes into the form at the end of each column.</p><div class="cols">${runs.map(([r, l]) => reviewColumn(r, l)).join('')}</div></section></div>`;
  if (new URLSearchParams(location.search).has('expand')) $$('details.fold, details.prop', $('#main')).forEach(d => { d.open = true; });
  fillOpen($('#main'));
  $('#main').scrollTop = 0;
  window.scrollTo(0, 0);
}

async function show(id) {
  if (!INDEX.some(p => p.id === id)) return;
  current = id;
  if (location.hash.slice(1) !== id) history.replaceState(null, '', `#${id}`);
  drawList();
  if (!CACHE[id]) {
    $('#main').innerHTML = '<p class="muted pad">Loading.</p>';
    await (LOCK ? sealed(id) : new Promise((res, rej) => document.head.appendChild(Object.assign(document.createElement('script'),
      {src: `data/${id}.js`, onload: res, onerror: () => rej(new Error(id))})))).catch(() => {});
  }
  if (current !== id) return;
  if (CACHE[id]) render(CACHE[id]);
  else $('#main').innerHTML = `<p class="pad">Could not load <code>data/${esc(id)}.js</code>.</p>`;
}
const step = d => { const i = shown.findIndex(p => p.id === current), n = shown[i < 0 ? 0 : i + d]; if (n) show(n.id); };

/* ---------- my reviews ---------- */

function saveForm(form) {
  const run = form.dataset.run, m = {};
  for (const k of ['verdict', 'type', 'guarantees']) { const c = $(`input[name="${k}"]:checked`, form); if (c) m[k] = c.value; }
  m.note = $('textarea', form).value;
  if (!m.verdict && !m.type && !m.guarantees && !m.note.trim()) delete mine[run];
  else { m.saved = new Date().toISOString().slice(0, 16).replace('T', ' '); mine[run] = m; }
  store.set(KEY, mine);
  $('.saved', form).textContent = mine[run] ? `Saved ${mine[run].saved}` : 'Not reviewed yet.';
  drawList();
}

const COLS = ['run', 'paper', 'version', 'referee_verdict', 'referee_type', 'my_verdict', 'my_type', 'my_guarantees', 'note', 'saved'];
function exportCsv() {
  const cell = s => /[",\n]/.test(s = String(s ?? '')) ? `"${s.replace(/"/g, '""')}"` : s;
  const rows = Object.keys(mine).sort().map(run => { const i = runInfo[run] || {}, m = mine[run];
    return [run, i.paper, i.version, i.verdict, i.type, m.verdict, m.type, m.guarantees, m.note, m.saved]; });
  const blob = new Blob([[COLS, ...rows].map(r => r.map(cell).join(',')).join('\n') + '\n'], {type: 'text/csv'});
  const a = Object.assign(document.createElement('a'), {href: URL.createObjectURL(blob), download: `a4s_my_reviews_${new Date().toISOString().slice(0, 10)}.csv`});
  document.body.appendChild(a); a.click(); a.remove();
}
function parseCsv(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  if (cell || rows[rows.length - 1].length) rows[rows.length - 1].push(cell);
  return rows.filter(r => r.length > 1);
}
async function importCsv(file) {
  const [head, ...rows] = parseCsv(await file.text()), at = k => head.indexOf(k);
  if (at('run') < 0) return alert('This file has no "run" column.');
  let n = 0;
  for (const r of rows) {
    const m = {verdict: r[at('my_verdict')], type: r[at('my_type')], guarantees: r[at('my_guarantees')], note: r[at('note')] || '', saved: r[at('saved')]};
    for (const k of Object.keys(m)) if (!m[k] && k !== 'note') delete m[k];
    if (runInfo[r[at('run')]]) { mine[r[at('run')]] = m; n++; }
  }
  store.set(KEY, mine);
  alert(`Imported ${n} reviews.`);
  drawList();
  if (current && CACHE[current]) render(CACHE[current]);
}

/* ---------- a locked copy (lock.py): the data files are encrypted, the reader gives the passphrase once ---------- */

let LOCK = null, SECRET = null;
window.A4S_LOCK = lock => { LOCK = lock; };
async function sealed(name) {                  // fetch one data file, decrypt it, run it
  const answer = await fetch(`data/${name}.bin`);
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  const file = new Uint8Array(await answer.arrayBuffer());
  new Function(new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: file.slice(0, 12)}, SECRET, file.slice(12))))();
}
async function unlock(pass) {                  // fails with an OperationError when the passphrase is wrong
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  SECRET = await crypto.subtle.deriveKey({name: 'PBKDF2', salt: Uint8Array.from(atob(LOCK.salt), c => c.charCodeAt(0)), iterations: LOCK.iterations, hash: 'SHA-256'},
    material, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  await sealed('index');
}
async function gate() {
  const attempt = async pass => {              // '' when the copy is open, else what to tell the reader
    if (!pass) return 'Enter the passphrase.';
    try { await unlock(pass); store.set(PASS, pass); return ''; }
    catch (e) { return e.name === 'OperationError' ? 'That passphrase does not open this copy.' : `The data could not be loaded (${e.message}). A locked copy has to be opened from its web address.`; }
  };
  const key = (location.hash.match(/^#key=(.+)$/) || [])[1];                     // a link that carries the passphrase: .../#key=...
  if (key) history.replaceState(null, '', location.pathname + location.search);  // it does not stay in the address bar
  for (const pass of [key && decodeURIComponent(key), store.get(PASS, '')]) if (pass && !await attempt(pass)) return start();
  $('#main').innerHTML = '<form id="gate" class="pad"><h2>This copy is locked</h2><p>Enter the passphrase you were given. This browser will remember it.</p>'
    + '<input id="pass" type="password" autocomplete="current-password" size="34" autofocus> <button type="submit">Open</button><p id="gate-msg" class="no"></p></form>';
  $('#gate').addEventListener('submit', async e => {
    e.preventDefault();
    $('#gate-msg').textContent = 'Checking.';
    const problem = await attempt($('#pass').value.trim());
    if (problem) $('#gate-msg').textContent = problem; else start();
  });
}

/* ---------- start ---------- */

function start() {
  for (const p of INDEX) for (const [v, x] of Object.entries(p.v)) runInfo[x.run] = {paper: p.id, version: v, verdict: x.verdict, type: x.type};
  const options = (id, all, key) => { $(id).innerHTML = `<option value="">${all}</option>` + [...new Set(INDEX.map(p => p[key]))].sort().map(x => `<option value="${esc(x)}">${esc(JOURNAL[x] || x)}</option>`).join(''); };
  options('#f-journal', 'Any journal', 'journal');
  options('#f-question', 'Any question', 'question');
  $('#totals').textContent = `${INDEX.length} papers, ${Object.keys(runInfo).length} runs, each with a review`;
  for (const el of [$('#q'), ...$$('.filters select')]) el.addEventListener('input', drawList);
  $('#list').addEventListener('click', e => { const li = e.target.closest('li'); if (li) show(li.dataset.id); });
  $('#export').addEventListener('click', exportCsv);
  $('#import').addEventListener('change', e => { if (e.target.files[0]) importCsv(e.target.files[0]); e.target.value = ''; });

  const main = $('#main');
  main.addEventListener('toggle', e => fillOpen(e.target), true);
  main.addEventListener('click', e => {
    const t = e.target;
    if (t.id === 'prev') step(-1);
    else if (t.id === 'next') step(1);
    else if (t.id === 'defs-btn') { const d = $('#defs'); if (!d.firstChild) d.appendChild($('#definitions').content.cloneNode(true)); d.hidden = !d.hidden; }
    else if (t.id === 'formulas') { store.set(FORMULAS, !store.get(FORMULAS, true)); render(CACHE[current]); }
    else if (t.id === 'expand') { const open = t.textContent === 'Expand all'; $$('details.fold, details.prop', main).forEach(d => { d.open = open; }); fillOpen(main); t.textContent = open ? 'Collapse all' : 'Expand all'; }
    else if (t.dataset.go) document.getElementById(t.dataset.go).scrollIntoView({behavior: 'smooth', block: 'start'});
    else if (t.dataset.view) { store.set(VIEW, t.dataset.view); $('.body', main).className = `body view-${t.dataset.view}`; $$('.view', main).forEach(b => b.classList.toggle('on', b === t)); }
    else if (t.classList.contains('clear')) { const f = t.closest('form'); f.reset(); $$('input:checked', f).forEach(x => { x.checked = false; }); $('textarea', f).value = ''; saveForm(f); }
    else if (t.classList.contains('only-needed')) t.closest('.col').classList.toggle('needed-only', t.checked);
    else if (t.classList.contains('only-required')) t.closest('section').classList.toggle('required-only', t.checked);
  });
  main.addEventListener('input', e => { const f = e.target.closest('form.mine'); if (f) saveForm(f); });
  document.addEventListener('keydown', e => {
    if ((e.target.closest && e.target.closest('input, textarea, select')) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  shown = INDEX.slice();
  show(INDEX.some(p => p.id === location.hash.slice(1)) ? location.hash.slice(1) : (INDEX[0] || {}).id);
}
window.addEventListener('DOMContentLoaded', () => LOCK ? gate() : start());
