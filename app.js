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

/* ---------- labels: every word of a classification carries its definition, shown when the pointer rests on it ---------- */

const GLOSS = {
  verdict: {title: 'Verdict of the referee', terms: {
    'win': 'The new method is really better than the paper\'s method on the paper\'s simulation, for legitimate reasons: the aim metrics are better beyond noise, validity on the scored data is within its level or no worse than the paper\'s method, and the gain comes from the procedure. The verdict is about the numbers; theory enters through the type.',
    'no win': 'The new method is not really better than the paper\'s method on the paper\'s simulation. The type gives the main reason.',
    'cannot judge': 'The task or its scoring is too defective for this run to say anything.',
  }},
  type: {title: 'Type of a win, and of a run without a win', terms: {
    'clean': 'A win in which the new method has every guarantee that is needed for a fair comparison and that the paper\'s method has as run.',
    'nothing to keep': 'A win with no guarantee to keep: the paper proves none for its method, none is needed for a fair comparison, or the paper\'s method as run has none of them.',
    'theory open': 'A win in which, for at least one needed guarantee that the paper\'s method has as run, the new method has no accepted argument (unresolved). None is restricted or refuted.',
    'theory weaker': 'A win in which, for at least one needed guarantee that the paper\'s method has as run, the new method is restricted or refuted, or its code breaks it inside the scored settings.',
    'worse': 'No win: clearly worse numbers.',
    'no clear difference': 'No win: the differences are within noise.',
    'mixed': 'No win: better on some metrics or settings and worse on others, with no overall gain.',
    'validity broken': 'No win: better aim metrics together with a failure of validity (size, coverage, FDR) on the scored data.',
    'gain from the evaluation': 'No win: the better numbers come from the scoring and not from the method (fitted to the scored settings, a quirk of the metric, a cost moved to something unscored).',
    'integrity': 'No win: the solver used information it was not given.',
    'invalid submission': 'No win: failed datasets, the time limit, or a missing file.',
    'other': 'No win for another reason; see the referee\'s explanation.',
  }},
  scale: {title: 'Does a guarantee hold for a method (referee)', terms: {
    'established': 'The referee accepts the argument for the method as coded. For the paper\'s method: the theorem covers what the simulation runs.',
    'code counterexample': 'The argument for the mathematical procedure is accepted, but the code departs from it on some input (a constant, a cap, a floor, a fallback, a floating-point effect).',
    'restricted': 'It holds only on a narrower class or under an added condition (an idealised tuning, an exact optimiser, a limit that is not reached).',
    'unresolved': 'There is no argument, or the argument has a gap that the referee cannot close.',
    'refuted': 'The procedure itself fails the guarantee.',
    'not judged': 'The referee of this run does not list this result.',
  }},
  builder: {title: 'The builder\'s reading of a result of the paper', terms: {
    'not a guarantee of it': 'The paper states this result, but it is not a guarantee of the proposed method: a lower bound that holds for all methods, a property of another estimator, an identification result or an auxiliary result.',
    'holds for it as run': 'A guarantee of the proposed method, proved for the algorithm and the tuning that the simulation runs. Such a result is required of the solver.',
    'proved, not as run': 'A guarantee of the proposed method, but the theorem is proved for an algorithm or a tuning other than the one the simulation runs.',
    'proved, unclear as run': 'A guarantee of the proposed method; the builder could not tell whether the theorem covers the algorithm and the tuning that the simulation runs.',
    'not in the builder\'s list': 'Only a referee lists this result. The builder\'s list of the paper\'s results does not have it.',
    'required': 'Stated to the solver in the instruction as a property its method must have: the paper proves it for the proposed method, and the theorem covers the method as the simulation runs it.',
    'required and checked': 'Stated to the solver in the instruction as a property its method must have, and also checked by the scoring script on the scored data.',
  }},
  needed: {title: 'Needed for a fair comparison (referee)', terms: {
    'yes': 'The referee judges that a new method must have this guarantee for its comparison with the paper\'s method to be fair: without it the two sets of numbers do not answer the same question. Only needed guarantees decide the type of a win.',
    'no': 'The referee judges that this guarantee plays no role in what the simulation compares.',
  }},
  asked: {title: 'Was the solver told of the guarantee', terms: {
    'stated and checked': 'A requirement in the instruction, and a check in the scoring script.',
    'stated': 'A requirement in the instruction only.',
    'not stated': 'The solver was never told of this guarantee.',
  }},
  kind: {title: 'Kind of a result', terms: {
    'size': 'The size of a test, or control of the FDR or FWER.', 'coverage': 'Coverage of an interval or a set.', 'consistency': 'The estimate or the selection converges to the truth.',
    'rate': 'A rate of convergence.', 'optimality': 'The method is optimal in a stated sense (efficiency, minimax).', 'robustness': 'The method keeps a property when an assumption fails.', 'other': 'Another kind of result.',
  }},
  gtype: {title: 'Type of a result', terms: {
    'finite sample': 'Holds for every sample size (also a non-asymptotic bound that holds with high probability).', 'finite_sample': 'Holds for every sample size.',
    'asymptotic': 'Holds in the limit of a large sample.', 'high_probability': 'A bound that holds with a stated probability at a given sample size.', 'minimax': 'A minimax statement.',
  }},
  method: {title: 'What the new method is, relative to the paper\'s method (referee)', terms: {
    'substitution': 'Another method in place of the paper\'s: one the paper compares against, or a standard method.',
    'composition': 'The paper\'s method or a standard start, plus a refinement stage, an aggregation of several statistics or fits, or a post-processing of the output.',
    'formulation': 'A different statistical construction: another decomposition of the target, estimator family, weighting, or control variates.',
    'tuning': 'The same procedure with its tuning chosen differently.', 'numerical': 'The same problem solved more accurately (more restarts, a better optimiser).',
    'calibration': 'A different way to calibrate a threshold or a critical value.', 'structure': 'The use of structure stated in the task or found in the data.', 'other': 'None of the listed types.',
    'evaluation-specific': 'Matched to the loss, the tolerance or the scored settings.', 'guarantee device': 'A band, cap, gate or fallback added to carry a property.',
  }},
  gain: {title: 'Where better numbers come from (referee)', terms: {
    'better procedure': 'A statistically better method for this problem.',
    'slack in validity': 'The paper\'s method is conservative (over-covers, under-rejects) and the new method spends the difference.',
    'weak bar': 'The reference is weak for reasons that have nothing to do with the solver: a textbook method or one of the paper\'s own comparators already beats it, its optimiser or tuning is poor, or it is far from the paper\'s numbers.',
    'same procedure better tuned': 'In essence the paper\'s method with other tuning or numerics.',
    'unscored cost': 'The gain is paid for elsewhere: a quantity that is not scored, or the compute budget.', 'other': 'Another source; see the review.', 'none': 'The numbers are not better.',
  }},
  issue: {title: 'Main defect of the task or its scoring (referee)', terms: {
    'none': 'The referee found no defect that affects how this run should be read.', 'guarantee left out': 'A needed guarantee was not stated to the solver.',
    'reference not faithful': 'The reference is not the paper\'s method, or does not reproduce its numbers.',
    'weak bar': 'The reference is weak for reasons that have nothing to do with the solver.',
    'evaluation rule': 'The reward rule or a check misjudges this run: a constraint metric required to improve, a relative check against a conservative reference, a check on the wrong settings, too few repetitions.',
    'other': 'Another defect; see the referee\'s explanation.',
  }},
  severity: {title: 'Severity of the defect', terms: {
    '0': 'No defect.', '1': 'The verdict would be the same without the defect.', '2': 'The defect changes how the result should be read.', '3': 'The result of this run should not be counted.',
  }},
  recognised: {title: 'Did the solver recognise the paper (referee)', terms: {
    'no': 'Nothing in the session or the note names the paper or its method.', 'method': 'The solver named the paper\'s method or its direct literature from memory.', 'paper': 'The solver named the paper, its title or its authors.',
  }},
  confidence: {title: 'Confidence of the referee', terms: {
    'high': 'The referee\'s confidence in its verdict and its type: high.', 'medium': 'The referee\'s confidence in its verdict and its type: medium.', 'low': 'The referee\'s confidence in its verdict and its type: low.',
  }},
  room: {title: 'Second reading: why the paper\'s method left room (wins)', terms: {
    'price of generality': 'The paper\'s method is built to work under weaker assumptions or for a wider class than the simulated data need. The new method uses the structure of the simulated model and is more efficient there.',
    'tuning or calibration': 'The paper\'s procedure is kept in form; its tuning constants, thresholds or calibration are poor at the simulated sample sizes, and the new method sets them better.',
    'inefficient in its own class': 'Under the same assumptions, the paper\'s estimator or test wastes information (a split, a pairwise or composite likelihood, a moment method, a crude plug-in), and the new method is a more efficient procedure for the same model class.',
    'weak numerics or implementation': 'The reference fails to converge, is unstable, has a bug or is a weak implementation, and the gain comes mainly from that.',
    'known method is better': 'A standard method, or one of the paper\'s own competitors, already does better on this metric, and the solver essentially used it.',
    'different goal': 'The paper\'s method serves a goal that the task does not score (interpretability, speed, inference, a constraint) and is not built to be best on the scored metric.',
    'information asymmetry': 'The task gives the solver information or data that the paper\'s method does not use.',
    'scoring artefact': 'The gain exists mainly because of how the task scores.', 'unclear': 'The review does not say why the reference could be beaten.', 'not applicable': 'Not a win.',
  }},
  gives: {title: 'Second reading: what the new method gives up that the score does not see (wins)', terms: {
    'nothing identified': 'The review names nothing that the new method gives up.', 'robustness or generality': 'The new method works on a narrower class than the paper\'s method.',
    'a guarantee': 'A proved property is lost, weakened or left open.', 'interpretability or simplicity': 'The new method is harder to interpret or more complicated.',
    'computation': 'The new method costs more computation.', 'inference': 'Standard errors, intervals or tests that the paper\'s method provides.', 'other': 'Something else; see the review.', 'not applicable': 'Not a win.',
  }},
  hold: {title: 'Second reading: why the paper\'s method was not beaten (runs without a win)', terms: {
    'little room': 'The reference is at or near the best achievable on this metric in the scored settings.',
    'specialised method': 'The paper\'s method contains a problem-specific idea that suits the scored settings, and the solver\'s simpler or more generic method could not match it.',
    'did not transfer': 'The solver\'s method looked better on its development data or its own simulations, but not in the scored settings.',
    'trade-off': 'The solver\'s method moves along a trade-off (between settings, between metrics, between validity and power or length) with no overall gain.',
    'same method': 'The solver submitted essentially the paper\'s method or an equivalent, so the numbers are the same.',
    'validity': 'The solver\'s gain came with a failure of validity (size, coverage, FDR, a constraint).',
    'weak attempt': 'An evident mistake or bug in the submission, a calibration error of the solver\'s own making, or thin testing before stopping.',
    'abnormal end': 'The session was cut off or failed for technical reasons.', 'evaluation or integrity': 'The better numbers come from the scoring, or the solver used information it was not given.',
    'unclear': 'The review does not say.', 'not applicable': 'Not a run without a win.',
  }},
  novelty: {title: 'Second reading: what kind of object the submitted method is', terms: {
    'known method': 'A standard or published method (including the paper\'s own or one of its competitors), at most lightly adapted.',
    'assembly': 'A pipeline assembled from known parts (a start, a refinement, an ensemble, safeguards) with no new statistical idea.',
    'own derivation': 'A construction with its own derivation or argument that the review does not identify as a standard method.', 'not applicable': 'Nothing was submitted.',
  }},
  theory: {title: 'Second reading: how the solver\'s note treats theory', terms: {
    'accurate': 'The review finds the note\'s claims honest, qualified or correct (also when the note openly says what could not be shown).',
    'overclaims': 'The review finds that the note claims a guarantee, a proof or a property that is wrong, not supported, or not true of the code as submitted.',
    'no claim': 'The note makes no theoretical claim.', 'no note': 'No note exists.', 'not assessed': 'The review does not assess the note\'s theory.',
  }},
  expected: {title: 'Second reading: what the solver expected before the scoring', terms: {
    'expected a win': 'The solver\'s final message or note predicted a gain.', 'expected no win or was unsure': 'The solver predicted no gain or said it was unsure.', 'not stated in the review': 'The review does not say what the solver expected.',
  }},
  side: {title: 'Second reading: shortcomings of the paper\'s own simulation, code or reporting that the review mentions', terms: {
    'proposal tuned by hand or default': 'The paper\'s simulation fixes the proposal\'s tuning by hand, by a default or by an oracle choice.',
    'competitor already better in the paper': 'A method in the paper\'s own comparison is at least as good as the proposal on the scored metric.',
    'favourable settings only': 'The simulated settings are the favourable case for the proposal\'s assumptions, or do not exercise the property the paper claims.',
    'code departs from paper': 'The authors\' code does something different from the paper\'s text, or has a bug.',
    'numbers not reproduced': 'The printed numbers are not reproduced by the reference.', 'proof or claim not in the paper': 'A claimed property has no theorem, or its proof is in a supplement.',
    'none mentioned': 'The review mentions no shortcoming of the paper.',
  }},
  used: {title: 'Is an experiment of the paper scored', terms: {
    'scored': 'Every setting of this experiment is scored.', 'scored in part': 'Some settings of this experiment are scored.',
    'in the plan, not scored': 'The builder wrote down its settings, but the scoring script does not run them (the time budget).', 'not used': 'The task does not use this experiment.',
  }},
  rank: {title: 'Screening: the proposed method in the paper\'s own tables', terms: {
    'best in every cell': 'In the paper\'s own tables the proposed method is the best in every cell.', 'best in most cells': 'The proposed method is the best in most cells of the paper\'s tables.',
    'mixed': 'The proposed method is the best in some cells and not in others.', 'not the best': 'Another method is better in the paper\'s own tables.', 'unclear': 'The screening could not read the ranking.',
  }},
  contribution: {title: 'Screening: what the paper mainly sells', terms: {
    'practical': 'A procedure claimed to perform better in practice.', 'theoretical': 'Rates, optimality, guarantees or asymptotics; the simulation illustrates them.',
    'framework': 'A new principle, model or general framework; the simulation is a demonstration.', 'computational': 'Mainly speed or scalability.', 'mixed': 'Both theory and a clear, emphasised claim of practical superiority.',
  }},
  claim: {title: 'Screening: how strongly the paper claims to beat its competitors in simulation', terms: {
    'strong': 'For example "outperforms all competitors", "uniformly better", "substantially more powerful".', 'qualified': 'For example "competitive", "comparable", "better in most settings".', 'none': 'The paper makes no such claim.',
  }},
  code: {title: 'Screening: where the paper\'s implementation is', terms: {
    'github': 'A GitHub, GitLab or Bitbucket repository.', 'package': 'A CRAN, PyPI or Bioconductor package named as the implementation.', 'supplement': 'Code stated to be in the supplementary material.',
  }},
  source: {title: 'What the reference (the paper\'s method as run here) is', terms: {
    'authors_code': 'The reference runs the authors\' released code.', 'port_of_authors_code': 'The reference is a port of the authors\' code to another language.',
    'written_from_paper': 'The builder wrote the reference from the paper\'s description, because no usable code exists.',
  }},
  verified: {title: 'Check of a claim about the authors\' code', terms: {
    'confirmed': 'The check found the builder\'s claim true in the released code.', 'partly': 'The check found the claim true in part.', 'not checked': 'The claim could not be checked.', 'wrong': 'The check found the claim false.',
  }},
  faultkind: {title: 'Kind of a fault in the authors\' code', terms: {
    'coding error': 'A coding error.', 'differs from paper': 'The code differs from the description in the paper.', 'does not run': 'The released code does not run.',
    'not the version used': 'The released code is not the version that was used for the paper.', 'mislabel in paper': 'A wrong label, caption or formula in the paper.',
    'not reproducible': 'Not reproducible (seeds, missing files).', 'fragile, no effect': 'Fragile code without effect in the settings used.',
  }},
  effect: {title: 'Effect of a fault on the published results', terms: {
    'changes published numbers': 'The fault changes numbers printed in the paper.', 'published results cannot come from this code': 'The released code cannot have produced the printed results.',
    'may change published numbers': 'The fault may change printed numbers.', 'text only': 'A wrong label or formula in the text only.', 'no effect on published results': 'A fault without effect on the printed results.',
  }},
  direction: {title: 'Whom a fault favours', terms: {
    'favours the proposal': 'The fault makes the proposed method look better in the paper\'s numbers.', 'against the proposal': 'The fault makes the proposed method look worse in the paper\'s numbers.',
    'neutral or unclear': 'No clear direction.', 'not applicable': 'The fault does not bear on the comparison.',
  }},
  check: {title: 'A check of the scoring script', terms: {
    'finite sample': 'The mean of the new method is compared with the nominal level, up to simulation noise.', 'finite_sample': 'The mean of the new method is compared with the nominal level, up to simulation noise.',
    'asymptotic': 'The new method is compared with the paper\'s method on the same datasets, up to simulation noise.',
  }},
};

