// editor de horario semanal (lunes a domingo) compartido por Horarios y Trabajadores
window.WeekEditor = (function () {
  const DAYS = [[1, 'Lunes'], [2, 'Martes'], [3, 'Miércoles'], [4, 'Jueves'], [5, 'Viernes'], [6, 'Sábado'], [7, 'Domingo']];
  const SHORT = { 1: 'Lun', 2: 'Mar', 3: 'Mié', 4: 'Jue', 5: 'Vie', 6: 'Sáb', 7: 'Dom' };

  function syncRow(row) {
    row.classList.toggle('is-closed', !row.querySelector('.week-open').checked);
  }

  function render(container, week) {
    container.innerHTML = DAYS.map(([day, label]) => {
      const entry = (week && week[day]) || { open: false, start: '09:00', end: '18:00' };
      return `
        <div class="week-row" data-day="${day}">
          <label class="week-day"><input type="checkbox" class="week-open" ${entry.open ? 'checked' : ''}> ${label}</label>
          <input type="time" class="week-start" value="${entry.start}" step="900">
          <span class="week-sep">a</span>
          <input type="time" class="week-end" value="${entry.end}" step="900">
          <span class="week-closed-label">Cerrado</span>
        </div>`;
    }).join('');
    container.querySelectorAll('.week-row').forEach((row) => {
      syncRow(row);
      row.querySelector('.week-open').addEventListener('change', () => syncRow(row));
    });
  }

  function read(container) {
    const week = {};
    container.querySelectorAll('.week-row').forEach((row) => {
      week[row.dataset.day] = {
        open: row.querySelector('.week-open').checked,
        start: row.querySelector('.week-start').value,
        end: row.querySelector('.week-end').value,
      };
    });
    return week;
  }

  // resumen corto, ej. "Lun-Vie 09:00-18:00 · Sáb 09:00-14:00"
  function summary(week) {
    if (!week) return '';
    const groups = [];
    DAYS.forEach(([day]) => {
      const e = week[day];
      if (!e || !e.open) return;
      const range = `${e.start}-${e.end}`;
      const last = groups[groups.length - 1];
      if (last && last.range === range && last.to === day - 1) last.to = day;
      else groups.push({ from: day, to: day, range });
    });
    if (groups.length === 0) return 'Sin días de trabajo';
    return groups.map((g) => `${SHORT[g.from]}${g.to !== g.from ? `-${SHORT[g.to]}` : ''} ${g.range}`).join(' · ');
  }

  return { render, read, summary };
})();
