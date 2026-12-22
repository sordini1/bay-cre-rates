'use strict';

const get = id => document.getElementById(id);
const all = selector => document.querySelectorAll(selector);
const day = 86400000;
const dateLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
});
const monthLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short', year: 'numeric', timeZone: 'UTC'
});

const benchmarks = [
  { id: 'DGS10', name: '10-Yr Treasury', color: '#08847c',
    info: 'The 10-year U.S. Treasury yield is a benchmark for fixed-rate commercial real estate debt.' },
  { id: 'SOFR', name: 'SOFR', color: '#4475c5',
    info: 'The Secured Overnight Financing Rate is a benchmark for floating-rate and bridge loans.' },
  { id: 'DPRIME', name: 'Prime Rate', color: '#8a61b9',
    info: 'The bank prime loan rate is a benchmark for SBA and owner-user financing.' },
  { id: 'MORTGAGE30US', name: '30-Yr Residential Fixed', short: '30-Yr Res. Fixed', color: '#ce841e',
    info: 'Freddie Mac’s weekly 30-year fixed mortgage average serves as a residential reference for 1–4 unit properties.' }
];

const presets = {
  multi:      { benchmark: 'DGS10',  spread: 200, amort: 25, ltv: 65, cap: 5.75 },
  industrial: { benchmark: 'DGS10',  spread: 250, amort: 20, ltv: 60, cap: 6.50 },
  sba:        { benchmark: 'DPRIME', spread: 150, amort: 25, ltv: 80, cap: 7.50 }
};

let snapshot;
let chart;
let years = 5;
let selected = null;
let manualRate = false;

function sparkline(id, series) {
  const start = Date.parse(series.latestDate) - 90 * day;
  const points = series.observations.filter(p => Date.parse(p.date) >= start);
  const rates = points.map(p => p.value);
  const min = Math.min(...rates);
  const range = Math.max(...rates) - min;
  const first = Date.parse(points[0].date);
  const duration = Date.parse(series.latestDate) - first;
  const line = points.map(({date, value}, i) => {
    const x = (1 + 98 * (Date.parse(date) - first) / (duration || 1)).toFixed(1);
    const y = range === 0 ? 18 : (3 + 28 * (1 - (value - min) / range)).toFixed(1);
    if (!i) return `M${x},${y}`;
    return id === 'DPRIME' ? `H${x}V${y}` : `L${x},${y}`;
  }).join('');
  return `<svg class="spark" viewBox="0 0 100 42" aria-hidden="true" preserveAspectRatio="none">
    <defs><linearGradient id="shade-${id}" x2="0" y2="1">
      <stop stop-color="currentColor" stop-opacity=".21"/>
      <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
    </linearGradient></defs>
    <path d="${line}V42H1Z" fill="url(#shade-${id})"/>
    <path d="${line}" stroke="currentColor" stroke-width="1.7" vector-effect="non-scaling-stroke"
      stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  </svg>`;
}

function delta(period, bps) {
  const direction = bps > 0 ? 'up' : bps < 0 ? 'down' : 'flat';
  const sign = bps > 0 ? '+' : bps < 0 ? '−' : '';
  return `<span class="delta"><span>${period}</span><b class="${direction}">${sign}${Math.abs(bps)} bps</b></span>`;
}

function createCards() {
  for (const {id, name, short, color, info} of benchmarks) {
    const series = snapshot.series[id];
    const title = short ? `<span class="long">${name}</span><span class="short">${short}</span>` : name;
    get('cards').insertAdjacentHTML('beforeend', `
      <div class="card" style="--series:${color}">
        <button data-series="${id}" aria-pressed="false" aria-controls="history">
          <span class="card-title"><i></i>${title}</span>
          <span class="quote">
            <span class="rate">${series.latest.toFixed(2)}%</span>
            ${sparkline(id, series)}
          </span>
          <time datetime="${series.latestDate}">${dateLabel.format(Date.parse(series.latestDate))}</time>
          <span class="changes">
            ${delta('30D', series.change30d)}${delta('1Y', series.change1y)}
          </span>
        </button>
        <button class="info" data-tip="${info} The mini chart shows 90 days. A change of 100 bps equals one percentage point." aria-label="About ${name}"></button>
      </div>`);
    get('legend').insertAdjacentHTML('beforeend', `
      <button style="--series:${color}" data-line="${id}" aria-pressed="false" aria-controls="history">
        <i></i>${title}
      </button>`);
  }
  all('[data-series], [data-line]').forEach(button => {
    button.addEventListener('click', () => {
      const id = button.dataset.series || button.dataset.line;
      selected = selected === id ? null : id;
      drawHistory();
    });
  });
}