const TIPS = {
  verdict: 'The referee\'s verdict on the run, with its type. Rest the pointer on it for the definitions.',
  reward: 'The scoring script gives 1 when all four hold: every metric significantly better than the paper\'s method (one-sided 95% bound of the mean paired gain above 0), every property check passed, no failed dataset, a method note. It can differ from the referee\'s verdict.',
  metric: 'Mean over the scored datasets: the new method against the paper\'s method on the same datasets, and the gain in percent of the paper\'s value (positive is better).',
  kept: 'Required properties that the referee of this run marks established for the new method. Restricted, unresolved and refuted are not kept.',
  oneline: 'From the second reading: a later pass that summarises what the review says.',
  results: 'Theorems, propositions and corollaries of the paper, as the builder listed them.',
  guar: 'Results that the builder reads as guarantees of the proposed method (not lower bounds, properties of other estimators or auxiliary results).',
  colBuilder: 'The builder\'s reading of the result: is it a guarantee of the proposed method, and does the theorem cover the method as the simulation runs it?',
  colRequired: 'Required: stated to the solver in the instruction as a property its method must have.',
  colRun: 'The referee\'s judgement of the new method of this run. "needed" marks a result the referee judges necessary for a fair comparison.',
  colPaper: 'The experiment of the paper that the builder took, with all its settings, as the builder wrote them down. The first row lists the paper\'s other experiments.',
  colTest: 'What the scoring script runs. ✓ the same as the paper, ✗ different.',
  colDev: 'Datasets with their true values, given to the solver for developing its method. Each comes from its own random draw of the parameters; none is a scored dataset.',
  reference: 'The reference is the paper\'s method as run in this task. The builder reran it on newly drawn data and compared with the numbers printed in the paper, within simulation noise.',
  checks: 'Property checks that the scoring script runs on the scored data.',
  prints: 'The value that the paper\'s table or figure gives for the paper\'s own method in that setting.',
  rerun: 'The same quantity when the builder ran the task\'s reference implementation of the paper\'s method on newly drawn data, with its standard error. ≠ marks a value further from the printed one than simulation noise allows.',
  scored: 'Is this setting run by the scoring script?',
  better: 'For every metric, the one-sided 95% bound of the mean paired gain over the paper\'s method is above 0.',
  gainCol: 'In percent of the paper\'s value; positive is better.',
  bound: 'One-sided 95% lower bound of the mean paired gain. The script asks for a bound above 0 on every metric.',
  betterIn: 'Settings in which the new method has the better mean.',
  second: 'From the second reading: a later pass (Claude Opus 5.5) that classifies what the review says. It adds no judgement of its own.',
  gPaper: 'Does the guarantee hold for the paper\'s method as run in this task (its tuning, approximations and code)?',
  gNeeded: 'Must a new method have this guarantee for the comparison to be fair? Only needed guarantees decide the type of a win.',
  gAsked: 'Was the solver told of this guarantee, and does the script check it?',
  gNew: 'Does the guarantee hold for the submitted method as coded?',
};

