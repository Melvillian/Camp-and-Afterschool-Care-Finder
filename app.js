// ===== State =====
let activeCategory = document.body.dataset.category || 'camp';
let allPrograms = [];
let lastFiltered = [];
let currentView = 'list';
let mapInstance = null;
// The month the calendar opens on; init() sets it from the data (CampLib.calendarStart).
let calendarState = { year: new Date().getFullYear(), month: new Date().getMonth() };
let currentProgram = null;

/** Ordered list of program `uid` values selected for CSV export */
let exportSelectionOrder = [];

const TODAY = new Date().toISOString().slice(0, 10);

function isPast(p) {
  return CampLib.isPast(p, TODAY);
}

// uid -> 'current' | 'lastSeason' | 'hidden', computed once in init()
let visibility = new Map();

// Org lookup keyed by orgId, populated synchronously from data.js ORGANIZATIONS
const orgMap = new Map(
  (typeof ORGANIZATIONS !== 'undefined' ? ORGANIZATIONS : []).map(o => [o.orgId, o])
);

let activeFilters = {
  search: '',
  type: '',
  grades: '',
  city: '',
  subject: '',
  week: '',
  maxCost: '',
  scholarship: '',
  county: '',
  date: '',
  showOlder: false
};

// ===== DOM References =====
const searchInput = document.getElementById('searchInput');
const filterType = document.getElementById('filterType');
const filterGrades = document.getElementById('filterGrades');
const filterCity = document.getElementById('filterCity');
const filterSubject = document.getElementById('filterSubject');
const filterWeek = document.getElementById('filterWeek');
const filterMaxCost = document.getElementById('filterMaxCost');
const filterScholarship = document.getElementById('filterScholarship');
const filterCounty = document.getElementById('filterCounty');
// Camps page only. Once some organizations have posted the newest season, the list shows only that
// season by default and this checkbox brings back the older listings that have nothing newer yet.
const filterShowOlder = document.getElementById('filterShowOlder');
let newestSeason = null;
let seasonMixed = false;
let lastSeasonNoticeYear = null;
const filterDate = document.getElementById('filterDate');

const labelType = document.getElementById('labelType');
const labelGrades = document.getElementById('labelGrades');
const labelCity = document.getElementById('labelCity');
const labelSubject = document.getElementById('labelSubject');
const labelWeek = document.getElementById('labelWeek');
const labelCounty = document.getElementById('labelCounty');
const labelMaxCost = document.getElementById('labelMaxCost');
const labelScholarship = document.getElementById('labelScholarship');

const groupCounty = document.getElementById('groupCounty');

const cardsGrid = document.getElementById('cardsGrid');
const resultsCount = document.getElementById('resultsCount');
const seasonNotice = document.getElementById('seasonNotice');
const noResults = document.getElementById('noResults');
const noResultsTitle = document.getElementById('noResultsTitle');
const noResultsHint = document.getElementById('noResultsHint');
const btnReset = document.getElementById('btnReset');
const btnClearSearch = document.getElementById('btnClearSearch');
const modalOverlay = document.getElementById('modalOverlay');
const modalClose = document.getElementById('modalClose');

