(function () {
  const content = document.getElementById('calendar-content');
  const labelEl = document.getElementById('cal-label');
  const todayBtn = document.getElementById('cal-today');
  const prevBtn = document.getElementById('cal-prev');
  const nextBtn = document.getElementById('cal-next');
  const viewBtns = Array.from(document.querySelectorAll('.cal-view-btn'));
  const byWorkerBtn = document.getElementById('cal-by-worker');

  const HOUR_HEIGHT = 56;
  const WEEKDAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  let state = { view: 'month', date: null, byWorker: false };
  let payload = null;

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function hourLabel(h) {
    const hourOfDay = h % 24;
    const period = hourOfDay < 12 ? 'a.m.' : 'p.m.';
    let hour12 = hourOfDay % 12;
    if (hour12 === 0) hour12 = 12;
    return `${hour12}:00 ${period}`;
  }

  function layoutDayAppointments(appointments) {
    const sorted = [...appointments].sort((a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes);
    const clusters = [];
    let current = [];
    let currentEnd = -Infinity;
    for (const appt of sorted) {
      if (current.length === 0 || appt.startMinutes < currentEnd) {
        current.push(appt);
        currentEnd = Math.max(currentEnd, appt.endMinutes);
      } else {
        clusters.push(current);
        current = [appt];
        currentEnd = appt.endMinutes;
      }
    }
    if (current.length) clusters.push(current);

    const result = [];
    for (const cluster of clusters) {
      const columnEnds = [];
      for (const appt of cluster) {
        let colIndex = columnEnds.findIndex((endTime) => endTime <= appt.startMinutes);
        if (colIndex === -1) {
          colIndex = columnEnds.length;
          columnEnds.push(appt.endMinutes);
        } else {
          columnEnds[colIndex] = appt.endMinutes;
        }
        result.push({ ...appt, col: colIndex, totalCols: 0 });
      }
      const totalCols = columnEnds.length;
      for (let i = result.length - cluster.length; i < result.length; i++) {
        result[i].totalCols = totalCols;
      }
    }
    return result;
  }

  function renderMonth(data) {
    const weekdaysHtml = WEEKDAY_NAMES.map((d) => `<span>${d}</span>`).join('');

    const cellsHtml = data.days.map((day) => {
      const visible = day.appointments.slice(0, 3);
      const overflow = day.appointments.length - visible.length;
      const chips = visible.map((a) => `
        <a class="cal-chip" href="/chats/${a.contactId}">
          <span class="cal-chip-time">${escapeHtml(a.timeLabel)}</span>
          <span class="cal-chip-title">${escapeHtml(a.title)}</span>
        </a>
      `).join('');
      const more = overflow > 0
        ? `<button type="button" class="cal-more" data-date="${day.date}">+${overflow} más</button>`
        : '';
      const classes = [
        'cal-month-cell',
        day.isToday ? 'is-today' : '',
        day.isCurrentPeriod ? '' : 'is-outside',
      ].filter(Boolean).join(' ');
      return `
        <div class="${classes}" data-date="${day.date}">
          <span class="cal-month-daynum">${day.dayNumber}</span>
          <div class="cal-month-appts">${chips}${more}</div>
        </div>
      `;
    }).join('');

    content.innerHTML = `
      <div class="cal-month-grid">
        <div class="cal-month-weekdays">${weekdaysHtml}</div>
        <div class="cal-month-days">${cellsHtml}</div>
      </div>
    `;

    content.querySelectorAll('.cal-month-cell').forEach((cell) => {
      cell.addEventListener('click', (e) => {
        if (e.target.closest('.cal-chip') || e.target.closest('.cal-more')) return;
        load('day', cell.dataset.date);
      });
    });
    content.querySelectorAll('.cal-more').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        load('day', btn.dataset.date);
      });
    });
  }

  function buildTimeGridHtml(startHour, endHour, columns, gridExtraClass) {
    const hourCount = endHour - startHour;
    const bodyHeight = hourCount * HOUR_HEIGHT;

    const axisHtml = [];
    for (let h = startHour; h <= endHour; h++) {
      axisHtml.push(`<div class="cal-time-axis-cell" style="top:${(h - startHour) * HOUR_HEIGHT}px">${hourLabel(h)}</div>`);
    }

    const colsHtml = columns.map((col) => {
      const laidOut = layoutDayAppointments(col.appointments);
      const linesHtml = [];
      for (let h = startHour; h <= endHour; h++) {
        linesHtml.push(`<div class="cal-hour-line" style="top:${(h - startHour) * HOUR_HEIGHT}px"></div>`);
      }
      const blocksHtml = laidOut.map((a) => {
        const top = (Math.max(a.startMinutes, startHour * 60) - startHour * 60) / 60 * HOUR_HEIGHT;
        const height = Math.max((a.endMinutes - a.startMinutes) / 60 * HOUR_HEIGHT, 22);
        const width = 100 / a.totalCols;
        const left = a.col * width;
        return `
          <a class="cal-block" href="/chats/${a.contactId}" style="top:${top}px;height:${height}px;left:${left}%;width:calc(${width}% - 4px)">
            <span class="cal-block-time">${escapeHtml(a.timeLabel)}</span>
            <span class="cal-block-title">${escapeHtml(a.title)}</span>
            ${a.contactName ? `<span class="cal-block-contact">${escapeHtml(a.contactName)}</span>` : ''}
          </a>
        `;
      }).join('');

      return `
        <div class="cal-time-col">
          ${col.headerHtml}
          <div class="cal-time-col-body" style="height:${bodyHeight}px">
            ${linesHtml.join('')}
            ${blocksHtml}
          </div>
        </div>
      `;
    }).join('');

    const gridClass = ['cal-time-grid', gridExtraClass].filter(Boolean).join(' ');
    return `
      <div class="${gridClass}">
        <div class="cal-time-axis" style="height:${bodyHeight}px">${axisHtml.join('')}</div>
        <div class="cal-time-columns">${colsHtml}</div>
      </div>
    `;
  }

  function renderTimeGrid(data) {
    const columns = data.days.map((day) => ({
      appointments: day.appointments,
      headerHtml: `
        <div class="cal-time-col-header${day.isToday ? ' is-today' : ''}">
          <span class="cal-time-col-weekday">${day.weekdayShort}</span>
          <span class="cal-time-col-daynum">${day.dayNumber}</span>
        </div>
      `,
    }));
    const gridExtra = data.view === 'day' ? 'cal-time-grid--day' : '';
    content.innerHTML = buildTimeGridHtml(data.startHour, data.endHour, columns, gridExtra);
  }

  function renderDayByWorker(data) {
    const day = data.days[0];
    const groups = new Map();
    for (const appt of day.appointments) {
      const key = appt.workerId || 'unassigned';
      if (!groups.has(key)) groups.set(key, { name: appt.workerName || 'Sin asignar', appointments: [] });
      groups.get(key).appointments.push(appt);
    }
    let entries = [...groups.values()];
    if (entries.length === 0) entries = [{ name: 'Sin citas agendadas', appointments: [] }];
    entries.sort((a, b) => a.name.localeCompare(b.name, 'es'));

    const columns = entries.map((group) => ({
      appointments: group.appointments,
      headerHtml: `
        <div class="cal-time-col-header cal-time-col-header--worker">
          <span class="cal-time-col-worker-name">${escapeHtml(group.name)}</span>
        </div>
      `,
    }));
    content.innerHTML = buildTimeGridHtml(data.startHour, data.endHour, columns, 'cal-time-grid--by-worker');
  }

  function render(data) {
    labelEl.textContent = data.label;
    viewBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.view === data.view));

    byWorkerBtn.hidden = data.view !== 'day';
    if (data.view !== 'day') state.byWorker = false;
    byWorkerBtn.classList.toggle('active', state.byWorker);

    if (data.view === 'month') renderMonth(data);
    else if (data.view === 'day' && state.byWorker) renderDayByWorker(data);
    else renderTimeGrid(data);
  }

  async function load(view, date) {
    const params = new URLSearchParams({ view });
    if (date) params.set('date', date);
    const res = await fetch(`/api/calendar?${params.toString()}`);
    if (!res.ok) return;
    payload = await res.json();
    state = { view: payload.view, date: payload.date, byWorker: state.byWorker };
    render(payload);
  }

  todayBtn.addEventListener('click', () => load(state.view, null));
  prevBtn.addEventListener('click', () => payload && load(state.view, payload.prevDate));
  nextBtn.addEventListener('click', () => payload && load(state.view, payload.nextDate));
  viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => load(btn.dataset.view, state.date));
  });
  byWorkerBtn.addEventListener('click', () => {
    state.byWorker = !state.byWorker;
    if (payload) render(payload);
  });

  const events = new EventSource('/api/events');
  events.addEventListener('appointment', () => load(state.view, state.date));

  load('month', null);
})();