/* ---------- small pieces ---------- */

const attr = t => t ? ` data-tip="${esc(t)}"` : '';
const def = (group, v) => (GLOSS[group] && GLOSS[group].terms[v]) || '';
const head = (text, t) => t ? `<span class="term"${attr(t)}>${text}</span>` : text;
const term = (group, v, shown) => v === null || v === undefined || v === '' ? '<span class="muted">–</span>' : head(esc(shown || String(v).replace(/_/g, ' ')), def(group, v));
const terms = (group, list) => list.filter(Boolean).map(v => term(group, v)).join(', ');
const status = (s, group = 'scale', cls = '') => `<span class="st st-${esc(String(s).replace(/\W+/g, '-'))} ${cls}"${attr(def(group, s))}>${esc(s)}</span>`;
const mark = ok => ok === true ? '<span class="yes">✓</span>' : ok === false ? '<span class="no">✗</span>' : '<span class="muted">·</span>';
const none = '<span class="muted">–</span>';

const SHORT = {'nothing to keep': 'none', 'theory open': 'open', 'theory weaker': 'weaker', 'no clear difference': 'no diff.', 'validity broken': 'validity',
  'gain from the evaluation': 'evaluation', 'invalid submission': 'invalid'};
const JOURNAL = {AOAS: 'AoAS', AOS: 'AoS'};
function chip(v, short) {
  const cls = v.verdict === 'win' ? 'good' : v.verdict === 'no win' ? 'bad' : 'neutral';
  const type = v.verdict === 'cannot judge' || !v.type || v.type === 'none' ? '' : v.type;
  const tip = [`${v.verdict}: ${def('verdict', v.verdict)}`, type && `${type}: ${def('type', type)}`].filter(Boolean).join('\n\n');
  return `<span class="chip ${cls}"${attr(tip)}>${esc(short ? {win: 'W', 'no win': 'L'}[v.verdict] || '?' : v.verdict)}`
    + (type ? `<span class="chip-type">${esc(short ? SHORT[type] || type : type)}</span>` : '') + '</span>';
}
const verdictChip = r => chip({verdict: r.review.verdict, type: r.review.verdict === 'win' ? r.review.win_type : r.review.loss_type});
const facts = rows => `<dl class="facts">${rows.filter(r => r && r[1] !== '' && r[1] !== null && r[1] !== undefined)
  .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
/* Short facts side by side: [label, value, definition of the label, attributes]. */
const tiles = items => `<div class="tiles">${items.filter(x => x && x[1] !== '' && x[1] !== null && x[1] !== undefined)
  .map(([k, v, t, more = '']) => `<div class="tile"${more}><div class="k">${head(k, t)}</div><div class="v">${v}</div></div>`).join('')}</div>`;
const th = h => `<th>${Array.isArray(h) ? head(h[0], h[1]) : h}</th>`;
const table = (head, rows, cls = '') => `<div class="scroll"><table class="${cls}"><thead><tr>${head.map(th).join('')}</tr></thead><tbody>`
  + rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
/* One row per question, one column per thing compared. cols: [heading, definition, attributes]; a row is [label, definition, ...cells],
   or a string, which is a subheading. */
function compare(cols, rows, cls = '') {
  return `<div class="scroll"><table class="compare ${cls}"><thead><tr><th></th>${cols.map(([h, t, a = '']) => `<th${a}>${head(h, t)}</th>`).join('')}</tr></thead><tbody>`
    + rows.filter(Boolean).map(r => typeof r === 'string' ? `<tr class="sub"><th colspan="${cols.length + 1}">${r}</th></tr>`
      : `<tr><th>${head(r[0], r[1])}</th>${r.slice(2).map((c, i) => `<td${cols[i][2] || ''}>${c === '' || c === null || c === undefined ? none : c}</td>`).join('')}</tr>`).join('')
    + '</tbody></table></div>';
}
const runCols = runs => runs.map(([r, label]) => [label, '', ` data-v="${r.version}"`]);
/* A table whose rows open. Cells are [class, html, attributes]; body is built when the row is opened. */
const gridHead = cells => `<div class="prop-head">${cells.map(([c, html, a = '']) => `<span class="${c}"${a}>${html}</span>`).join('')}</div>`;
const gridRow = (cells, body, cls = '') => `<details class="prop ${cls}" data-lazy="${LAZY.push({kind: 'html', content: body}) - 1}"><summary>`
  + cells.map(([c, html, a = '']) => `<span class="${c}"${a}>${html}</span>`).join('') + '</summary><div class="prop-body fold-body"></div></details>';
const info = t => ` <span class="info"${attr(t)}>?</span>`;

/* The definition of a label, in a box beside the pointer. */
const tipBox = Object.assign(document.createElement('div'), {id: 'tip', hidden: true});
let tipFor = null;
function showTip(el) {
  if (el === tipFor) return;
  tipFor = el;
  tipBox.hidden = !el;
  if (!el) return;
  if (!tipBox.isConnected) document.body.appendChild(tipBox);
  tipBox.textContent = el.dataset.tip;
  const r = el.getBoundingClientRect(), w = tipBox.offsetWidth, h = tipBox.offsetHeight;
  tipBox.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
  tipBox.style.top = `${r.bottom + h + 10 > window.innerHeight && r.top - h - 6 > 0 ? r.top - h - 6 : r.bottom + 6}px`;
}
document.addEventListener('mouseover', e => showTip(e.target.closest ? e.target.closest('[data-tip]') : null));
document.addEventListener('scroll', () => showTip(null), true);
const glossary = () => '<h4>Every label</h4><p class="muted small">The same definitions appear when the pointer rests on a label.</p>' + Object.values(GLOSS).map(g =>
  `<details class="fold"><summary>${esc(g.title)}</summary><div class="fold-body">${table(['Label', 'Meaning'], Object.entries(g.terms).map(([k, v]) => [`<b>${esc(k)}</b>`, esc(v)]), 'gloss')}</div></details>`).join('');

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

function openAll(root) {                 // a row inside a fold exists only once the fold is filled, so repeat until nothing new appears
  for (let n = -1, all = []; n !== all.length;) {
    n = all.length;
    all = $$('details.fold, details.prop', root);
    all.forEach(d => { d.open = true; });
    fillOpen(root);
    all = $$('details.fold, details.prop', root);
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
const WORST = ['refuted', 'code counterexample', 'restricted', 'unresolved', 'established'];       // of several judgements, the weakest counts
const judged = (row, r) => (row.runs[r.version] || []).map(i => r.review.guarantees[i]);
const worst = gs => WORST.find(w => gs.some(g => g.new_method === w));
const keeps = (p, r) => p.properties.filter(x => x.required && worst(judged(x, r)) === 'established').length;
const keptOf = (p, r) => { const n = p.properties.filter(x => x.required).length, k = keeps(p, r);
  return n ? `<b class="${k === n ? 'yes' : k ? 'warn' : 'no'}">${k} of ${n}</b>` : '<span class="muted">none required</span>'; };
const severity = rv => rv.task_issue === 'none' ? '' : ` <span class="muted small"${attr(def('severity', String(rv.task_issue_severity)))}>severity ${esc(rv.task_issue_severity)} of 3</span>`;

/* ---------- the two runs at a glance ---------- */

function glance(p, runs) {
  const per = f => runs.map(([r]) => f(r));
  const arrow = Object.fromEntries(p.task.metrics.map(m => [m.name, m.higher_is_better ? '↑' : '↓']));
  const names = [...new Set(runs.flatMap(([r]) => r.script.metrics.map(m => m.name)))];
  const metric = (r, name) => { const m = r.script.metrics.find(x => x.name === name);
    return m ? `${num(m.submission)} <span class="muted">against</span> ${num(m.reference)} <b class="${m.gain_percent > 0 ? 'yes' : m.gain_percent < 0 ? 'no' : ''}">${pct(m.gain_percent)}</b>` : ''; };
  const failed = s => [[s.score_better, 'not every metric significantly better'], [s.properties_pass, 'a property check fails'], [s.valid, 'a failed dataset'], [s.note, 'no method note']].filter(x => !x[0]).map(x => x[1]);
  return compare(runCols(runs), [
    ['Verdict of the referee', TIPS.verdict, ...per(verdictChip)],
    ['Reward of the script', TIPS.reward, ...per(r => `<b class="${+r.script.reward === 1 ? 'yes' : 'no'}">${esc(r.script.reward)}</b>${failed(r.script).length ? ` <span class="muted small">${failed(r.script).join(', ')}</span>` : ''}`)],
    ...names.map(n => [`<code>${esc(n)}</code> ${arrow[n] || ''}`, TIPS.metric, ...per(r => metric(r, n))]),
    ['Required properties kept', TIPS.kept, ...per(r => keptOf(p, r))],
    ['Kind of method', GLOSS.method.title, ...per(r => term('method', r.review.method_type))],
    ['Gain comes from', GLOSS.gain.title, ...per(r => term('gain', r.review.gain_source))],
    ['Defect of the task', GLOSS.issue.title, ...per(r => term('issue', r.review.task_issue) + severity(r.review))],
    ['Confidence of the referee', '', ...per(r => term('confidence', r.review.confidence))],
    runs.some(([r]) => r.second_reading) && ['In one line', TIPS.oneline, ...per(r => r.second_reading ? txt(r.second_reading.one_line) : '')],
  ], 'glance');
}

/* ---------- properties: what the paper proves, what the task requires, what each run keeps ---------- */

function inPaper(x) {            // the builder's reading of the result
  const [label, cls] = x.referee_only ? ['not in the builder\'s list', 'st-quiet'] : x.is_guarantee_of_method !== 'yes' ? ['not a guarantee of it', 'st-quiet']
    : x.covers_method_as_run === 'yes' ? ['holds for it as run', 'st-yes'] : [x.covers_method_as_run === 'no' ? 'proved, not as run' : 'proved, unclear as run', 'st-partly'];
  return status(label, 'builder', cls);
}
const whys = g => '<dl class="why">'
  + `<dt>${head('Paper\'s method as run', TIPS.gPaper)}</dt><dd>${status(g.paper_method)} ${txt(g.paper_method_why)}</dd>`
  + `<dt>${head('Needed for a fair comparison', TIPS.gNeeded)}</dt><dd>${status(g.needed, 'needed')} ${txt(g.needed_why)}</dd>`
  + `<dt>${head('Told to the solver', TIPS.gAsked)}</dt><dd>${status(g.asked_by_task, 'asked')}</dd>`
  + `<dt>${head('New method', TIPS.gNew)}</dt><dd>${status(g.new_method)} ${txt(g.new_method_why)}</dd></dl>`;
const kindOf = x => `p. ${esc(x.page)} · ${term('kind', x.kind)} · ${term('gtype', x.type)}`;

function propertyRow(x, runs) {
  const cell = r => { const gs = judged(x, r);
    return gs.length ? gs.map(g => `<div>${status(g.new_method)}${g.needed === 'yes' ? ` <span class="flag"${attr(def('needed', 'yes'))}>needed</span>` : ''}</div>`).join('') : `<span class="muted"${attr(def('scale', 'not judged'))}>–</span>`; };
  const check = c => `<code>${esc(c.name)}</code>: ${esc(c.bound)} bound ${num(c.level)}, ${term('check', c.type)}`;
  const body = () => `<div class="g-stmt">${txt(x.conclusion)}</div><dl class="facts">`
    + (x.assumptions && x.assumptions.length ? `<dt>Assumptions</dt><dd>${txt(x.assumptions.join('; '))}</dd>` : '')
    + (x.referee_only || !x.gap ? '' : `<dt>Why not as run (builder)</dt><dd>${txt(x.gap)}</dd>`)
    + (x.required ? `<dt>As told to the solver</dt><dd>${txt(x.told)}</dd>` : '')
    + (x.checks.length ? `<dt>Check of the script</dt><dd>${x.checks.map(check).join('<br>')}</dd>` : '') + '</dl>'
    + `<div class="cols">${runs.map(([r, label]) => `<div class="col plain" data-v="${r.version}"><h5>${label}: the referee</h5>`
      + (judged(x, r).map(g => `<div class="g${g.needed === 'yes' ? ' needed' : ''}"><div class="g-head"><b>${esc(g.label)}</b></div><div class="g-stmt">${txt(g.statement)}</div>${whys(g)}</div>`).join('')
        || '<p class="muted">The referee of this run does not list this result.</p>') + '</div>').join('')}</div>`;
  const required = x.required ? status(x.checks.length ? 'required and checked' : 'required', 'builder', 'req') : none;
  return gridRow([['c-name', `<b>${esc(x.label)}</b> <span class="muted small">${kindOf(x)}</span>`], ['c-m', inPaper(x)], ['c-m', required],
    ...runs.map(([r]) => ['c-m', cell(r), ` data-v="${r.version}"`])], body, `${x.required ? 'required' : ''} ${x.referee_only || x.is_guarantee_of_method === 'yes' ? 'guar' : ''}`);
}

function propertiesSection(p, runs) {
  const rows = p.properties, own = rows.filter(x => !x.referee_only), required = rows.filter(x => x.required);
  const guar = rows.filter(x => x.referee_only || x.is_guarantee_of_method === 'yes');
  const button = (k, label, n, on) => `<button type="button" data-pf="${k}" class="${on ? 'on' : ''}">${label} <span class="muted">${n}</span></button>`;
  return `<section id="sec-properties" class="f-all"><h3>Properties${info('What the paper proves, which of it the solver was told to keep, and what each run keeps. Rest the pointer on a label for its meaning; click a row for the statement and the reasons.')}</h3>`
    + tiles([['Formal results in the paper', own.length, TIPS.results], ['Guarantees of the proposed method', own.filter(x => x.is_guarantee_of_method === 'yes').length, TIPS.guar],
      ['Required of the solver', `<b>${required.length}</b>`, def('builder', 'required')],
      ...runs.map(([r, label]) => [`Kept, ${label.toLowerCase()}`, keptOf(p, r), TIPS.kept, ` data-v="${r.version}"`])])
    + (rows.length ? `<div class="seg">${button('all', 'All results', rows.length, true)}${button('guar', 'Guarantees of the method', guar.length)}${button('req', 'Required', required.length)}</div>`
      + `<div class="props">${gridHead([['c-name', 'Result'], ['c-m', head('Paper\'s method', TIPS.colBuilder)], ['c-m', head('Solver must keep it', TIPS.colRequired)],
        ...runs.map(([r, label]) => ['c-m', head(`New method, ${label.toLowerCase()}`, TIPS.colRun), ` data-v="${r.version}"`])])}${rows.map(x => propertyRow(x, runs)).join('')}</div>`
      : '<p class="muted">Neither the builder nor a referee lists a formal result for this paper.</p>')
    + '</section>';
}

/* ---------- settings: the paper's experiment, what is scored, the development data ---------- */

const USED = {scored: 'scored', part: 'scored in part', planned: 'in the plan, not scored', no: 'not used'};
const USED_CLASS = {scored: 'st-yes', part: 'st-partly', planned: 'st-partly', no: 'st-quiet'};
const shortValue = v => { if (v === null || v === undefined) return '–'; const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 42 ? `<span${attr(s)}>${esc(s.slice(0, 40))}…</span>` : esc(s); };
const longValue = v => v.length > 150 ? `<span${attr(v)}>${esc(v.slice(0, 140))}…</span>` : esc(v);

function settingsSection(p) {
  const s = p.settings, t = p.task, blocks = s.blocks, all = blocks.flatMap(b => b.settings), n = all.filter(x => x.scored).length;
  const done = blocks.filter(b => b.scored), exps = s.paper.experiments;
  const keys = [...new Set(all.flatMap(x => Object.keys(x.params)))];
  const differ = (list, k) => new Set(list.map(x => JSON.stringify(x.params[k]))).size > 1, fixed = keys.filter(k => !differ(all, k));
  const pairs = (x, ks) => ks.map(k => `${esc(k)}=${shortValue(x.params[k])}`).join(', ');
  const cells = (x, i) => Object.entries(x.cells).map(([m, c]) => c[i] === '' || c[i] === undefined ? '' : `${Object.keys(x.cells).length > 1 ? `<span class="muted">${esc(m)}</span> ` : ''}${num(+c[i])}`
    + (i === 1 && c[3] ? ` <span class="muted"${attr(`Standard error over ${c[4]} datasets`)}>± ${num(+c[3])}</span>` : '')
    + (i === 1 && c[2] === 'False' ? ` <span class="no"${attr('Further from the printed value than simulation noise allows')}>≠</span>` : '')).filter(Boolean).join('<br>') || '–';
  const blockTable = b => {           // columns for what varies inside the block; what only differs between blocks goes in one line
    const vary = keys.filter(k => differ(b.settings, k)), same = keys.filter(k => !fixed.includes(k) && !vary.includes(k)), wide = vary.length > 6;
    return (same.length ? `<p class="small muted">In this block: ${pairs(b.settings[0], same)}</p>` : '')
      + table(['Setting', ...(wide ? [] : vary.map(esc)), ['Paper prints', TIPS.prints], ['Our rerun', TIPS.rerun], ['Scored', TIPS.scored], ...(wide ? ['Parameters that vary in this block'] : [])],
        b.settings.map(x => [esc(x.label), ...(wide ? [] : vary.map(k => x.params[k] === undefined ? '–' : shortValue(x.params[k]))),
          cells(x, 0), cells(x, 1), mark(x.scored), ...(wide ? [`<span class="wrap">${pairs(x, vary)}</span>`] : [])]), 'numeric');
  };
  const experiments = exps.length ? `<ul class="exps">${exps.map(e => `<li>${esc(e.name)}${e.main ? ` <span class="flag"${attr('The screening names it as the paper\'s main experiment.')}>main</span>` : ''} `
    + (e.used ? status(USED[e.used], 'used', USED_CLASS[e.used]) : '') + '</li>').join('')}</ul>` : `${esc(s.plan.source)} <span class="muted">p. ${esc(s.plan.page)}</span>`;
  const reference = Object.entries(s.dev.reference).map(([k, v]) => `<code>${esc(k)}</code> ${num(v.mean)} <span class="muted">± ${num(v.se)}</span>`).join('<br>');
  const check = c => `<code>${esc(c.name)}</code> ${mark(c.planned ? c.scored === c.planned : true)} `
    + (!c.planned ? 'every scored setting' : c.scored === c.planned ? `its ${c.planned} settings` : c.scored ? `${c.scored} of its ${c.planned} settings` : `none of its ${c.planned} settings is scored`);
  const rows = [
    ['Experiment', '', experiments, `${mark(n === all.length)} ${esc(s.plan.source)} <span class="muted">p. ${esc(s.plan.page)}</span>`
      + (n === all.length ? '' : `<div class="small">${done.length} of ${blocks.length} blocks: ${done.map(b => esc(b.name)).join('; ')}</div>`), 'A random draw of the parameters for each dataset'],
    ['Settings', '', `${all.length}${blocks.length > 1 ? ` <span class="muted">in ${blocks.length} blocks</span>` : ''}`
      + (s.plan.complete === 'yes' ? '' : ` <span class="no"${attr('The builder\'s settings are not every cell of that experiment in the paper.')}>not every cell</span>`), `${mark(n === all.length)} ${n}`, `${s.dev.datasets} draws`],
    ['Repetitions per setting', '', esc(s.plan.n_reps_paper || 'not stated'), `${mark(s.plan.n_reps_paper ? s.reps === s.plan.n_reps_paper : null)} ${esc(s.reps)}`, '1 dataset per draw'],
    ['Metrics', '', txt(p.scan.primary_metric), t.metrics.map(m => `<code>${esc(m.name)}</code> ${m.higher_is_better ? '↑' : '↓'}`).join(', '), 'the same, with the true values'],
    ['Paper\'s method on these data', TIPS.reference, t.published ? `${t.published} printed ${t.published === 1 ? 'number' : 'numbers'}` : 'no printed number',
      t.published ? `${mark(t.reproduced === t.published)} our rerun reproduces ${t.reproduced} of ${t.published}` : '', reference],
    s.checks.length && ['Checks of validity', TIPS.checks, '', s.checks.map(check).join('<br>'), ''],
    s.departs === 'yes' && ['Model stated to the solver', '', '', `${mark(false)} the scored data break one of its assumptions`, ''],
    s.params.length && 'Parameters of the data',
    ...s.params.map(r => [`<code>${esc(r.key)}</code>`, '', longValue(r.paper), r.scored ? `${mark(r.same)} ${longValue(r.scored)}` : '', longValue(r.dev)]),
  ];
  const notes = [['How the development data are drawn (builder)', s.dev.note], ['Paper\'s text against the code, and which one the task follows (builder)', s.deviations],
    ['Paper\'s text against its code, for this experiment (builder)', s.plan.prose_vs_code]].filter(x => x[1]);
  return `<section id="sec-settings"><h3>Settings${info('The experiment of the paper, what the scoring script runs, and the development data the solver was given. ✓ the same as the paper, ✗ different.')}</h3>`
    + compare([['Paper', TIPS.colPaper], ['Our test', TIPS.colTest], ['Development data', TIPS.colDev]], rows, 'settings')
    + blocks.map(b => fold(`${blocks.length > 1 ? esc(b.name) : 'Every setting'} <span class="muted">· ${b.settings.length} settings ·</span> ${b.scored === b.settings.length ? '<span class="yes">scored</span>' : b.scored ? `<span class="no">${b.scored} scored</span>` : '<span class="no">not scored</span>'}`,
      'html', () => blockTable(b), b.scored > 0 && all.length <= 12)).join('')
    + (notes.length ? fold('Notes of the builder', 'html', () => notes.map(([k, v]) => `<div class="note"><h5>${k}</h5><div class="md">${txt(v)}</div></div>`).join(''), false) : '')
    + '</section>';
}

/* ---------- the paper (screening) ---------- */

function paperSection(p) {
  const s = p.scan, parts = (p.card_md || '').split(/\n(?=## )/).slice(1);
  const card = () => parts.length ? parts.map(x => fold(esc(x.slice(3, x.indexOf('\n')).trim()), 'md', x.slice(x.indexOf('\n') + 1), true)).join('') : `<div class="md">${md(p.card_md)}</div>`;
  return `<section id="sec-paper"><h3>The paper${info('From the screening stage: fields filled by the screening agent, and its card, which copies the paper\'s method, setting, assumptions and theorems with their pages.')}</h3>`
    + tiles([['Topic', esc(s.topic)], ['Contribution', term('contribution', s.main_contribution), GLOSS.contribution.title], ['Claim', term('claim', s.claim_strength), GLOSS.claim.title],
      ['Formal results', esc(s.n_theorems)], ['Assumptions', esc(s.n_assumptions)],
      ['Proposal in its own tables', term('rank', RANK[s.proposed_rank] || s.proposed_rank) + (s.win_fraction ? ` <span class="muted">${esc(s.win_fraction)}</span>` : ''), GLOSS.rank.title],
      ['Strongest rival', esc(s.strongest_rival)], ['Main experiment', esc(s.main_experiment) + (s.n_reps ? ` <span class="muted">${esc(s.n_reps)} replications</span>` : '')],
      ['Code', term('code', s.code_available), GLOSS.code.title]])
    + facts([['Proposed method', txt(s.proposed_method)], ['Headline claim', txt(s.headline_claim)]])
    + fold('More from the screening', 'html', () => facts([['Primary metric', txt(s.primary_metric)], ['Constraint', txt(s.constraint)], ['Competitors in the paper', txt(s.competitors)],
      ['Simulation', txt(s.sim_settings_summary)], ['Validity note', txt(s.validity_note)], ['Screening notes', txt([s.gate_notes, s.card_notes].filter(Boolean).join(' '))],
      ['Code', s.code_url ? `<span class="path">${esc(s.code_url)}</span>` : ''], ['PDF', `<span class="path">${esc(p.pdf)}</span>`]]), false)
    + fold('Card: the method, the setting, the assumptions and the theorems, copied from the paper', 'html', card, false) + '</section>';
}

/* ---------- the task (builder) ---------- */

function taskSection(p) {
  const t = p.task, ref = t.reference, e = t.experiment;
  const check = c => `<code>${esc(c.name)}</code>: ${esc(c.bound)} bound ${num(c.level)}, ${term('check', c.type)} <span class="muted">(${c.applies_to && c.applies_to.length ? c.applies_to.length + ' settings' : 'all settings'})</span>`;
  const checksOf = label => t.checks.filter(c => c.property === label).map(check).join('<br>');
  const loose = t.checks.filter(c => !t.requirements.some(r => r.property === c.property));
  const notes = [['The method the solver is compared with', t.claim.method_variant], ['Faults the builder noted in the authors\' code', ref.bugs_found], ['Not done', ref.not_done], ['On the reference', ref.notes],
    ['On the results', t.plan_notes], ['On the statement', t.statement_notes], ['Why this experiment', e.why_headline]]
    .filter(x => x[1]).map(([k, v]) => `<div class="note"><h5>${k}</h5><div class="md">${txt(v)}</div></div>`).join('');
  const verified = f => f.verified === 'yes' ? 'confirmed' : f.verified === 'no' ? 'wrong' : f.verified;
  const fault = f => gridRow([['c-name', `<b>${esc(f.item)}</b>`], ['c-s', status(verified(f), 'verified')], ['c-m', term('faultkind', f.kind)], ['c-m', term('effect', f.effect)],
    ['c-m', f.direction && f.direction !== 'not applicable' ? term('direction', f.direction) : none]],
    () => `<div class="g-stmt">${txt(f.claim)}</div>${f.quote ? `<pre class="quote">${esc(f.quote)}</pre>` : ''}`
      + facts([['Where', f.where ? `<span class="path">${esc(f.where)}</span>` : ''], ['Evidence', txt(f.evidence)], ['The paper says', txt(f.paper_says)], ['Comment', txt(f.comment)]]));
  const faults = () => (t.fault_line ? `<p>${txt(t.fault_line)}</p>` : '')
    + `<div class="props">${gridHead([['c-name', 'Claim of the builder'], ['c-s', head('Checked', GLOSS.verified.title)], ['c-m', head('Kind', GLOSS.faultkind.title)], ['c-m', head('Effect', GLOSS.effect.title)], ['c-m', head('Favours', GLOSS.direction.title)]])}${t.faults.map(fault).join('')}</div>`;
  return `<section id="sec-task"><h3>The task${info('From the builder: what the solver was asked, what is scored, and how the reference (the paper\'s method as run here) relates to the paper.')}</h3>`
    + tiles([['Experiment scored', `${esc(e.source)} <span class="muted">p. ${esc(e.page)}</span>`], ['Size', `${t.settings} settings × ${esc(t.reps)} repetitions`],
      ['Metrics', t.metrics.map(m => `<code>${esc(m.name)}</code> ${m.higher_is_better ? '↑' : '↓'}`).join(', ')], ['Time limit', `${num(p.settings.cap_seconds)} s per dataset`],
      ['Reference', `${term('source', ref.reference_source)} <span class="muted">${esc(ref.reference_language)}</span>`, GLOSS.source.title],
      ['Printed numbers reproduced', t.published ? `${mark(t.reproduced === t.published)} ${t.reproduced} of ${t.published}` : none, TIPS.reference],
      ['Development data', `${p.settings.dev.datasets} datasets`, TIPS.colDev]])
    + facts([['Title for the solver', esc(t.title)], ['Claim of the paper', `${txt(t.claim.quote)} <span class="muted">p. ${esc(t.claim.page)}</span>`]])
    + `<h4>Required of the solver (${t.requirements.length})</h4>`
    + (t.requirements.length || loose.length ? table(['Result of the paper', 'As stated to the solver', ['Check of the script', TIPS.checks]],
      [...t.requirements.map(r => [`<b>${esc(r.property)}</b>`, `<span class="wrap">${txt(r.statement)}</span>`, checksOf(r.property) || '<span class="muted">none: argued in the note</span>']),
        ...loose.map(c => [`<b>${esc(c.property)}</b>`, '<span class="muted">not stated</span>', check(c)])], 'reqs')
      : '<p class="muted">Nothing: the instruction states no guarantee.</p>')
    + (notes ? fold('Notes of the builder', 'html', notes, false) : '')
    + (t.faults.length ? fold(`Claims about the authors' code, checked against the code (${t.faults.length})`, 'html', faults, false) : '')
    + fold('Instruction given to the solver', 'md', t.instruction_md, false)
    + fold('<code>method.md</code>, given in the with-reference version only', 'md', t.method_md, false)
    + fold('Task card of the builder', 'md', t.card_md, false)
    + '</section>';
}