// ===== Helpers =====
const gradeOrder = ['K', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const categoryUiConfig = {
  camp: {
    searchPlaceholder: 'Search camps by name, organization, or activity...',
    typeLabel: 'Camp Type',
    typeAny: 'All Camp Types',
    gradeLabel: 'Grade',
    gradeAny: 'All Grades',
    cityLabel: 'City',
    cityAny: 'All Cities',
    subjectLabel: 'Subject / Activity',
    subjectAny: 'All Activities',
    weekLabel: 'Week',
    countyLabel: 'County',
    maxCostLabel: 'Max Cost (weekly)',
    scholarshipLabel: 'Financial Aid',
    emptyTitle: 'No camps found',
    emptyHint: 'Try adjusting your search or filters to find camps in your area.'
  },
  afterschool: {
    searchPlaceholder: 'Search afterschool programs by provider, town, or keyword...',
    typeLabel: 'Program Model',
    typeAny: 'All Program Models',
    gradeLabel: 'Grade Served',
    gradeAny: 'All Grades',
    cityLabel: 'City',
    cityAny: 'All Cities',
    subjectLabel: 'Enrichment Tags',
    subjectAny: 'All Tags',
    weekLabel: 'Week',
    countyLabel: 'County',
    maxCostLabel: 'Max Cost (weekly)',
    scholarshipLabel: 'Financial Aid',
    emptyTitle: 'No afterschool programs found',
    emptyHint: 'Try broadening the grade, city or county filters to see more options.'
  },
};

function gradeToIndex(g) {
  return gradeOrder.indexOf(String(g));
}

function gradesOverlap(progMin, progMax, filterGrade) {
  if (!filterGrade) return true;
  const pMin = gradeToIndex(progMin);
  const pMax = gradeToIndex(progMax);
  const fIdx = gradeToIndex(filterGrade);
  // pMin/pMax of -1 means unknown grades — show the program rather than hide it
  if (pMin < 0 || pMax < 0) return true;
  return fIdx >= pMin && fIdx <= pMax;
}

function normalizeCostToWeekly(cost, period) {
  if (period === 'week') return cost;
  if (period === 'month') return cost / 4;
  if (period === 'day') return cost * 5;
  return cost;
}

function formatCost(cost, period) {
  if (!cost || cost === 0) return 'Contact for pricing';
  return `$${cost.toLocaleString()} / ${period}`;
}

function parseDate(iso) {
  if (!iso) return null;
  const parts = String(iso).split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function toIso(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMondayOfWeek(d) {
  const result = new Date(d);
  const day = result.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + diff);
  return result;
}

function getFridayOfWeek(monday) {
  const d = new Date(monday);
  d.setDate(d.getDate() + 4);
  return d;
}

function fmtWeekRange(startIso, endIso) {
  const s = parseDate(startIso);
  if (!s) return '';
  const label = `${MONTH_ABBR[s.getMonth()]} ${s.getDate()}`;
  const e = parseDate(endIso);
  if (!e) return `Week of ${label}`;
  if (s.getMonth() === e.getMonth()) return `${label}-${e.getDate()}`;
  return `${label} - ${MONTH_ABBR[e.getMonth()]} ${e.getDate()}`;
}

function fmtWeekOption(mondayIso) {
  const mon = parseDate(mondayIso);
  const fri = getFridayOfWeek(mon);
  const monLabel = `${MONTH_ABBR[mon.getMonth()]} ${mon.getDate()}`;
  if (mon.getMonth() === fri.getMonth()) {
    return `${monLabel}-${fri.getDate()}, ${fri.getFullYear()}`;
  }
  return `${monLabel} - ${MONTH_ABBR[fri.getMonth()]} ${fri.getDate()}, ${fri.getFullYear()}`;
}

function show(el, isVisible) {
  if (!el) return;
  el.classList.toggle('hidden', !isVisible);
}

function categoryLabel(cat) {
  if (cat === 'camp') return 'camps';
  return 'afterschool programs';
}

function categoryUi() {
  return categoryUiConfig[activeCategory] || categoryUiConfig.camp;
}

function applyCategoryUiText() {
  const ui = categoryUi();

  searchInput.placeholder = ui.searchPlaceholder;
  if (labelType) labelType.textContent = ui.typeLabel;
  if (labelGrades) labelGrades.textContent = ui.gradeLabel;
  if (labelCity) labelCity.textContent = ui.cityLabel;
  if (labelSubject) labelSubject.textContent = ui.subjectLabel;
  if (labelWeek) labelWeek.textContent = ui.weekLabel;
  if (labelCounty) labelCounty.textContent = ui.countyLabel;
  if (labelMaxCost) labelMaxCost.textContent = ui.maxCostLabel;
  if (labelScholarship) labelScholarship.textContent = ui.scholarshipLabel;
  if (noResultsTitle) noResultsTitle.textContent = ui.emptyTitle;
  if (noResultsHint) noResultsHint.textContent = ui.emptyHint;

  const gradeAnyOption = filterGrades.querySelector('option[value=""]');
  if (gradeAnyOption) gradeAnyOption.textContent = ui.gradeAny;
}

function categoryPrograms() {
  return allPrograms.filter(p => p.category === activeCategory);
}

function resetFilterOptions(selectEl, firstLabel) {
  selectEl.innerHTML = '';
  const first = document.createElement('option');
  first.value = '';
  first.textContent = firstLabel;
  selectEl.appendChild(first);
}

function populateDropdown(selectEl, values, firstLabel) {
  resetFilterOptions(selectEl, firstLabel);
  values.forEach(v => {
    const opt = document.createElement('option');
    opt.value = v;
    opt.textContent = v;
    selectEl.appendChild(opt);
  });
}

// False for listings the season rules keep off the page: ones replaced by a newer listing, and
// prior years' listings while "Show prior years' listings" is unticked.
function seasonVisible(p) {
  if (visibility.get(p.uid) === 'hidden') return false;
  if (seasonMixed && !activeFilters.showOlder && CampLib.seasonYear(p) !== newestSeason) return false;
  return true;
}

// Offers only the weeks of listings that can currently be shown; drops a chosen week that is no longer offered.
function populateWeekDropdown(programs) {
  resetFilterOptions(filterWeek, 'Any Week');
  const mondaySet = new Set();
  programs.forEach(p => {
    if (!p.startDate || !seasonVisible(p)) return;
    const d = parseDate(p.startDate);
    if (!d) return;
    mondaySet.add(toIso(getMondayOfWeek(d)));
  });
  [...mondaySet].sort().forEach(iso => {
    const opt = document.createElement('option');
    opt.value = iso;
    opt.textContent = fmtWeekOption(iso);
    filterWeek.appendChild(opt);
  });
  if (!mondaySet.has(activeFilters.week)) activeFilters.week = '';
  filterWeek.value = activeFilters.week;
}

function updateFilterVisibility() {
  const isCamp = activeCategory === 'camp';
  const isProvider = !isCamp; // every non-camp category is an afterschool/provider page

  show(filterSubject.closest('.filter-group'), isCamp);
  show(filterWeek.closest('.filter-group'), isCamp);
  show(filterMaxCost.closest('.filter-group'), isCamp);
  show(filterScholarship.closest('.filter-group'), isCamp);
  show(groupCounty, isProvider);

  // camps only filtering for now
  const groupDate = document.getElementById('groupDate');
  show(groupDate, isCamp);
}

function populateFiltersForCategory() {
  const ui = categoryUi();
  const programs = categoryPrograms();

  const types = [...new Set(programs.map(p => p.providerProgramType || p.type).filter(Boolean))].sort();
  const cities = [...new Set(programs.map(p => p.city).filter(Boolean))].sort();
  const subjects = [...new Set(programs.flatMap(p => p.subjects || []).filter(Boolean))].sort();
  const counties = [...new Set(programs.map(p => p.county).filter(Boolean))].sort();

  populateDropdown(filterType, types, ui.typeAny);
  populateDropdown(filterCity, cities, ui.cityAny);
  populateDropdown(filterSubject, subjects, ui.subjectAny);
  populateDropdown(filterCounty, counties, 'All Counties');
  populateWeekDropdown(programs);

  filterType.value = activeFilters.type;
  filterCity.value = activeFilters.city;
  filterSubject.value = activeFilters.subject;
  filterCounty.value = activeFilters.county;
  filterWeek.value = activeFilters.week;
}

function applyFilters() {
  const search = activeFilters.search.toLowerCase().trim();
  const isCamp = activeCategory === 'camp';

  let results = categoryPrograms().filter(p => {
    if (!seasonVisible(p)) return false;

    if (search) {
      const haystack = [
        p.name,
        p.organization,
        p.city,
        p.county,
        p.description,
        ...(p.subjects || [])
      ].join(' ').toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    const model = p.providerProgramType || p.type;
    if (activeFilters.type && model !== activeFilters.type) return false;

    if (activeFilters.grades && !gradesOverlap(p.gradesMin, p.gradesMax, activeFilters.grades)) return false;
    if (activeFilters.city && p.city !== activeFilters.city) return false;
    if (activeFilters.subject && !(p.subjects || []).includes(activeFilters.subject)) return false;

    if (isCamp) {
      if (activeFilters.maxCost !== '') {
        const max = parseInt(activeFilters.maxCost, 10);
        if (p.cost !== 0 && normalizeCostToWeekly(p.cost, p.costPeriod) > max) return false;
      }
      if (activeFilters.scholarship === 'yes' && !p.scholarshipAvailable) return false;
      if (activeFilters.week) {
        if (!p.startDate) return true;
        const d = parseDate(p.startDate);
        if (!d) return true;
        const campMonday = toIso(getMondayOfWeek(d));
        if (campMonday !== activeFilters.week) return false;
      }
    } else {
      if (activeFilters.county && p.county !== activeFilters.county) return false;
    }

    return true;
  });

  // future - could condense into the above filtering rather than looping over it again
  if (isCamp && activeFilters.date) {
    results = filterCampsByDate(results, activeFilters.date);
  }

  return results;
}

// ===== Export selection =====
function getProgramByUid(uid) {
  return allPrograms.find(p => p.uid === uid);
}

function isExportSelected(uid) {
  return exportSelectionOrder.includes(uid);
}

function addExportSelection(uid) {
  if (!exportSelectionOrder.includes(uid)) exportSelectionOrder.push(uid);
}

function removeExportSelectionByUid(uid) {
  const i = exportSelectionOrder.indexOf(uid);
  if (i >= 0) exportSelectionOrder.splice(i, 1);
}

function toggleExportSelection(uid) {
  if (isExportSelected(uid)) removeExportSelectionByUid(uid);
  else addExportSelection(uid);
  renderExportPanel();
  refreshExportUiForUid(uid);
}

function clearExportSelection() {
  exportSelectionOrder = [];
  renderExportPanel();
  if (currentView === 'list') renderCards(lastFiltered);
  syncModalExportToggle();
}

function refreshExportUiForUid(uid) {
  if (currentView === 'list') {
    const card = cardsGrid.querySelector(`article.program-card[data-export-uid="${CSS.escape(uid)}"]`);
    if (card) {
      const cb = card.querySelector('.card-export-checkbox');
      const sel = isExportSelected(uid);
      if (cb) cb.checked = sel;
      card.classList.toggle('program-card--selected', sel);
    }
  }
  if (currentProgram && currentProgram.uid === uid && modalOverlay.classList.contains('open')) {
    syncModalExportToggle();
  }
}

function renderExportPanel() {
  const listEl = document.getElementById('exportPanelList');
  const emptyEl = document.getElementById('exportPanelEmpty');
  const countEl = document.getElementById('exportPanelCount');
  const mobileCount = document.getElementById('exportCountMobile');
  const btnCsv = document.getElementById('btnExportCsv');
  const btnClear = document.getElementById('btnExportClear');
  if (!listEl || !emptyEl) return;

  const n = exportSelectionOrder.length;
  if (countEl) countEl.textContent = n === 1 ? '1 selected' : `${n} selected`;
  if (mobileCount) {
    if (n === 0) {
      mobileCount.hidden = true;
      mobileCount.textContent = '';
    } else {
      mobileCount.hidden = false;
      mobileCount.textContent = n === 1 ? '1 program saved for export' : `${n} programs saved for export`;
    }
  }
  emptyEl.classList.toggle('is-hidden', n > 0);
  if (btnCsv) btnCsv.disabled = n === 0;
  if (btnClear) btnClear.disabled = n === 0;

  listEl.innerHTML = '';
  exportSelectionOrder.forEach(uid => {
    const p = getProgramByUid(uid);
    if (!p) return;
    const li = document.createElement('li');
    li.className = 'export-panel-item';
    li.innerHTML = `
      <div class="export-panel-item-text">
        <div class="export-panel-item-name"></div>
        <div class="export-panel-item-org"></div>
      </div>
      <button type="button" class="export-panel-remove" aria-label="Remove from export">✕</button>
    `;
    li.querySelector('.export-panel-item-name').textContent = p.name;
    li.querySelector('.export-panel-item-org').textContent = p.organization || '';
    li.querySelector('.export-panel-remove').addEventListener('click', () => {
      removeExportSelectionByUid(uid);
      renderExportPanel();
      refreshExportUiForUid(uid);
    });
    listEl.appendChild(li);
  });
}

function syncModalExportToggle() {
  const btn = document.getElementById('modalExportToggle');
  if (!btn || !currentProgram) return;
  const sel = isExportSelected(currentProgram.uid);
  btn.textContent = sel ? 'Added to export' : 'Save for export';
  btn.classList.toggle('modal-export-toggle--added', sel);
  btn.setAttribute('aria-pressed', sel ? 'true' : 'false');
}

function escapeCsvCell(val) {
  if (val == null || val === '') return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
  return str;
}

function exportCostSummary(p) {
  if (p.isFree) return 'Free (Federally Funded)';
  if (!p.cost || p.cost === 0) return 'Contact for pricing';
  return formatCost(p.cost, p.costPeriod);
}

function downloadExportCsv() {
  if (exportSelectionOrder.length === 0) return;
  const headers = ['Name', 'Organization', 'City', 'County', 'Start Date', 'End Date', 'Start Time', 'End Time', 'Days of Week', 'Website', 'Phone', 'Email', 'Full Address', 'Cost', 'Subjects'];
  const rows = [headers.join(',')];
  exportSelectionOrder.forEach(uid => {
    const p = getProgramByUid(uid);
    if (!p) return;
  
    const subjects = (p.subjects || []).join('; ');
    const address = CampLib.formatAddress(p);
    const hoursParts = (p.hours || '').split(/\s*[–\-]\s*/);
    const startTime  = p.startTime || (hoursParts[0] || '').trim();
    const endTime    = p.endTime   || (hoursParts[1] || '').trim();

    rows.push([
      escapeCsvCell(p.name),
      escapeCsvCell(p.organization),
      escapeCsvCell(p.city),
      escapeCsvCell(p.county),
      escapeCsvCell(p.startDate),
      escapeCsvCell(p.endDate),
      escapeCsvCell(startTime),
      escapeCsvCell(endTime),
      escapeCsvCell(p.daysOffered),
      escapeCsvCell(p.website),
      escapeCsvCell(p.phone),
      escapeCsvCell(p.email),
      escapeCsvCell(address),
      escapeCsvCell(exportCostSummary(p)),
      escapeCsvCell(subjects)
    ].join(','));
  });
  const csv = '\ufeff' + rows.join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'vermont-camps-export.csv';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ===== Render Cards =====
function renderCards(programs) {
  cardsGrid.innerHTML = '';

  if (programs.length === 0) {
    noResults.style.display = 'block';
    return;
  }
  noResults.style.display = 'none';

  const sorted = [...programs].sort((a, b) => {
    // Past programs always sort after current programs
    const aPast = isPast(a), bPast = isPast(b);
    if (aPast !== bPast) return aPast ? 1 : -1;
    if (a.startDate && b.startDate) return a.startDate.localeCompare(b.startDate);
    if (a.startDate) return -1;
    if (b.startDate) return 1;
    return a.name.localeCompare(b.name);
  });

  sorted.forEach(p => {
    const past = isPast(p);
    const exportSel = isExportSelected(p.uid);
    const card = document.createElement('article');
    let cardClass = past ? 'program-card program-card--past' : 'program-card';
    if (exportSel) cardClass += ' program-card--selected';
    card.className = cardClass;
    card.dataset.exportUid = p.uid;

    const badgeClass = p.category === 'camp' ? 'badge-camp'
      : p.category === 'afterschool' ? 'badge-afterschool'
      : 'badge-both';

    const costDisplay = p.isFree
      ? '<span class="free-badge">Free (Federally Funded)</span>'
      : (!p.cost || p.cost === 0)
        ? '<span class="free-badge">Contact for pricing</span>'
        : `<span>${CampLib.escapeHtml(formatCost(p.cost, p.costPeriod))}</span>`;

    const scholarshipHtml = p.scholarshipAvailable
      ? '<span class="scholarship-badge">Aid Available</span>'
      : '';

    const registrationHtml = !p.acceptingRegistration
      ? '<span class="registration-closed">Closed</span>'
      : (() => {
          const today = new Date(); today.setHours(0,0,0,0);
          const opens = parseDate(p.registrationOpens);
          const early = parseDate(p.registrationOpensEarly);
          const next  = (early && early >= today) ? early : (opens && opens >= today) ? opens : null;
          if (!next) return '';
          return `<span class="reg-opens-badge">Reg opens ${MONTH_ABBR[next.getMonth()]} ${next.getDate()}</span>`;
        })();

    const subjectTags = (p.subjects || []).slice(0, 3).map(s => `<span class="tag">${CampLib.escapeHtml(s)}</span>`).join('');
    const locationText = [p.city, p.state].filter(Boolean).join(', ') || 'Vermont';
    const gradesText = (p.gradesMin && p.gradesMax)
      ? `Grades ${p.gradesMin}-${p.gradesMax}`
      : (p.ageMin !== null && p.ageMax !== null ? `Ages ${p.ageMin}-${p.ageMax}` : '');

    const site = CampLib.safeUrl(p.website);
    const weekBadgeHtml = p.startDate
      ? `<span class="week-badge">${fmtWeekRange(p.startDate, p.endDate)}</span>`
      : '';

    const pYear = past ? CampLib.seasonYear(p) : null;
    const yearChipHtml = pYear
      ? `<span class="year-chip">${pYear}</span>`
      : '';

    card.innerHTML = `
      <div class="card-header">
        <div class="card-header-top">
          <span class="card-type-badge ${badgeClass}">${CampLib.escapeHtml(p.type)}</span>
          ${yearChipHtml}${weekBadgeHtml}
        </div>
        <div class="card-title">${CampLib.escapeHtml(p.name)}</div>
        <div class="card-org">${CampLib.escapeHtml(p.organization)}</div>
      </div>
      <div class="card-body">
        <p class="card-description">${CampLib.escapeHtml(p.description)}</p>
        <div class="card-meta">
          <div class="meta-item"><span class="meta-icon">📍</span><span class="meta-value">${CampLib.escapeHtml(locationText)}</span></div>
          ${p.county ? `<div class="meta-item"><span class="meta-icon">🧭</span><span class="meta-value">${CampLib.escapeHtml(p.county)} County</span></div>` : ''}
          ${gradesText ? `<div class="meta-item"><span class="meta-icon">🎓</span><span class="meta-value">${CampLib.escapeHtml(gradesText)}</span></div>` : ''}
          ${p.hours ? `<div class="meta-item"><span class="meta-icon">🕐</span><span class="meta-value">${CampLib.escapeHtml(p.hours)}</span></div>` : ''}
          <div class="meta-item"><span class="meta-icon">💰</span><span class="meta-value">${costDisplay} ${scholarshipHtml}</span></div>
        </div>
        <div class="tags">${subjectTags}</div>
      </div>
      <div class="card-footer">
        <label class="card-export-label">
          <input type="checkbox" class="card-export-checkbox" data-uid="${CampLib.escapeHtml(p.uid)}" ${exportSel ? 'checked' : ''} aria-label="Save program for export" />
          <span>Save for export</span>
        </label>
        <button type="button" class="btn-details" data-id="${CampLib.escapeHtml(p.uid)}">View Details</button>
        ${site ? `<a class="btn-website" href="${CampLib.escapeHtml(site)}" target="_blank" rel="noopener noreferrer">Visit Website</a>` : ''}
        ${registrationHtml}
      </div>
    `;

    card.querySelector('.btn-details').addEventListener('click', () => openModal(p));
    const cb = card.querySelector('.card-export-checkbox');
    cb.addEventListener('change', e => {
      e.stopPropagation();
      const uid = p.uid;
      if (e.target.checked) {
        if (!isExportSelected(uid)) exportSelectionOrder.push(uid);
      } else {
        removeExportSelectionByUid(uid);
      }
      renderExportPanel();
      card.classList.toggle('program-card--selected', e.target.checked);
      if (currentProgram && currentProgram.uid === uid) syncModalExportToggle();
    });
    cardsGrid.appendChild(card);
  });
}

// ===== Calendar =====
function renderCalendar(programs) {
  const { year, month } = calendarState;
  const monthLabel = document.getElementById('calMonthLabel');
  const grid = document.getElementById('calendarGrid');
  const undatedNote = document.getElementById('calUndatedNote');

  monthLabel.textContent = `${MONTH_FULL[month]} ${year}`;

  const dayMap = {};
  const undated = [];

  programs.forEach(p => {
    if (!p.startDate) {
      undated.push(p);
      return;
    }

    const start = parseDate(p.startDate);
    const end = p.endDate ? parseDate(p.endDate) : start;
    if (!start || !end) {
      undated.push(p);
      return;
    }

    const cur = new Date(start);
    while (cur <= end) {
      const iso = toIso(cur);
      if (!dayMap[iso]) dayMap[iso] = [];
      dayMap[iso].push(p);
      cur.setDate(cur.getDate() + 1);
    }
  });

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startDow = firstDay.getDay();

  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let html = '<div class="cal-header-row">' + DOW.map(d => `<div class="cal-dow">${d}</div>`).join('') + '</div>';
  html += '<div class="cal-body">';

  for (let i = 0; i < startDow; i++) {
    html += '<div class="cal-day cal-day-empty"></div>';
  }

  for (let day = 1; day <= lastDay.getDate(); day++) {
    const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dayProgs = dayMap[iso] || [];
    const dow = new Date(year, month, day).getDay();
    const isWeekend = dow === 0 || dow === 6;

    html += `<div class="cal-day${dayProgs.length ? ' cal-day-has-camps' : ''}${isWeekend ? ' cal-day-weekend' : ''}">`;
    html += `<div class="cal-day-num">${day}</div>`;
    dayProgs.slice(0, 3).forEach(p => {
      const label = p.name.length > 22 ? `${p.name.slice(0, 22)}...` : p.name;
      html += `<button class="cal-camp-badge" data-id="${CampLib.escapeHtml(p.uid)}" title="${CampLib.escapeHtml(p.name)}">${CampLib.escapeHtml(label)}</button>`;
    });
    if (dayProgs.length > 3) html += `<span class="cal-more">+${dayProgs.length - 3} more</span>`;
    html += '</div>';
  }

  html += '</div>';
  grid.innerHTML = html;

  grid.querySelectorAll('.cal-camp-badge').forEach(btn => {
    const uid = btn.dataset.id;
    const prog = allPrograms.find(p => p.uid === uid);
    if (prog) btn.addEventListener('click', () => openModal(prog));
  });

  if (undated.length > 0) {
    undatedNote.textContent = `${undated.length} results do not have specific dates and are not shown on the calendar.`;
    undatedNote.style.display = '';
  } else {
    undatedNote.style.display = 'none';
  }
}

// ===== Map =====
const VT_BOUNDS = [[42.73, -73.44], [45.02, -71.46]];

function updateMapUnplacedNote(programs) {
  const townCoords = typeof TOWN_COORDS !== 'undefined' ? TOWN_COORDS : {};
  const unplaced = programs.filter(p => !p.city || !townCoords[p.city]).length;
  const note = document.getElementById('mapUnplacedNote');
  if (unplaced > 0) {
    note.textContent = unplaced === 1
      ? '1 result has no mapped town and is not shown on the map.'
      : `${unplaced} results have no mapped town and are not shown on the map.`;
    note.style.display = '';
  } else {
    note.style.display = 'none';
  }
}

// Update the note right away (it does not need Leaflet's layout), then draw the map.
function scheduleMapRender() {
  updateMapUnplacedNote(lastFiltered);
  // Double RAF: ensures Leaflet container has real pixel dimensions before rendering
  requestAnimationFrame(() => requestAnimationFrame(() => renderMap(lastFiltered)));
}

function renderMap(programs) {
  const townCoords = typeof TOWN_COORDS !== 'undefined' ? TOWN_COORDS : {};
  updateMapUnplacedNote(programs);

  if (typeof L === 'undefined') return;

  if (!mapInstance) {
    mapInstance = L.map('mapContainer', {
      maxBounds: VT_BOUNDS,
      maxBoundsViscosity: 0.8
    });
    mapInstance.fitBounds(VT_BOUNDS);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 18
    }).addTo(mapInstance);
  }

  mapInstance.eachLayer(layer => {
    if (layer instanceof L.CircleMarker) mapInstance.removeLayer(layer);
  });

  const cityGroups = {};
  programs.forEach(p => {
    const city = p.city || '';
    if (!city) return;
    if (!cityGroups[city]) cityGroups[city] = [];
    cityGroups[city].push(p);
  });

  Object.entries(cityGroups).forEach(([city, progs]) => {
    const coords = townCoords[city];
    if (!coords) return;

    const radius = Math.min(8 + progs.length * 1.6, 30);
    const marker = L.circleMarker(coords, {
      radius,
      color: '#1e5e3a',
      fillColor: '#2a7d4f',
      fillOpacity: 0.75,
      weight: 2
    });

    const list = progs.slice(0, 8).map(p => `<li><a href="#" data-id="${CampLib.escapeHtml(p.uid)}" style="color:#2a7d4f;font-weight:600;">${CampLib.escapeHtml(p.name)}</a></li>`).join('');
    const more = progs.length > 8 ? `<li style="color:#6c757d;font-size:0.8rem;">+${progs.length - 8} more...</li>` : '';

    marker.bindPopup(`
      <strong style="font-size:0.95rem;">${CampLib.escapeHtml(city)}</strong>
      <span style="color:#6c757d;font-size:0.8rem;"> - ${progs.length} result${progs.length !== 1 ? 's' : ''}</span>
      <ul style="margin:0.4rem 0 0;padding-left:1rem;font-size:0.85rem;">${list}${more}</ul>
    `);

    marker.on('popupopen', () => {
      // setTimeout(0): Leaflet inserts popup DOM asynchronously; delay one tick
      // so the anchor elements exist before we attach click listeners.
      setTimeout(() => {
        document.querySelectorAll('.leaflet-popup a[data-id]').forEach(a => {
          a.addEventListener('click', e => {
            e.preventDefault();
            const uid = a.dataset.id;
            const prog = allPrograms.find(p => p.uid === uid);
            if (prog) {
              mapInstance.closePopup();
              openModal(prog);
            }
          });
        });
      }, 0);
    });

    marker.addTo(mapInstance);
  });

  mapInstance.invalidateSize();
  setTimeout(() => mapInstance.invalidateSize(), 300);
}

// ===== Modal =====
function openModal(p) {
  currentProgram = p;

  const badgeClass = p.category === 'camp' ? 'badge-camp'
    : p.category === 'afterschool' ? 'badge-afterschool'
    : 'badge-both';

  document.getElementById('modalBadge').className = `card-type-badge ${badgeClass}`;
  document.getElementById('modalBadge').textContent = p.type;
  document.getElementById('modalTitle').textContent = p.name;
  document.getElementById('modalOrg').textContent = p.organization || '';
  document.getElementById('modalDescription').textContent = p.description || 'No description available.';

  const gradesText = (p.gradesMin && p.gradesMax)
    ? `Grades ${p.gradesMin}-${p.gradesMax}`
    : (p.ageMin !== null && p.ageMax !== null ? `Ages ${p.ageMin}-${p.ageMax}` : 'Not specified');

  document.getElementById('modalGrades').textContent = gradesText;
  document.getElementById('modalSession').textContent = p.sessionType || 'Not specified';

  const dateEl = document.getElementById('modalDates');
  if (p.startDate) {
    dateEl.textContent = fmtWeekRange(p.startDate, p.endDate);
    dateEl.closest('.modal-detail-item').style.display = '';
  } else {
    dateEl.closest('.modal-detail-item').style.display = 'none';
  }

  document.getElementById('modalHours').textContent = p.hours || 'See provider details';
  document.getElementById('modalDays').textContent = p.daysOffered || 'Varies';
  document.getElementById('modalCost').textContent = p.isFree ? 'Free (Federally Funded)' : (!p.cost || p.cost === 0) ? 'Contact provider' : formatCost(p.cost, p.costPeriod);
  document.getElementById('modalScholarship').textContent = p.scholarshipAvailable ? 'Yes' : 'Not listed';
  document.getElementById('modalTransportation').textContent = p.transportation ? 'Yes' : 'Not listed';
  document.getElementById('modalMeals').textContent = p.mealsProvided ? 'Yes' : 'Not listed';

  const location = [p.address, p.city, p.state, p.zip].filter(Boolean).join(', ');
  document.getElementById('modalLocation').textContent = location || 'Vermont';

  const phoneEl = document.getElementById('modalPhone');
  phoneEl.textContent = p.phone || '-';

  const emailEl = document.getElementById('modalEmail');
  if (p.email) {
    emailEl.textContent = p.email;
    emailEl.href = `mailto:${p.email}`;
  } else {
    emailEl.textContent = '-';
    emailEl.removeAttribute('href');
  }

  const regEl = document.getElementById('modalRegistration');
  if (!p.acceptingRegistration) {
    regEl.textContent = 'Closed/Inactive';
    regEl.style.color = '#b91c1c';
  } else {
    const fmtRegDate = iso => {
      const d = parseDate(iso);
      return d ? `${MONTH_ABBR[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : null;
    };
    const parts = [];
    const early   = fmtRegDate(p.registrationOpensEarly);
    const general = fmtRegDate(p.registrationOpens);
    if (early)   parts.push(`Early: ${early}`);
    if (general) parts.push(early ? `General: ${general}` : `Opens ${general}`);
    if (!parts.length) parts.push('Open/Active');
    if (p.registrationNotes) parts.push(`(${p.registrationNotes})`);
    regEl.textContent = parts.join(' · ');
    regEl.style.color = '#065f46';
  }

  const tagsContainer = document.getElementById('modalSubjects');
  tagsContainer.innerHTML = (p.subjects || []).length
    ? p.subjects.map(s => `<span class="tag">${CampLib.escapeHtml(s)}</span>`).join('')
    : '<span style="color:var(--gray-600);font-size:0.85rem;">No tags available</span>';

  const websiteLink = document.getElementById('modalWebsiteLink');
  const site = CampLib.safeUrl(p.website);
  if (site) {
    websiteLink.href = site;
    websiteLink.style.display = '';
  } else {
    websiteLink.style.display = 'none';
  }

  const emailBtn = document.getElementById('modalEmailBtn');
  if (p.email) {
    emailBtn.href = `mailto:${p.email}`;
    emailBtn.style.display = '';
  } else {
    emailBtn.style.display = 'none';
  }

  const orgSection = document.getElementById('modalOrgPrograms');
  if (p.orgId) {
    const siblings = allPrograms.filter(q => q.orgId === p.orgId && q.uid !== p.uid);
    if (siblings.length > 0) {
      orgSection.style.display = '';
      const org = orgMap.get(p.orgId);
      const orgLabel = org ? org.name : (p.orgName || 'this organization');
      orgSection.innerHTML = `
        <h4 class="modal-org-heading">More from ${CampLib.escapeHtml(orgLabel)}</h4>
        <ul class="modal-org-list">
          ${siblings.slice(0, 6).map(q => `<li><button class="modal-org-link" data-uid="${CampLib.escapeHtml(q.uid)}">${CampLib.escapeHtml(q.name)}</button></li>`).join('')}
          ${siblings.length > 6 ? `<li class="modal-org-more">+${siblings.length - 6} more</li>` : ''}
        </ul>`;
      orgSection.querySelectorAll('.modal-org-link').forEach(btn => {
        btn.addEventListener('click', () => {
          const prog = allPrograms.find(q => q.uid === btn.dataset.uid);
          if (prog) openModal(prog);
        });
      });
    } else {
      orgSection.style.display = 'none';
    }
  } else {
    orgSection.style.display = 'none';
  }

  modalOverlay.classList.add('open');
  document.body.style.overflow = 'hidden';
  syncModalExportToggle();
}

function closeModal() {
  modalOverlay.classList.remove('open');
  document.body.style.overflow = '';
  currentProgram = null;
}

// ===== View Switching =====
function switchView(view) {
  currentView = view;

  document.getElementById('listView').style.display = view === 'list' ? '' : 'none';
  document.getElementById('calendarView').style.display = view === 'calendar' ? '' : 'none';
  document.getElementById('mapView').style.display = view === 'map' ? '' : 'none';

  document.querySelectorAll('.btn-view').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });

  if (view === 'list') renderCards(lastFiltered);
  else if (view === 'calendar') renderCalendar(lastFiltered);
  else scheduleMapRender();
}

function update() {
  lastFiltered = applyFilters();
  const total = categoryPrograms().length;
  resultsCount.innerHTML = `Showing <strong>${lastFiltered.length}</strong> of <strong>${total}</strong> ${categoryLabel(activeCategory)}`;

  if (currentView === 'list') renderCards(lastFiltered);
  else if (currentView === 'calendar') renderCalendar(lastFiltered);
  else scheduleMapRender();
}

function clearAllFilters() {
  activeFilters = {
    search: '',
    type: '',
    grades: '',
    city: '',
    subject: '',
    week: '',
    maxCost: '',
    scholarship: '',
    county: '',
    date: '',
    showOlder: false
  };

  searchInput.value = '';
  filterType.value = '';
  filterGrades.value = '';
  filterCity.value = '';
  filterSubject.value = '';
  filterWeek.value = '';
  filterMaxCost.value = '';
  filterScholarship.value = '';
  filterCounty.value = '';
  if (filterDate) filterDate.value = '';
  if (filterShowOlder) filterShowOlder.checked = false;
  populateWeekDropdown(categoryPrograms());
  updateSeasonNotice();
}

// ===== Event Listeners =====
searchInput.addEventListener('input', e => { activeFilters.search = e.target.value; update(); });
filterType.addEventListener('change', e => { activeFilters.type = e.target.value; update(); });
filterGrades.addEventListener('change', e => { activeFilters.grades = e.target.value; update(); });
filterCity.addEventListener('change', e => { activeFilters.city = e.target.value; update(); });
filterSubject.addEventListener('change', e => { activeFilters.subject = e.target.value; update(); });
filterWeek.addEventListener('change', e => { activeFilters.week = e.target.value; update(); });
filterMaxCost.addEventListener('change', e => { activeFilters.maxCost = e.target.value; update(); });
filterScholarship.addEventListener('change', e => { activeFilters.scholarship = e.target.value; update(); });
filterCounty.addEventListener('change', e => { activeFilters.county = e.target.value; update(); });
if (filterShowOlder) filterShowOlder.addEventListener('change', e => {
  activeFilters.showOlder = e.target.checked;
  populateWeekDropdown(categoryPrograms());
  updateSeasonNotice();
  update();
});

btnClearSearch.addEventListener('click', () => {
  searchInput.value = '';
  activeFilters.search = '';
  update();
});

btnReset.addEventListener('click', () => {
  clearAllFilters();
  populateFiltersForCategory();
  update();
});

if (filterDate) {
  filterDate.addEventListener('change', e => {
    activeFilters.date = e.target.value; // back to "YYYY-MM-DD" when cleared
    update();
  });
}

modalClose.addEventListener('click', closeModal);
document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });

document.getElementById('modalExportToggle').addEventListener('click', () => {
  if (!currentProgram) return;
  toggleExportSelection(currentProgram.uid);
});

document.getElementById('btnExportClear').addEventListener('click', () => clearExportSelection());
document.getElementById('btnExportCsv').addEventListener('click', () => downloadExportCsv());

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && modalOverlay.classList.contains('open')) closeModal();
});

document.querySelectorAll('.btn-view').forEach(btn => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

document.getElementById('btnCalPrev').addEventListener('click', () => {
  calendarState.month--;
  if (calendarState.month < 0) {
    calendarState.month = 11;
    calendarState.year--;
  }
  renderCalendar(lastFiltered);
});

document.getElementById('btnCalNext').addEventListener('click', () => {
  calendarState.month++;
  if (calendarState.month > 11) {
    calendarState.month = 0;
    calendarState.year++;
  }
  renderCalendar(lastFiltered);
});

function filterCampsByDate(programs, selectedDateString) {
  if (!selectedDateString) return programs;

  // Parse the selected date using local time (avoids UTC-midnight shift).
  const [sy, sm, sd] = selectedDateString.split('-').map(Number);
  const selected = new Date(sy, sm - 1, sd);
  selected.setHours(0, 0, 0, 0);

  // Both full and abbreviated day names for the selected weekday.
  const FULL_DAYS  = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const SHORT_DAYS = ['sun','mon','tue','wed','thu','fri','sat'];
  const dow = selected.getDay(); // 0 = Sunday
  const selectedFull  = FULL_DAYS[dow];
  const selectedShort = SHORT_DAYS[dow];

  return programs.filter(p => {
    // Programs with no date info are shown (they can't be ruled out).
    if (!p.startDate) return true;

    const [startY, startM, startD] = p.startDate.split('-').map(Number);
    const start = new Date(startY, startM - 1, startD);
    start.setHours(0, 0, 0, 0);

    // Use endDate if present, otherwise treat as a single-day program.
    let end = start;
    if (p.endDate) {
      const [endY, endM, endD] = p.endDate.split('-').map(Number);
      end = new Date(endY, endM - 1, endD);
      end.setHours(0, 0, 0, 0);
    }

    // Condition A: selected date falls within the program's date range.
    const inRange = selected >= start && selected <= end;
    if (!inRange) return false;

    // Condition B: program runs on this day of the week.
    // If daysOffered is absent or empty, assume it runs every day.
    if (!p.daysOffered || p.daysOffered.trim() === '') return true;

    const offered = p.daysOffered.toLowerCase();
    return offered.includes(selectedFull) || offered.includes(selectedShort);
  });
}


// ===== Boot =====
function formatRegDate(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTH_ABBR[m - 1]} ${d}`;
}

function renderRegSoon() {
  const el = document.getElementById('regSoon');
  if (!el) return;
  const orgs = typeof ORGANIZATIONS !== 'undefined' ? ORGANIZATIONS : [];
  const list = CampLib.registrationList(orgs, TODAY);
  if (!list.length) return;
  const esc = CampLib.escapeHtml;
  const LIMIT = 8;
  const row = (r, i) => {
    const site = CampLib.safeUrl(r.website);
    const name = site
      ? `<a href="${esc(site)}" target="_blank" rel="noopener noreferrer">${esc(r.name)}</a>`
      : esc(r.name);
    const dates = [
      r.openNow ? '<span class="reg-soon-open">Open now</span>' : '',
      r.early ? `<span>Early: ${esc(formatRegDate(r.early))}</span>` : '',
      r.opens ? `<span>Opens ${esc(formatRegDate(r.opens))}</span>` : '',
    ].join('');
    const note = r.notes ? `<span class="reg-soon-note">${esc(r.notes)}</span>` : '';
    return `<li class="reg-soon-item${i >= LIMIT ? ' hidden' : ''}"><strong>${name}</strong>${dates}${note}</li>`;
  };
  el.innerHTML = `<h2 class="reg-soon-title">Registration opening soon</h2>
    <ul class="reg-soon-list">${list.map(row).join('')}</ul>
    ${list.length > LIMIT ? `<button type="button" class="reg-soon-more">Show all ${list.length}</button>` : ''}`;
  const more = el.querySelector('.reg-soon-more');
  if (more) more.addEventListener('click', () => {
    el.querySelectorAll('.reg-soon-item.hidden').forEach(li => li.classList.remove('hidden'));
    more.remove();
  });
  el.classList.remove('hidden');
}

// The last-season notice only makes sense while last season's listings are on screen.
function updateSeasonNotice() {
  const show = lastSeasonNoticeYear && (!seasonMixed || activeFilters.showOlder);
  if (show) seasonNotice.textContent = `Listings marked ${lastSeasonNoticeYear} are last season's, shown for reference until that camp posts new dates.`;
  seasonNotice.classList.toggle('hidden', !show);
}

function init() {
  allPrograms = typeof PROGRAMS !== 'undefined' ? PROGRAMS : [];
  visibility = CampLib.defaultVisibility(categoryPrograms(), TODAY);
  lastSeasonNoticeYear = CampLib.lastSeasonYear(categoryPrograms(), visibility);
  // When the list mixes the newest season with older listings, show only the newest by default
  // and offer a checkbox to bring the older ones back.
  newestSeason = CampLib.newestSeason(categoryPrograms());
  const shown = categoryPrograms().filter(p => visibility.get(p.uid) !== 'hidden');
  seasonMixed = Boolean(filterShowOlder && newestSeason
    && shown.some(p => CampLib.seasonYear(p) === newestSeason)
    && shown.some(p => CampLib.seasonYear(p) !== newestSeason));
  if (seasonMixed) {
    document.getElementById('showOlderGroup').classList.remove('hidden');
  }
  updateSeasonNotice();
  calendarState = CampLib.calendarStart(categoryPrograms(), TODAY);
  applyCategoryUiText();
  updateFilterVisibility();
  populateFiltersForCategory();
  update();
  renderExportPanel();
  renderRegSoon();
  if (location.hash === '#map') switchView('map');
  else if (location.hash === '#calendar') switchView('calendar');
}

init();