function chartWindow() {
  const end = Math.max(...benchmarks.map(({id}) => Date.parse(snapshot.series[id].latestDate)));
  const start = new Date(end);
  start.setUTCFullYear(start.getUTCFullYear() - years);
  if (start.getUTCMonth() !== new Date(end).getUTCMonth()) start.setUTCDate(0);
  return {start: start.getTime(), end};
}

// Native timestamps keep daily and weekly points in their actual calendar positions.
function makeTicks(scale) {
  const count = scale.chart.width < 450 ? 4 : scale.chart.width < 780 ? 6 : 8;
  const interval = years === 5 ? 12 : [1, 2, 3, 4, 6, 12].find(months => 12 * years / months <= count);
  const cursor = new Date(scale.min);
  cursor.setUTCDate(1);
  scale.ticks = [];
  while (cursor.getTime() <= scale.max) {
    if (cursor.getTime() >= scale.min && cursor.getUTCMonth() % interval === 0) {
      scale.ticks.push({value: cursor.getTime()});
    }
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
}

// A shared tooltip uses the most recent publication on or before the cursor date.
// This avoids aligning a Thursday mortgage observation with the wrong daily index.
function asOf(chart, event) {
  const {x, y} = event;
  const area = chart.chartArea;
  if (x < area.left || x > area.right || y < area.top || y > area.bottom) return [];
  const time = Math.round(chart.scales.x.getValueForPixel(x) / day) * day;
  const active = [];
  for (const meta of chart.getSortedVisibleDatasetMetas()) {
    const points = chart.data.datasets[meta.index].data;
    const index = points.findLastIndex(point => point.x <= time);
    if (index >= 0) active.push({element: meta.data[index], datasetIndex: meta.index, index});
  }
  return active;
}

const guide = {
  id: 'cursorGuide',
  beforeDatasetsDraw(chart) {
    const active = chart.getActiveElements();
    if (!active.length) return;
    const {ctx, chartArea} = chart;
    const x = Math.max(...active.map(item => item.element.x));
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#a1afba';
    ctx.moveTo(x, chartArea.top);
    ctx.lineTo(x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  }
};

function createChart() {
  if (!window.Chart) {
    get('history').hidden = true;
    get('plot-error').hidden = false;
    return;
  }
  Chart.Interaction.modes.asOf = asOf;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  const ticks = {color: '#657387', font: {size: 12}, padding: 8};
  chart = new Chart(get('history'), {
    type: 'line',
    data: {datasets: []},
    plugins: [guide],
    options: {
      animation: false, responsive: true, maintainAspectRatio: false, parsing: false,
      interaction: { mode: 'asOf', intersect: false },
      layout: {padding: {top: 3, right: 7}},
      scales: {
        x: {
          type: 'linear', grid: {display: false}, border: {display: false},
          afterBuildTicks: makeTicks,
          ticks: {...ticks, autoSkip: false, maxRotation: 0,
            callback(value) {
              return years === 5 && this.chart.width < 450 ? new Date(value).getUTCFullYear() : monthLabel.format(value);
            }}
        },
        y: {
          grid: {color: '#e4e8e8', drawTicks: false}, border: {display: false, dash: [4, 4]},
          ticks: {...ticks, maxTicksLimit: 7, padding: 12, callback(value) { return `${value}%`; }}
        }
      },
      plugins: {
        legend: {display: false},
        tooltip: {
          backgroundColor: '#192d40', titleColor: 'white', bodyColor: '#f4f8fa',
          usePointStyle: true, cornerRadius: 7, padding: 12, bodySpacing: 7, boxPadding: 4,
          bodyFont: {size: 12}, titleFont: {size: 13, weight: 600}, titleMarginBottom: 9,
          callbacks: {
            title(items) { return 'As of ' + dateLabel.format(Math.max(...items.map(i => i.parsed.x))); },
            label(item) { return ` ${item.dataset.label}   ${item.parsed.y.toFixed(2)}%`; }
          }
        }
      }
    }
  });
}

function drawHistory() {
  const {start, end} = chartWindow();
  all('[data-years]').forEach(el => el.setAttribute('aria-pressed', Number(el.dataset.years) === years));
  all('[data-series], [data-line]').forEach(el => {
    const id = el.dataset.series || el.dataset.line;
    const focused = selected === id;
    el.setAttribute('aria-pressed', focused);
    el.title = focused ? 'Show all benchmarks' : 'Show only ' + benchmarks.find(b => b.id === id).name;
  });
  get('legend').classList.toggle('filtered', Boolean(selected));
  const list = benchmarks.filter(b => !selected || b.id === selected).map(b => b.name);
  get('history').setAttribute('aria-label', `${years}-year rate history for ${list.join(', ')}. Download the chart data for the observations.`);
  if (!chart) return;
  chart.setActiveElements([]);
  chart.tooltip.setActiveElements([], {x: 0, y: 0});
  chart.options.scales.x.min = start;
  chart.options.scales.x.max = end;
  chart.data.datasets = benchmarks.map(({id, name, color}) => {
    const data = snapshot.series[id].observations
      .map(({date, value}) => ({x: Date.parse(date), y: value}))
      .filter(point => point.x >= start);
    return {
      label: name, data, hidden: Boolean(selected && selected !== id),
      borderColor: color, backgroundColor: color, borderWidth: 2.35, borderJoinStyle: 'round',
      pointRadius: context => context.dataIndex === data.length - 1 ? 3.8 : 0,
      pointBorderWidth: 0, pointHoverBorderWidth: 1.5, pointHoverBorderColor: 'white',
      pointHoverBackgroundColor: color, pointHoverRadius: 4.5, clip: 6,
      stepped: id === 'DPRIME' ? 'before' : false,
      tension: id === 'MORTGAGE30US' ? 0.22 : 0
    };
  });
  chart.update('none');
}

function downloadHistory() {
  const {start} = chartWindow();
  const series = benchmarks.filter(b => !selected || selected === b.id);
  const rows = new Map();
  for (const {id} of series) {
    for (const {date, value} of snapshot.series[id].observations) {
      if (Date.parse(date) < start) continue;
      if (!rows.has(date)) rows.set(date, {});
      rows.get(date)[id] = value.toFixed(2);
    }
  }
  const source = snapshot.isSample ? 'Sample' : 'FRED';
  const csv = [
    ['Date', 'Source', ...series.map(b => b.id + ' (%)')],
    ...Array.from(rows.keys()).sort().map(date => [date, source, ...series.map(b => rows.get(date)[b.id])])
  ].map(row => row.join(',')).join('\r\n');
  const link = document.createElement('a');
  link.download = `${source}-${selected || 'benchmarks'}-${years}Y.csv`;
  link.href = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// All rates and LTV pass into this function as fractions. Round only for display.
function calculate(rate, amort, ltv, cap) {
  const monthly = rate / 12;
  // Equivalent to the standard payment formula, stable even near 0% interest.
  const constant = monthly === 0 ? 1 / amort
    : 12 * monthly / -Math.expm1(-amort * 12 * Math.log1p(monthly));
  const debt = ltv * constant;
  return {
    constant,
    equity: (cap - debt) / (1 - ltv),
    dscr: cap / debt,
    maxLtv: cap / (1.25 * constant),
    gap: (cap - constant) * 10000
  };
}

function percent(fraction) {
  return (fraction * 100).toFixed(2).replace('-', '−') + '%';
}

function refreshResults() {
  const read = id => get(id).valueAsNumber;
  const linked = snapshot.series[get('benchmark').value].latest + read('spread') / 100;
  if (!manualRate) get('rate').value = linked.toFixed(2);
  const digits = get('rate').value.replace('.', '').length + 0.5;
  get('rate').parentElement.style.setProperty('--digits', digits);
  get('relink').hidden = !manualRate;
  get('spread').disabled = manualRate;
  get('spread').closest('.control').classList.toggle('muted', manualRate);
  const values = {
    spread: manualRate ? 'Manual rate' : read('spread') + ' bps',
    amort: read('amort') + ' years',
    ltv: read('ltv') + '%',
    cap: read('cap').toFixed(2) + '%'
  };
  for (const [id, text] of Object.entries(values)) {
    const slider = get(id);
    const position = 100 * (read(id) - Number(slider.min)) / (slider.max - slider.min);
    slider.style.setProperty('--progress', position + '%');
    slider.setAttribute('aria-valuetext', text);
    get(id + '-value').value = text;
  }
  all('[data-preset]').forEach(button => {
    const terms = Object.entries(presets[button.dataset.preset]);
    const match = terms.every(([id, value]) => get(id).value === String(value) ||
      (id !== 'benchmark' && read(id) === value));
    button.setAttribute('aria-pressed', !manualRate && match);
  });

  if (!Number.isFinite(read('rate')) || read('rate') < 0 || read('rate') > 100) {
    get('rate').setAttribute('aria-invalid', 'true');
    get('status').textContent = 'Check interest rate';
    get('status').className = 'neutral';
    get('comparison').textContent = 'Enter an interest rate between 0% and 100%.';
    all('.metrics dd').forEach(el => el.textContent = '—');
    get('constraint').textContent = '';
    get('reason').textContent = 'Results will update when you enter a valid rate.';
    return;
  }
  get('rate').removeAttribute('aria-invalid');
  const ltv = read('ltv') / 100;
  const {constant, equity, dscr, maxLtv, gap} = calculate(
    read('rate') / 100, read('amort'), ltv, read('cap') / 100
  );
  get('constant').textContent = percent(constant);
  get('equity').textContent = percent(equity);
  get('dscr').textContent = dscr.toFixed(2) + '×';
  get('max-ltv').textContent = percent(maxLtv);
  // The ±10 bp endpoints are neutral, accounting for floating-point noise.
  const neutral = Math.abs(gap) <= 10 + 1e-9;
  get('status').className = neutral ? 'neutral' : gap > 0 ? 'positive' : 'negative';
  get('status').textContent = neutral ? 'Roughly Neutral' : gap > 0 ? 'Positive Leverage' : 'Negative Leverage';
  get('comparison').textContent = neutral
    ? 'The cap rate is within 10 bps of the mortgage constant.'
    : `The cap rate is ${Math.round(Math.abs(gap))} bps ${gap > 0 ? 'above' : 'below'} the mortgage constant.`;

  if (Math.abs(maxLtv - ltv) < 1e-10) {
    get('constraint').textContent = 'Both limits apply';
    get('reason').textContent = `At ${values.ltv} LTV, the loan meets the 1.25× coverage target exactly.`;
  } else if (maxLtv < ltv) {
    get('constraint').textContent = 'DSCR-constrained';
    get('reason').textContent = `At ${values.ltv} LTV, coverage falls short of 1.25×. The income supports about ${percent(maxLtv)} LTV at these loan terms.`;
  } else {
    get('constraint').textContent = 'LTV-constrained';
    get('reason').textContent = `The selected ${values.ltv} LTV limits the loan size. Income covers more than 1.25× the annual debt service.`;
  }
}

function linkRate() {
  manualRate = false;
  refreshResults();
}

function preset(name) {
  for (const [id, value] of Object.entries(presets[name])) get(id).value = value;
  linkRate();
}

function startCalculator() {
  for (const option of get('benchmark').options) {
    option.textContent += ' · ' + snapshot.series[option.value].latest.toFixed(2) + '%';
  }
  all('[data-preset]').forEach(el => el.addEventListener('click', () => preset(el.dataset.preset)));
  all('input[type="range"]').forEach(input => input.addEventListener('input', refreshResults));
  get('benchmark').addEventListener('change', linkRate);
  get('reset').addEventListener('click', () => preset('multi'));
  get('relink').addEventListener('click', linkRate);
  get('rate').addEventListener('input', () => {
    manualRate = true;
    refreshResults();
  });
  get('rate').addEventListener('keydown', event => {
    if (event.key === 'Enter') event.target.blur();
    if (event.key === 'Escape') linkRate();
  });
  get('rate').addEventListener('blur', event => {
    const field = event.target;
    if (field.value === '') return linkRate();
    if (!field.hasAttribute('aria-invalid')) field.value = field.valueAsNumber.toFixed(2);
    refreshResults();
  });
  preset('multi');
}

function setupTips() {
  const tip = get('tip');
  let active;
  function hide() {
    tip.hidden = true;
    active?.removeAttribute('aria-describedby');
    active = null;
  }
  function show(button) {
    hide();
    active = button;
    active.setAttribute('aria-describedby', 'tip');
    tip.textContent = button.dataset.tip;
    tip.hidden = false;
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2 - tip.offsetWidth / 2;
    tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x)) + 'px';
    tip.style.top = (rect.top < tip.offsetHeight + 12 ? rect.bottom + 6 : rect.top - tip.offsetHeight - 6) + 'px';
  }
  all('.info').forEach(button => {
    button.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-info"/></svg>';
    button.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(button); });
    button.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    button.addEventListener('focus', () => show(button));
    button.addEventListener('click', () => show(button));
    button.addEventListener('blur', hide);
  });
  document.addEventListener('pointerdown', e => { if (!active?.contains(e.target)) hide(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', hide, {passive: true});
  window.addEventListener('resize', hide);
}

function reportHeight() {
  const natural = Math.ceil(document.body.getBoundingClientRect().height);
  // A previously enlarged iframe imposes a floor on scrollHeight. Report the
  // natural content height when shrinking so the parent can remove blank space.
  if (window.parent !== window && document.documentElement.clientHeight > natural) {
    window.parent.postMessage({ type: 'bayAppraisersWidgetHeight', height: natural }, '*');
  } else {
    window.parent.postMessage({
      type: 'bayAppraisersWidgetHeight', height: document.documentElement.scrollHeight
    }, '*');
  }
}

async function init() {
  new ResizeObserver(reportHeight).observe(document.body);
  try {
    const embedded = get('preview-rates');
    if (embedded) {
      snapshot = JSON.parse(embedded.textContent);
    } else {
      if (location.protocol === 'file:') throw new Error('Requires HTTP');
      const response = await fetch('./data/rates.json', {cache: 'no-cache'});
      if (!response.ok) throw new Error('Rates unavailable');
      snapshot = await response.json();
    }
    createCards();
    const updated = new Date(snapshot.lastUpdated).toLocaleDateString('en-US', {
      year: 'numeric', month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles'
    });
    get('updated').textContent = 'Updated ' + updated;
    get('source').textContent = snapshot.isSample ? 'Sample data' : 'FRED data';
    get('source').classList.toggle('sample', snapshot.isSample);
    get('source').hidden = false;
  } catch {
    get('market').hidden = true;
    document.querySelector('.calculator').hidden = true;
    get('updated').textContent = 'Rates unavailable';
    get('error').hidden = false;
    get('error').textContent = location.protocol === 'file:'
      ? 'Open the standalone preview or serve this folder over HTTP as described in the README.'
      : 'Could not load the benchmark rates. Please reload the page to try again.';
    return;
  }

  startCalculator();
  setupTips();
  all('[data-years]').forEach(el => el.addEventListener('click', () => {
    years = Number(el.dataset.years);
    drawHistory();
  }));
  get('download').addEventListener('click', downloadHistory);
  createChart();
  drawHistory();
  reportHeight();
}

init();