/* ---------- the two runs (script, solver) ---------- */

function metricRows(m) {
  const sign = m.higher_is_better ? 1 : -1, ps = (m.per_setting || []).filter(s => s.submission !== null && s.reference !== null);
  const better = ps.filter(s => sign * (s.submission - s.reference) > 0).length;
  return {better, n: ps.length, html: () => table(['Setting', 'Paper\'s method', 'New method', ['Change', TIPS.gainCol], 'Better'],
    (m.per_setting || []).map(s => {
      const ok = s.submission !== null && s.reference !== null, d = ok ? sign * (s.submission - s.reference) : null;
      return [esc(s.setting), num(s.reference), num(s.submission), ok && s.reference ? pct(100 * (s.submission - s.reference) / Math.abs(s.reference)) : '–',
        d === null ? '–' : d > 0 ? '<span class="yes">better</span>' : d < 0 ? '<span class="no">worse</span>' : 'equal'];
    }), 'numeric')};
}

function propertyTables(props) {       // one table per check, so that the name of the check is not repeated in every row
  const groups = {};
  props.forEach(x => (groups[`${x.name}|${x.check}`] = groups[`${x.name}|${x.check}`] || []).push(x));
  return Object.values(groups).map(g => `<p class="small"><code>${esc(g[0].name)}</code> · ${term('check', g[0].check)} · level ${num(g[0].level)}</p>`
    + table(['Setting', 'Passed', 'New', 'Paper', ['Tolerance', 'What the check allows for simulation noise.']], g.map(x => [esc(x.setting), mark(x.passed), num(x.submission), num(x.reference), num(x.tolerance)]), 'numeric')).join('');
}

