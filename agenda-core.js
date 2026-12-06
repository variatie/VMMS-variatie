(() => {
  'use strict';
  const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
  const eventIdPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$(?![\s\S])/;
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const categories = new Set(['private', 'voyage', 'other']);
  const amsterdamFormat = new Intl.DateTimeFormat('nl-NL', {
    timeZone:'Europe/Amsterdam', calendar:'gregory', numberingSystem:'latn', year:'numeric', month:'2-digit', day:'2-digit'
  });

  // UTC is used only for civil-date arithmetic, not as the timezone of the events.
  function utcDate(year, month, day) {
    const value = new Date(0);
    value.setUTCFullYear(year, month-1, day);
    return value;
  }
  function parseDate(value) {
    if (typeof value !== 'string' || value.length !== 10) return null;
    const match = datePattern.exec(value);
    if (!match) return null;
    const year = +match[1], month = +match[2], day = +match[3];
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const check = utcDate(year,month,day);
    if (check.getUTCFullYear() !== year || check.getUTCMonth()+1 !== month || check.getUTCDate() !== day) return null;
    return check;
  }
  function formatDate(value) {
    const year = value.getUTCFullYear();
    if (!Number.isInteger(year) || year < 1 || year > 9999) return null;
    return String(year).padStart(4,'0') + '-' + String(value.getUTCMonth()+1).padStart(2,'0') + '-' + String(value.getUTCDate()).padStart(2,'0');
  }
  function isDate(value) {
    return parseDate(value) !== null;
  }
  function today(now = Date.now()) {
    const instant = new Date(now);
    if (!Number.isFinite(instant.getTime())) return null;
    const parts = Object.fromEntries(amsterdamFormat.formatToParts(instant).map(({type,value}) => [type,value]));
    const candidate = parts.year.padStart(4,'0') + '-' + parts.month + '-' + parts.day;
    return isDate(candidate) ? candidate : null;
  }
  function addDays(date, delta) {
    const value = parseDate(date);
    if (!value || !Number.isSafeInteger(delta)) return null;
    value.setUTCDate(value.getUTCDate() + delta);
    return formatDate(value);
  }
  function shiftMonth(date, delta) {
    const value = parseDate(date);
    if (!value || !Number.isSafeInteger(delta)) return null;
    value.setUTCMonth(value.getUTCMonth() + delta, 1);
    return formatDate(value);
  }
  function monthGrid(date) {
    const first = shiftMonth(date, 0);
    if (!first) return [];
    const day = parseDate(first).getUTCDay();
    const offset = (day + 6) % 7;
    const cells = [];
    for (let i=0; i<42; i++) {
      const current = addDays(first, i - offset);
      if (current) cells.push({date:current, inMonth:current.slice(0,7) === first.slice(0,7)});
    }
    return cells;
  }
  function normalizeEvent(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const {id, title, date, category, endDate = '', time = '', note = ''} = raw;
    if (typeof id !== 'string' || !eventIdPattern.test(id) || id.length > 96 ||
        typeof title !== 'string' || !isDate(date) || !categories.has(category)) return null;
    const cleanTitle = title.trim();
    const cleanEnd = endDate ?? '';
    const cleanTime = time ?? '';
    const cleanNote = note ?? '';
    if (!cleanTitle || cleanTitle.length > 160 || /[\u0000-\u001f\u007f]/.test(cleanTitle) ||
        (cleanEnd !== '' && (!isDate(cleanEnd) || cleanEnd < date)) ||
        (cleanTime !== '' && (typeof cleanTime !== 'string' || cleanTime.length !== 5 || !timePattern.test(cleanTime))) ||
        typeof cleanNote !== 'string' || cleanNote.length > 2000) return null;
    return {id,title:cleanTitle,date,endDate:cleanEnd,category,time:cleanTime,note:cleanNote.trim()};
  }
  function eventsInRange(events, start, end) {
    if (!Array.isArray(events) || !isDate(start) || !isDate(end) || start > end) return [];
    return events.filter(event => {
      if (!event || !isDate(event.date)) return false;
      const last = event.endDate || event.date;
      return isDate(last) && last >= event.date && event.date <= end && last >= start;
    }).sort((a,b) => a.date.localeCompare(b.date) || (typeof a.time === 'string'?a.time:'').localeCompare(typeof b.time === 'string'?b.time:''));
  }
  window.VMMS_AGENDA_CORE = Object.freeze({isDate,today,addDays,shiftMonth,monthGrid,normalizeEvent,eventsInRange});
})();
