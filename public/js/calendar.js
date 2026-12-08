(function () {
  const content = document.getElementById('calendar-content');
  const labelEl = document.getElementById('cal-label');
  const todayBtn = document.getElementById('cal-today');
  const prevBtn = document.getElementById('cal-prev');
  const nextBtn = document.getElementById('cal-next');
  const viewBtns = Array.from(document.querySelectorAll('.cal-view-btn'));
  const byWorkerBtn = document.getElementById('cal-by-worker');

  const newApptBtn = document.getElementById('cal-new-appt');
  const newApptModal = document.getElementById('new-appt-modal');
  const newApptForm = document.getElementById('new-appt-form');
  const newApptName = document.getElementById('new-appt-name');
  const newApptContactOptions = document.getElementById('new-appt-contact-options');
  const newApptWorker = document.getElementById('new-appt-worker');
  const newApptDate = document.getElementById('new-appt-date');
  const newApptTime = document.getElementById('new-appt-time');
  const newApptDuration = document.getElementById('new-appt-duration');
  const newApptTitle = document.getElementById('new-appt-title');
  const newApptNotes = document.getElementById('new-appt-notes');
  const newApptError = document.getElementById('new-appt-error');
  const newApptCatalogPicker = document.getElementById('new-appt-catalog-picker');
  const newApptCatalogTotal = document.getElementById('new-appt-catalog-total');
  const newApptCatalogTotalValue = document.getElementById('new-appt-catalog-total-value');

  const apptModal = document.getElementById('appt-modal');
  const apptModalBody = document.getElementById('appt-modal-body');
  const apptModalChatLink = document.getElementById('appt-modal-chat-link');
  const apptModalCancelBtn = document.getElementById('appt-modal-cancel-btn');
  const apptModalFooter = document.getElementById('appt-modal-footer');
  const apptModalRescheduleBtn = document.getElementById('appt-modal-reschedule-btn');
  const apptModalCompletedBtn = document.getElementById('appt-modal-completed-btn');
  const apptModalNoShowBtn = document.getElementById('appt-modal-noshow-btn');
  const rescheduleForm = document.getElementById('reschedule-form');
  const rescheduleDate = document.getElementById('reschedule-date');
  const rescheduleTime = document.getElementById('reschedule-time');
  const rescheduleWorker = document.getElementById('reschedule-worker');
  const rescheduleError = document.getElementById('reschedule-error');
  const rescheduleCancel = document.getElementById('reschedule-cancel');

  const HOUR_HEIGHT = 56;
  const WEEKDAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const STATUS_LABELS = { confirmed: 'Confirmada', cancelled: 'Cancelada', completed: 'Completada', no_show: 'No se presentó' };

  // en pantallas angostas arranca en vista de dia
  let state = { view: window.matchMedia('(max-width: 760px)').matches ? 'day' : 'month', date: null, byWorker: false };
  let payload = null;
  let activePopover = null;
  let contactLookup = new Map();
  let currentAppt = null;

  // envia una cita; si esta fuera de horario pregunta y reintenta con force
  async function postAppointment(url, body) {
    let res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.canForce && confirm(`${data.error}\n\n¿Agendar de todos modos?`)) {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, force: true }) });
      data = await res.json().catch(() => ({}));
    }
    return { ok: res.ok, data };
  }

  function notifiedNote(data) {
    if (data.notified) return;
    alert('La cita se guardó, pero no se pudo avisar al cliente por WhatsApp (contacto sin WhatsApp o WhatsApp desconectado).');
  }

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
        <button type="button" class="cal-chip is-${a.status}" data-appt-id="${a.id}">
          <span class="cal-chip-time">${a.clientConfirmed ? '✓ ' : ''}${escapeHtml(a.timeLabel)}</span>
          <span class="cal-chip-title">${escapeHtml(a.title)}</span>
        </button>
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
    bindApptTriggers();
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
          <button type="button" class="cal-block is-${a.status}" data-appt-id="${a.id}" style="top:${top}px;height:${height}px;left:${left}%;width:calc(${width}% - 4px)">
            <span class="cal-block-time">${a.clientConfirmed ? '✓ ' : ''}${escapeHtml(a.timeLabel)}</span>
            <span class="cal-block-title">${escapeHtml(a.title)}</span>
            ${a.contactName ? `<span class="cal-block-contact">${escapeHtml(a.contactName)}</span>` : ''}
          </button>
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
    bindApptTriggers();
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
    bindApptTriggers();
  }

  function bindApptTriggers() {
    content.querySelectorAll('.cal-chip, .cal-block').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        openAppointmentMenu(el, el.dataset.apptId);
      });
    });
  }

  function closeAppointmentMenu() {
    if (activePopover) {
      activePopover.remove();
      activePopover = null;
    }
    document.removeEventListener('click', onDocClickCloseMenu);
  }

  function onDocClickCloseMenu(e) {
    if (activePopover && !activePopover.contains(e.target)) closeAppointmentMenu();
  }

  function openAppointmentMenu(triggerEl, appointmentId) {
    closeAppointmentMenu();

    const menu = document.createElement('div');
    menu.className = 'cal-popover';
    const appt = findAppt(appointmentId);
    const isConfirmed = !appt || appt.status === 'confirmed';
    menu.innerHTML = `
      <button type="button" data-action="view">Ver detalles</button>
      ${isConfirmed ? '<button type="button" class="danger" data-action="cancel">Cancelar cita</button>' : ''}
    `;
    document.body.appendChild(menu);

    const rect = triggerEl.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    let top = rect.bottom + 4;
    let left = rect.left;
    if (left + menuRect.width > window.innerWidth - 8) left = window.innerWidth - menuRect.width - 8;
    if (top + menuRect.height > window.innerHeight - 8) top = rect.top - menuRect.height - 4;
    menu.style.top = `${Math.max(8, top)}px`;
    menu.style.left = `${Math.max(8, left)}px`;

    menu.querySelector('[data-action="view"]').addEventListener('click', () => {
      closeAppointmentMenu();
      openDetailModal(appointmentId);
    });
    menu.querySelector('[data-action="cancel"]')?.addEventListener('click', () => {
      closeAppointmentMenu();
      quickCancel(appointmentId);
    });

    activePopover = menu;
    setTimeout(() => document.addEventListener('click', onDocClickCloseMenu), 0);
  }

  function findAppt(id) {
    if (!payload) return null;
    for (const day of payload.days) {
      const found = day.appointments.find((a) => String(a.id) === String(id));
      if (found) return found;
    }
    return null;
  }

  async function cancelAppointment(id) {
    if (!confirm('¿Cancelar esta cita? Se le avisará al cliente por WhatsApp.')) return false;
    const res = await fetch(`/api/appointments/${id}/cancel`, { method: 'POST' });
    if (!res.ok) {
      alert('No se pudo cancelar la cita');
      return false;
    }
    if (payload) load(state.view, state.date);
    return true;
  }

  async function quickCancel(id) {
    await cancelAppointment(id);
  }

  function showModal(modal) {
    modal.hidden = false;
  }

  function closeModal(modal) {
    modal.hidden = true;
  }

  async function openDetailModal(id) {
    const res = await fetch(`/api/appointments/${id}`);
    if (!res.ok) {
      alert('No se pudo cargar la cita');
      return;
    }
    const appt = await res.json();
    renderDetailModal(appt);
    showModal(apptModal);
  }

  function renderDetailModal(appt) {
    const start = new Date(appt.scheduled_at);
    const fields = [
      ['Servicio', appt.title || 'Cita'],
      ['Cliente', appt.display_name || appt.phone_number || '—'],
      ['Teléfono', appt.phone_number || '—'],
      ['Trabajador', appt.worker_name || 'Sin asignar'],
      ['Fecha y hora', start.toLocaleString('es-MX', { timeZone: window.BUSINESS_TZ, dateStyle: 'full', timeStyle: 'short' })],
      ['Duración', `${appt.duration_minutes} min`],
      ['Notas', appt.notes || '—'],
    ];
    if (appt.status === 'confirmed') {
      let attendance = 'Sin solicitar todavía';
      if (appt.client_confirmed_at) attendance = '✓ Confirmada por el cliente';
      else if (appt.confirmation_requested_at) attendance = 'Se le pidió confirmar; sin respuesta';
      fields.push(['Asistencia', attendance]);
    }
    const rewards = appt.rewards || [];
    const discountPercent = rewards.reduce((max, r) => Math.max(max, r.percent), 0);
    rewards.forEach((r) => fields.push(['Premio', `🎁 ${r.label}${r.used ? ' (usado)' : ''}`]));
    const items = appt.items || [];
    const itemsSubtotal = items.reduce((sum, item) => sum + Number(item.price) * item.quantity, 0);
    const itemsTotal = itemsSubtotal * (1 - discountPercent / 100);
    const itemsHtml = items.length > 0 ? `
      <div class="detail-field">
        <span class="detail-field-label">Productos y servicios</span>
        <div class="detail-items">
          ${items.map((item) => `
            <div class="detail-item-row">
              <span class="detail-item-name">${escapeHtml(item.name)}${item.quantity > 1 ? ` x${item.quantity}` : ''}</span>
              <span class="detail-item-price">$${(Number(item.price) * item.quantity).toFixed(2)}</span>
            </div>
          `).join('')}
          ${discountPercent > 0 ? `
            <div class="detail-item-row">
              <span class="detail-item-name">Descuento (${discountPercent}%)</span>
              <span class="detail-item-price">-$${(itemsSubtotal - itemsTotal).toFixed(2)}</span>
            </div>` : ''}
          <div class="detail-items-total">
            <span>Total estimado</span>
            <span>$${itemsTotal.toFixed(2)}</span>
          </div>
        </div>
      </div>
    ` : '';
    apptModalBody.innerHTML = `
      <span class="detail-status detail-status-${appt.status}">${escapeHtml(STATUS_LABELS[appt.status] || appt.status)}</span>
      ${fields.map(([label, value]) => `
        <div class="detail-field">
          <span class="detail-field-label">${escapeHtml(label)}</span>
          <span class="detail-field-value">${escapeHtml(String(value))}</span>
        </div>
      `).join('')}
      ${itemsHtml}
    `;
    currentAppt = appt;
    const isConfirmed = appt.status === 'confirmed';
    const hasStarted = start <= new Date();
    apptModalChatLink.href = `/chats/${appt.contact_id}`;
    apptModalChatLink.hidden = String(appt.jid || '').startsWith('manual:');
    apptModalCancelBtn.hidden = !isConfirmed;
    apptModalRescheduleBtn.hidden = !isConfirmed;
    apptModalCompletedBtn.hidden = !isConfirmed || !hasStarted;
    apptModalNoShowBtn.hidden = !isConfirmed || !hasStarted;
    rescheduleForm.hidden = true;
    apptModalFooter.hidden = false;
  }

  apptModalCancelBtn.addEventListener('click', async () => {
    if (await cancelAppointment(currentAppt.id)) closeModal(apptModal);
  });

  async function setAppointmentStatus(status) {
    const res = await fetch(`/api/appointments/${currentAppt.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.error || 'No se pudo actualizar la cita');
      return;
    }
    closeModal(apptModal);
    if (payload) load(state.view, state.date);
  }

  apptModalCompletedBtn.addEventListener('click', () => setAppointmentStatus('completed'));
  apptModalNoShowBtn.addEventListener('click', () => setAppointmentStatus('no_show'));

  function localDateParts(isoDate) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: window.BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(isoDate)).reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
    return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
  }

  apptModalRescheduleBtn.addEventListener('click', async () => {
    const { date, time } = localDateParts(currentAppt.scheduled_at);
    rescheduleDate.value = date;
    rescheduleTime.value = time;
    rescheduleError.hidden = true;

    const res = await fetch('/api/workers');
    const workers = res.ok ? await res.json() : [];
    rescheduleWorker.innerHTML = '<option value="">Sin asignar</option>' + workers
      .filter((w) => w.active || w.id === currentAppt.worker_id)
      .map((w) => `<option value="${w.id}" ${w.id === currentAppt.worker_id ? 'selected' : ''}>${escapeHtml(w.name)}</option>`)
      .join('');

    rescheduleForm.hidden = false;
    apptModalFooter.hidden = true;
    rescheduleDate.focus();
  });

  rescheduleCancel.addEventListener('click', () => {
    rescheduleForm.hidden = true;
    apptModalFooter.hidden = false;
  });

  rescheduleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    rescheduleError.hidden = true;
    const button = rescheduleForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const { ok, data } = await postAppointment(`/api/appointments/${currentAppt.id}/reschedule`, {
        scheduledAt: `${rescheduleDate.value}T${rescheduleTime.value}:00`,
        workerId: rescheduleWorker.value ? Number(rescheduleWorker.value) : null,
      });
      if (!ok) {
        rescheduleError.textContent = data.error || 'No se pudo reagendar la cita.';
        rescheduleError.hidden = false;
        return;
      }
      closeModal(apptModal);
      if (payload) load(state.view, state.date);
      notifiedNote(data);
    } finally {
      button.disabled = false;
    }
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.closest('.modal-overlay')));
  });
  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal(overlay);
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.modal-overlay:not([hidden])').forEach(closeModal);
    closeAppointmentMenu();
  });

  function updateCatalogTotal() {
    const checked = Array.from(newApptCatalogPicker.querySelectorAll('input:checked'));
    const total = checked.reduce((sum, input) => sum + Number(input.dataset.price), 0);
    const durationSum = checked.reduce((sum, input) => sum + Number(input.dataset.duration || 0), 0);

    newApptCatalogTotal.hidden = checked.length === 0;
    newApptCatalogTotalValue.textContent = `$${total.toFixed(2)}`;
    if (durationSum > 0) newApptDuration.value = durationSum;
  }

  newApptCatalogPicker.addEventListener('change', updateCatalogTotal);

  async function openNewApptModal() {
    newApptError.hidden = true;
    newApptForm.reset();
    newApptDuration.value = 30;
    newApptDate.value = state.date || new Date().toISOString().slice(0, 10);
    contactLookup = new Map();
    newApptCatalogTotal.hidden = true;

    const [contactsRes, workersRes, catalogRes] = await Promise.all([
      fetch('/api/chats'),
      fetch('/api/workers'),
      fetch('/api/catalog'),
    ]);
    const contacts = contactsRes.ok ? await contactsRes.json() : [];
    const workers = workersRes.ok ? await workersRes.json() : [];
    const catalog = catalogRes.ok ? await catalogRes.json() : [];

    newApptContactOptions.innerHTML = contacts.map((c) => {
      const label = c.display_name || c.phone_number || c.jid;
      const optionText = label + (c.phone_number ? ' — ' + c.phone_number : '');
      contactLookup.set(optionText, c.id);
      return `<option value="${escapeHtml(optionText)}"></option>`;
    }).join('');

    newApptWorker.innerHTML = '<option value="">Sin asignar</option>' + workers
      .filter((w) => w.active)
      .map((w) => `<option value="${w.id}">${escapeHtml(w.name)}</option>`)
      .join('');

    const activeCatalog = catalog.filter((c) => c.active);
    newApptCatalogPicker.innerHTML = activeCatalog.length === 0
      ? '<span class="catalog-picker-empty">No hay productos ni servicios registrados.</span>'
      : activeCatalog.map((c) => `
        <label class="catalog-picker-item">
          <input type="checkbox" value="${c.id}" data-price="${Number(c.price)}" data-duration="${c.duration_minutes || 0}">
          <span class="catalog-picker-item-name">${escapeHtml(c.name)}</span>
          <span class="catalog-picker-item-price">$${Number(c.price).toFixed(2)}</span>
        </label>
      `).join('');

    showModal(newApptModal);
  }

  newApptBtn.addEventListener('click', openNewApptModal);

  newApptForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    newApptError.hidden = true;

    const typedValue = newApptName.value.trim();
    const matchedContactId = contactLookup.get(typedValue) || null;
    const name = matchedContactId ? '' : typedValue;

    if (!matchedContactId && !name) {
      newApptError.textContent = 'Escribe el nombre de quien agenda.';
      newApptError.hidden = false;
      return;
    }

    const itemIds = Array.from(newApptCatalogPicker.querySelectorAll('input:checked')).map((input) => Number(input.value));

    const scheduledAt = `${newApptDate.value}T${newApptTime.value}:00`;
    const submitBtn = newApptForm.querySelector('[type="submit"]');
    submitBtn.disabled = true;
    try {
      const { ok, data } = await postAppointment('/api/appointments', {
        contactId: matchedContactId,
        contactName: matchedContactId ? undefined : name,
        workerId: newApptWorker.value ? Number(newApptWorker.value) : null,
        title: newApptTitle.value.trim(),
        scheduledAt,
        durationMinutes: Number(newApptDuration.value) || 30,
        notes: newApptNotes.value.trim(),
        itemIds,
      });
      if (!ok) {
        newApptError.textContent = data.error || 'No se pudo agendar la cita.';
        newApptError.hidden = false;
        return;
      }
      closeModal(newApptModal);
      if (payload) load(state.view, state.date);
      if (matchedContactId) notifiedNote(data);
    } finally {
      submitBtn.disabled = false;
    }
  });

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

  const events = window.appEvents;
  events.addEventListener('appointment', () => load(state.view, state.date));

  load(state.view, null);
})();