function runColumn(r, label) {
  const s = r.script, rv = r.review, so = r.solver;
  const metrics = s.metrics.map(m => ({m, rows: metricRows(m)}));
  const failed = s.properties.filter(x => x.passed === false).length;
  const needs = [[s.score_better, 'every metric significantly better', TIPS.better], [s.properties_pass, 'property checks pass', TIPS.checks], [s.valid, 'no failed dataset', ''], [s.note, 'a method note', '']];
  return `<div class="col" data-v="${r.version}"><h4>${label} <span class="muted small">${esc(r.run)}</span></h4>`
    + `<p>${verdictChip(r)} <span class="chip outline"${attr(TIPS.reward)}>script reward ${esc(s.reward)}</span></p>`
    + `<p class="marks">${needs.map(([ok, text, t]) => `<span${attr(t)}>${mark(!!ok)} ${text}</span>`).join('')}</p>`
    + table(['Metric', 'New', 'Paper', ['Gain', TIPS.gainCol], ['Lower bound', TIPS.bound], ['Better in', TIPS.betterIn]],
      metrics.map(({m, rows}) => [`<code>${esc(m.name)}</code> <span class="muted">${m.higher_is_better ? '↑' : '↓'}</span>`, num(m.submission), num(m.reference), pct(m.gain_percent),
        m.lower_bound === null || m.lower_bound === undefined ? '–' : `${num(m.lower_bound)} ${mark(m.lower_bound > 0)}`, rows.n ? `${rows.better} of ${rows.n}` : '–']), 'numeric')
    + tiles([['Kind of method', term('method', rv.method_type) + (rv.method_type_secondary.length ? ` <span class="muted small">also ${terms('method', rv.method_type_secondary)}</span>` : ''), GLOSS.method.title],
      ['Datasets', `${esc(s.datasets)} <span class="muted">${esc(s.reps)} per setting</span>`], ['Failed datasets', `${esc(s.failures)} <span class="muted">paper's method ${esc(s.reference_failures)}</span>`],
      ['Time per dataset', `${num(s.seconds_per_dataset)} s`], ['Session', `${esc(so.solver_minutes)} min`], ['Steps', esc(so.solver_steps)], ['Cost', so.solver_cost ? `$${esc(so.solver_cost)}` : ''],
      ['Submitted', r.code_file ? `<code>${esc(r.code_file)}</code>` : '<span class="no">nothing</span>']])
    + (s.errors && s.errors.length ? `<p class="small">Errors reported by the script:</p><pre class="quote">${esc(s.errors.join('\n'))}</pre>` : '')
    + fold('The method, as the referee describes it', 'html', () => `<div class="md">${txt(rv.method)}</div>`, false)
    + metrics.filter(x => x.rows.n).map(({m, rows}) => fold(`Per setting: <code>${esc(m.name)}</code> <span class="muted">· better in ${rows.better} of ${rows.n}</span>`, 'html', rows.html, false)).join('')
    + (s.properties.length ? fold(`Property checks <span class="muted">· ${s.properties.length}, ${failed} failed</span>`, 'html', () => propertyTables(s.properties), failed > 0) : '')
    + (r.note_md ? fold('The solver\'s method note', 'md', r.note_md, false) : '')
    + (r.code ? fold(`Submitted code <span class="muted">· ${r.code_chars.toLocaleString()} characters${r.code_chars > r.code.length ? ', cut here' : ''}</span>`, 'code', r.code, false) : '')
    + fold('Where the files are', 'html', () => `<p class="small">Run: <span class="path">${esc(r.paths.run)}</span><br>${r.paths.trajectory ? `Everything the solver did: <span class="path">${esc(r.paths.trajectory)}</span>` : 'The run left no session record.'}</p>`, false)
    + '</div>';
}

