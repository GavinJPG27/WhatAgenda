// editor de horario semanal con varios rangos por dia, compartido por Horarios y Trabajadores
window.WeekEditor = (function () {
  const DAYS = [[1, 'Lunes'], [2, 'Martes'], [3, 'Miércoles'], [4, 'Jueves'], [5, 'Viernes'], [6, 'Sábado'], [7, 'Domingo']];
  const SHORT = { 1: 'Lun', 2: 'Mar', 3: 'Mié', 4: 'Jue', 5: 'Vie', 6: 'Sáb', 7: 'Dom' };
  const MAX_RANGES = 6;

  function rangesOf(entry) {
    if (!entry) return [];
    if (Array.isArray(entry.ranges)) return entry.ranges;
    if (entry.start && entry.end) return [{ start: entry.start, end: entry.end }];
    return [];
  }

  function rangeHtml(range) {
    return `
      <div class="week-range">
        <input type="time" class="week-start" value="${range.start}" step="900">
        <span class="week-sep">a</span>
        <input type="time" class="week-end" value="${range.end}" step="900">
        <button type="button" class="week-range-remove" title="Quitar rango" aria-label="Quitar rango">&times;</button>
      </div>`;
  }

  // propone el siguiente rango una hora despues del ultimo
  function nextRange(row) {
    const ends = Array.from(row.querySelectorAll('.week-end')).map((i) => i.value).filter(Boolean).sort();
    const last = ends[ends.length - 1] || '09:00';
    const [h, m] = last.split(':').map(Number);
    const start = Math.min(h + 1, 22);
    const pad = (n) => String(n).padStart(2, '0');
    return { start: `${pad(start)}:${pad(m)}`, end: `${pad(Math.min(start + 3, 23))}:${pad(m)}` };
  }

  function syncRow(row) {
    const open = row.querySelector('.week-open').checked;
    const count = row.querySelectorAll('.week-range').length;
    row.classList.toggle('is-closed', !open);
    row.querySelectorAll('.week-range-remove').forEach((b) => { b.hidden = count <= 1; });
    row.querySelector('.week-range-add').hidden = count >= MAX_RANGES;
  }

  function render(container, week) {
    container.innerHTML = DAYS.map(([day, label]) => {
      const entry = week && week[day];
      const ranges = rangesOf(entry);
      return `
        <div class="week-row" data-day="${day}">
          <label class="week-day"><input type="checkbox" class="week-open" ${entry && entry.open ? 'checked' : ''}> ${label}</label>
          <div class="week-ranges">
            ${(ranges.length ? ranges : [{ start: '09:00', end: '18:00' }]).map(rangeHtml).join('')}
            <button type="button" class="week-range-add">+ Agregar rango</button>
          </div>
          <span class="week-closed-label">Cerrado</span>
        </div>`;
    }).join('');

    container.querySelectorAll('.week-row').forEach((row) => {
      syncRow(row);
      row.querySelector('.week-open').addEventListener('change', () => syncRow(row));
      row.addEventListener('click', (e) => {
        if (e.target.closest('.week-range-add')) {
          e.target.closest('.week-range-add').insertAdjacentHTML('beforebegin', rangeHtml(nextRange(row)));
          syncRow(row);
        } else if (e.target.closest('.week-range-remove')) {
          e.target.closest('.week-range').remove();
          syncRow(row);
        }
      });
    });
  }

  function read(container) {
    const week = {};
    container.querySelectorAll('.week-row').forEach((row) => {
      week[row.dataset.day] = {
        open: row.querySelector('.week-open').checked,
        ranges: Array.from(row.querySelectorAll('.week-range')).map((r) => ({
          start: r.querySelector('.week-start').value,
          end: r.querySelector('.week-end').value,
        })),
      };
    });
    return week;
  }

  // resumen corto, ej. "Lun-Vie 10:00-13:00, 15:00-19:00 · Sáb 09:00-14:00"
  function summary(week) {
    if (!week) return '';
    const groups = [];
    DAYS.forEach(([day]) => {
      const entry = week[day];
      if (!entry || !entry.open) return;
      const text = rangesOf(entry).map((r) => `${r.start}-${r.end}`).join(', ');
      const last = groups[groups.length - 1];
      if (last && last.text === text && last.to === day - 1) last.to = day;
      else groups.push({ from: day, to: day, text });
    });
    if (groups.length === 0) return 'Sin días de trabajo';
    return groups.map((g) => `${SHORT[g.from]}${g.to !== g.from ? `-${SHORT[g.to]}` : ''} ${g.text}`).join(' · ');
  }

  return { render, read, summary };
})();
