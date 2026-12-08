(function () {
  const fromInput = document.getElementById('range-from');
  const toInput = document.getElementById('range-to');
  const presetBtns = Array.from(document.querySelectorAll('#range-presets .cal-view-btn'));
  const kpiRow = document.getElementById('kpi-row');
  const tooltip = document.getElementById('chart-tooltip');

  const STATUS_ROWS = [['completed', 'Completadas'], ['confirmed', 'Confirmadas (por venir)'], ['no_show', 'No asistió'], ['cancelled', 'Canceladas']];
  const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
  const integer = new Intl.NumberFormat('es-MX');
  const percent = new Intl.NumberFormat('es-MX', { style: 'percent', maximumFractionDigits: 0 });

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  function isoLocal(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function dayLabel(iso, opts) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('es-MX', opts);
  }

  // --- filtros ---
  function setRange(from, to) {
    fromInput.value = isoLocal(from);
    toInput.value = isoLocal(to);
  }

  function applyPreset(btn) {
    const today = new Date();
    if (btn.dataset.days) {
      const from = new Date(today);
      from.setDate(from.getDate() - Number(btn.dataset.days) + 1);
      setRange(from, today);
    } else if (btn.dataset.preset === 'month') {
      setRange(new Date(today.getFullYear(), today.getMonth(), 1), new Date(today.getFullYear(), today.getMonth() + 1, 0));
    } else {
      setRange(new Date(today.getFullYear(), today.getMonth() - 1, 1), new Date(today.getFullYear(), today.getMonth(), 0));
    }
    presetBtns.forEach((b) => b.classList.toggle('active', b === btn));
    load();
  }

  presetBtns.forEach((btn) => btn.addEventListener('click', () => applyPreset(btn)));
  [fromInput, toInput].forEach((input) => input.addEventListener('change', () => {
    presetBtns.forEach((b) => b.classList.remove('active'));
    if (fromInput.value && toInput.value) load();
  }));

  // --- tooltip ---
  function showTooltip(target, html) {
    tooltip.innerHTML = html;
    tooltip.hidden = false;
    const rect = target.getBoundingClientRect();
    const tipRect = tooltip.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8));
    let top = rect.top - tipRect.height - 8;
    if (top < 8) top = rect.bottom + 8;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function bindTooltips(container) {
    container.querySelectorAll('[data-tip]').forEach((el) => {
      el.addEventListener('mouseenter', () => showTooltip(el, el.dataset.tip));
      el.addEventListener('mouseleave', () => { tooltip.hidden = true; });
      el.addEventListener('focus', () => showTooltip(el, el.dataset.tip));
      el.addEventListener('blur', () => { tooltip.hidden = true; });
    });
  }

  // --- cifras ---
  function renderKpis(m) {
    const tiles = [
      ['Citas', integer.format(m.active), 'sin contar canceladas'],
      ['Completadas', integer.format(m.byStatus.completed), ''],
      ['Ingresos', money.format(m.revenue), 'de citas completadas'],
      ['Por cobrar', money.format(m.expectedRevenue), 'citas confirmadas'],
      ['Faltas', percent.format(m.noShowRate), 'de las citas que ya pasaron'],
      ['Agendadas por el bot', percent.format(m.botShare), `${integer.format(m.byCreator.ai)} de ${integer.format(m.active)}`],
      ['Clientes nuevos', integer.format(m.newClients), 'escribieron por primera vez'],
      ['Premios entregados', integer.format(m.rewardsIssued), 'lealtad y referidos'],
    ];
    kpiRow.innerHTML = tiles.map(([label, value, note]) => `
      <div class="kpi-tile">
        <span class="kpi-label">${escapeHtml(label)}</span>
        <span class="kpi-value">${escapeHtml(value)}</span>
        ${note ? `<span class="kpi-note">${escapeHtml(note)}</span>` : ''}
      </div>`).join('');
  }

  function niceMax(value) {
    if (value <= 4) return 4;
    const magnitude = 10 ** Math.floor(Math.log10(value));
    const step = [1, 2, 2.5, 5, 10].map((s) => s * magnitude).find((s) => value / s <= 4);
    return Math.ceil(value / step) * step;
  }

  function renderColumns(m) {
    const container = document.getElementById('chart-days');
    const data = m.byDay;
    const max = Math.max(...data.map((d) => d.count), 0);
    if (max === 0) {
      container.innerHTML = '<p class="chart-empty">No hay citas en este periodo.</p>';
      document.getElementById('table-days').innerHTML = '';
      return;
    }
    const top = niceMax(max);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(top * f));
    const peak = data.reduce((best, d) => (d.count > best.count ? d : best), data[0]);
    const labelEvery = Math.ceil(data.length / 10);

    container.innerHTML = `
      <div class="column-axis">${ticks.slice().reverse().map((t) => `<span>${integer.format(t)}</span>`).join('')}</div>
      <div class="column-plot">
        <div class="column-bars">
          ${ticks.map((t) => `<div class="column-grid" style="bottom:${(t / top) * 100}%"></div>`).join('')}
          ${data.map((d) => `
            <div class="column-slot" tabindex="0" data-tip="<strong>${escapeHtml(dayLabel(d.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</strong><br>${d.count} ${d.count === 1 ? 'cita' : 'citas'}">
              <div class="column-bar" style="height:${(d.count / top) * 100}%">
                ${d === peak ? `<span class="column-peak">${d.count}</span>` : ''}
              </div>
            </div>`).join('')}
        </div>
        <div class="column-labels">
          ${data.map((d, i) => `<span>${i % labelEvery === 0 ? escapeHtml(dayLabel(d.date, { day: 'numeric', month: 'short' })) : ''}</span>`).join('')}
        </div>
      </div>`;
    bindTooltips(container);

    document.getElementById('table-days').innerHTML = `
      <table><thead><tr><th>Día</th><th>Citas</th></tr></thead><tbody>
        ${data.map((d) => `<tr><td>${escapeHtml(dayLabel(d.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</td><td>${d.count}</td></tr>`).join('')}
      </tbody></table>`;
  }

  // barras horizontales ordenadas, un solo color, valor en la punta
  function renderBarList(containerId, rows, emptyText, tipFor) {
    const container = document.getElementById(containerId);
    const max = Math.max(...rows.map((r) => r.value), 0);
    if (rows.length === 0 || max === 0) {
      container.innerHTML = `<p class="chart-empty">${escapeHtml(emptyText)}</p>`;
      return;
    }
    container.innerHTML = rows.map((r) => `
      <div class="bar-row" tabindex="0" data-tip="${escapeHtml(tipFor(r))}">
        <span class="bar-name">${escapeHtml(r.name)}</span>
        <div class="bar-track">
          <div class="bar-fill" style="width:${Math.max((r.value / max) * 100, r.value > 0 ? 1.5 : 0)}%"></div>
          <span class="bar-value">${escapeHtml(r.label)}</span>
        </div>
      </div>`).join('');
    bindTooltips(container);
  }

  function render(m) {
    renderKpis(m);
    renderColumns(m);
    const total = m.total || 1;
    renderBarList('chart-status',
      STATUS_ROWS.map(([key, name]) => ({ name, value: m.byStatus[key] || 0, label: integer.format(m.byStatus[key] || 0) })),
      'No hay citas en este periodo.',
      (r) => `<strong>${escapeHtml(r.name)}</strong><br>${r.value} citas · ${percent.format(r.value / total)} del total`);
    renderBarList('chart-workers',
      m.byWorker.map((w) => ({ name: w.name, value: w.count, label: integer.format(w.count) })),
      'No hay citas en este periodo.',
      (r) => `<strong>${escapeHtml(r.name)}</strong><br>${r.value} citas`);
    renderBarList('chart-services',
      m.topServices.map((s) => ({ name: s.name, value: s.count, label: integer.format(s.count), total: s.total })),
      'Todavía no hay productos o servicios en las citas de este periodo.',
      (r) => `<strong>${escapeHtml(r.name)}</strong><br>${r.value} ${r.value === 1 ? 'vez' : 'veces'} · ${money.format(r.total)}`);
  }

  async function load() {
    const params = new URLSearchParams({ from: fromInput.value, to: toInput.value });
    const res = await fetch(`/api/metrics?${params}`);
    if (!res.ok) {
      kpiRow.innerHTML = '<p class="chart-empty">No se pudieron cargar las métricas.</p>';
      return;
    }
    render(await res.json());
  }

  applyPreset(presetBtns[1]);
})();