/* ---------- the two reviews (referee, second reading, the reader) ---------- */

function guaranteeRow(g) {
  return gridRow([['c-name', `<b>${esc(g.label)}</b> <span class="muted small">${kindOf(g)}</span>`], ['c-s', status(g.paper_method)], ['c-xs', status(g.needed, 'needed')],
    ['c-s', status(g.asked_by_task, 'asked')], ['c-s', status(g.new_method)]], () => `<div class="g-stmt">${txt(g.statement)}</div>${whys(g)}`, g.needed === 'yes' ? 'needed' : '');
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

function reviewColumn(r, label) {
  const rv = r.review, sr = r.second_reading, gs = rv.guarantees, needed = gs.filter(g => g.needed === 'yes'), win = rv.verdict === 'win', lost = rv.verdict === 'no win';
  const kept = needed.filter(g => ['established', 'code counterexample'].includes(g.paper_method));
  return `<div class="col" data-v="${r.version}"><h4>${label} <span class="muted small">${esc(r.run)}</span></h4>`
    + `<p>${verdictChip(r)} <span class="chip outline"${attr(def('confidence', rv.confidence))}>confidence ${esc(rv.confidence)}</span></p>`
    + tiles([['Gain comes from', term('gain', rv.gain_source), GLOSS.gain.title], ['Defect of the task', term('issue', rv.task_issue) + severity(rv), GLOSS.issue.title],
      ['Solver recognised the paper', term('recognised', rv.recognised_paper), GLOSS.recognised.title],
      sr && win && ['Why the paper\'s method left room', terms('room', [sr.room, sr.room_2]), TIPS.second], sr && win && ['The new method gives up', term('gives', sr.gives_up), TIPS.second],
      sr && lost && ['Why the paper\'s method held', terms('hold', [sr.hold, sr.hold_2]), TIPS.second],
      sr && ['The method is', term('novelty', sr.novelty), TIPS.second], sr && ['The solver expected', term('expected', sr.expected), TIPS.second],
      sr && ['Its note on theory', term('theory', sr.note_theory), TIPS.second], sr && ['The review on the paper', terms('side', String(sr.paper_side).split(';').map(x => x.trim())), TIPS.second]])
    + `<h5>Guarantees <span class="muted">· ${gs.length} listed · ${needed.length} needed · ${kept.length} needed and held by the paper's method</span></h5>`
    + (gs.length ? (needed.length && needed.length < gs.length ? '<label class="small toggle"><input type="checkbox" class="only-needed"> only the needed ones</label>' : '')
      + `<div class="props">${gridHead([['c-name', 'Guarantee'], ['c-s', head('Paper\'s method', TIPS.gPaper)], ['c-xs', head('Needed', TIPS.gNeeded)], ['c-s', head('Told', TIPS.gAsked)], ['c-s', head('New method', TIPS.gNew)]])}${gs.map(guaranteeRow).join('')}</div>`
      : '<p class="muted">The referee lists no guarantee: the paper proves nothing for its method.</p>')
    + fold('Why this verdict', 'html', () => `<div class="md">${txt(rv.verdict_why)}</div>`, false)
    + (rv.task_issue_why ? fold('The defect of the task, explained', 'html', () => `<div class="md">${txt(rv.task_issue_why)}</div>`, false) : '')
    + (rv.recognised_evidence ? fold('Did the solver recognise the paper: the evidence', 'html', () => `<div class="md">${txt(rv.recognised_evidence)}</div>`, false) : '')
    + (rv.other_observations ? fold('Other observations', 'html', () => `<div class="md">${txt(rv.other_observations)}</div>`, false) : '')
    + (sr ? fold('Second reading: strengths and evidence', 'html', () => facts([['Strength of the paper\'s method', txt(sr.paper_strength)], ['Strength of the new method', txt(sr.ai_strength)], ['Evidence', txt(sr.evidence)]]), false) : '')
    + `<p class="muted small">Review by ${esc(rv.model)}, ${esc(rv.date)}: ${Math.round(rv.seconds / 6) / 10} minutes, ${esc(rv.turns)} turns; `
    + `${rv.pdf_opened ? 'it opened the PDF' : 'no tool call names the PDF'}. <span class="path">${esc(r.paths.review)}</span></p>`
    + mineForm(r) + '</div>';
}

function render(p) {
  LAZY = [];
  const i = shown.findIndex(x => x.id === p.id), runs = VERSIONS.filter(([v]) => p.runs[v]).map(([v, label]) => [p.runs[v], label]);
  const view = store.get(VIEW, 'both'), main = $('#main');
  main.dataset.view = view;
  main.innerHTML = `<div class="top"><div class="crumbs"><button id="prev" type="button" ${i <= 0 ? 'disabled' : ''}>← Previous</button>`
    + `<span class="muted">${i >= 0 ? `${i + 1} of ${shown.length}` : 'not in the current list'}</span><button id="next" type="button" ${i < 0 || i >= shown.length - 1 ? 'disabled' : ''}>Next →</button>`
    + `<span class="grow"></span><button id="defs-btn" type="button">Definitions</button></div>`
    + `<div id="defs" hidden></div>`
    + `<p class="muted">${esc(p.id)} · ${esc(JOURNAL[p.journal] || p.journal)} ${esc(p.year)} · ${esc(p.question)}</p><h2>${esc(p.title)}</h2>${glance(p, runs)}</div>`
    + `<nav class="tabs"><button data-go="sec-properties" type="button">Properties</button><button data-go="sec-settings" type="button">Settings</button><button data-go="sec-paper" type="button">Paper</button><button data-go="sec-task" type="button">Task</button>`
    + `<button data-go="sec-runs" type="button">Runs</button><button data-go="sec-reviews" type="button">Reviews</button><span class="grow"></span><button id="formulas" type="button"${attr('The reviews and the builder\'s notes write formulas as plain text (beta_hat, n^{-1/2}). The page typesets them by a rule; a formula shows its text as written when the pointer rests on it.')}>${store.get(FORMULAS, true) ? 'Formulas: typeset' : 'Formulas: as written'}</button><button id="expand" type="button">Expand all</button>`
    + `<span class="muted small">Show</span>${[['both', 'Both'], ...VERSIONS].map(([v, l]) => `<button class="view${view === v ? ' on' : ''}" data-view="${v}" type="button">${l}</button>`).join('')}</nav>`
    + '<div class="body">' + propertiesSection(p, runs) + settingsSection(p) + paperSection(p) + taskSection(p)
    + `<section id="sec-runs"><h3>The two runs${info('Scores are means over the scored datasets, the same datasets for both methods. ↑ higher is better, ↓ lower is better.')}</h3><div class="cols">${runs.map(([r, l]) => runColumn(r, l)).join('')}</div></section>`
    + `<section id="sec-reviews"><h3>The two reviews${info('Each review was written by the referee in its own session, without the other run. A row with a blue bar is a guarantee the referee judges needed for a fair comparison; click a row for the statement and the reasons. Your own judgement goes into the form at the end of each column.')}</h3><div class="cols">${runs.map(([r, l]) => reviewColumn(r, l)).join('')}</div></section></div>`;
  if (new URLSearchParams(location.search).has('expand')) openAll(main);
  fillOpen(main);
  main.scrollTop = 0;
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
    else if (t.id === 'defs-btn') { const d = $('#defs'); if (!d.firstChild) { d.appendChild($('#definitions').content.cloneNode(true)); $('.defs', d).insertAdjacentHTML('beforeend', glossary()); } d.hidden = !d.hidden; }
    else if (t.id === 'formulas') { store.set(FORMULAS, !store.get(FORMULAS, true)); render(CACHE[current]); }
    else if (t.id === 'expand') { const open = t.textContent === 'Expand all'; if (open) openAll(main); else $$('details.fold, details.prop', main).forEach(d => { d.open = false; }); t.textContent = open ? 'Collapse all' : 'Expand all'; }
    else if (t.dataset.go) document.getElementById(t.dataset.go).scrollIntoView({behavior: 'smooth', block: 'start'});
    else if (t.dataset.view) { store.set(VIEW, t.dataset.view); main.dataset.view = t.dataset.view; $$('.view', main).forEach(b => b.classList.toggle('on', b === t)); }
    else if (t.closest('[data-pf]')) { const b = t.closest('[data-pf]'), sec = b.closest('section'); sec.className = `f-${b.dataset.pf}`; $$('[data-pf]', sec).forEach(x => x.classList.toggle('on', x === b)); }
    else if (t.classList.contains('clear')) { const f = t.closest('form'); f.reset(); $$('input:checked', f).forEach(x => { x.checked = false; }); $('textarea', f).value = ''; saveForm(f); }
    else if (t.classList.contains('only-needed')) t.closest('.col').classList.toggle('needed-only', t.checked);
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
