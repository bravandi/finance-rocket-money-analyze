const PEOPLE = ["Cyrus", "Fariba", "Zahra"];
const PERSON_OPTIONS = ["Unassigned", ...PEOPLE];
const ACCOUNT_OWNER_OPTIONS = ["Unassigned", "Cyrus", "Fariba"];
const LOCAL_SETTINGS_KEY = "monthly-breakdown-settings-v1";

const PERSON_COLORS = {
  Cyrus: "#1b7775",
  Fariba: "#bf4d43",
  Zahra: "#7a5cbd",
  Unassigned: "#71717a",
};

const OWNER_COLORS = {
  Cyrus: "#1b7775",
  Fariba: "#bf4d43",
  Unassigned: "#71717a",
};

const PAYMENT_COLORS = {
  "Credit cards": "#3a6ea5",
  "Mortgages/loans": "#b8872d",
};

const SPEND_EXCLUDED_CATEGORIES = new Set([
  "Credit Card Payment",
  "Loan Payment",
  "Internal Transfers",
  "Income",
  "Savings Transfer",
  "Ignore",
]);

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const preciseCurrency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

const percentFormat = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});

const htmlEscape = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#39;",
};

const state = {
  transactions: [],
  settings: emptySettings(),
  saveState: "loading",
  selectedMonth: "",
  transactionMode: "spending",
  personFilter: "All",
  searchTerm: "",
  notice: "",
};

const elements = {
  noticePanel: byId("noticePanel"),
  monthSelect: byId("monthSelect"),
  saveStatus: byId("saveStatus"),
  metricGrid: byId("metricGrid"),
  spendingTitle: byId("spendingTitle"),
  dataRange: byId("dataRange"),
  spendingBars: byId("spendingBars"),
  debtOwnerBars: byId("debtOwnerBars"),
  paymentKindBars: byId("paymentKindBars"),
  accountRows: byId("accountRows"),
  transactionRows: byId("transactionRows"),
  personFilter: byId("personFilter"),
  searchControl: byId("searchControl"),
  exportSettings: byId("exportSettings"),
  importSettingsButton: byId("importSettingsButton"),
  importSettings: byId("importSettings"),
  resetSettings: byId("resetSettings"),
};

function byId(id) {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing element: ${id}`);
  }
  return element;
}

function emptySettings() {
  return { transactionPeople: {}, accountOwners: {} };
}

function normalizeSettings(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return emptySettings();
  }

  return {
    transactionPeople: cleanMap(value.transactionPeople, PERSON_OPTIONS),
    accountOwners: cleanMap(value.accountOwners, ACCOUNT_OWNER_OPTIONS),
  };
}

function cleanMap(value, allowedValues) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, entry]) =>
        typeof key === "string" &&
        key.length > 0 &&
        typeof entry === "string" &&
        allowedValues.includes(entry)
    )
  );
}

function hasSettings(settings) {
  return (
    Object.keys(settings.transactionPeople).length > 0 ||
    Object.keys(settings.accountOwners).length > 0
  );
}

function readLocalSettings() {
  try {
    const raw = window.localStorage.getItem(LOCAL_SETTINGS_KEY);
    return raw ? normalizeSettings(JSON.parse(raw)) : emptySettings();
  } catch {
    return emptySettings();
  }
}

function writeLocalSettings(settings) {
  try {
    window.localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    state.saveState = "local";
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => htmlEscape[character]);
}

function formatCurrency(value, precise = false) {
  return (precise ? preciseCurrency : currency).format(value);
}

function formatMonth(month) {
  if (!month) {
    return "Monthly";
  }

  const [year, monthIndex] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(new Date(year, monthIndex - 1, 1));
}

function formatDate(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T00:00:00`));
}

function parseCsv(csv) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    const next = csv[index + 1];

    if (quoted) {
      if (character === "\"" && next === "\"") {
        field += "\"";
        index += 1;
      } else if (character === "\"") {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === "\"") {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (character !== "\r") {
      field += character;
    }
  }

  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function hashString(value) {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 33) ^ value.charCodeAt(index);
  }
  return (hash >>> 0).toString(36);
}

function toTransactions(csv) {
  const rows = parseCsv(csv).filter((row) => row.some(Boolean));
  const headers = rows[0] ?? [];
  const getIndex = (name) => headers.indexOf(name);
  const indexes = {
    date: getIndex("Date"),
    accountType: getIndex("Account Type"),
    accountName: getIndex("Account Name"),
    accountNumber: getIndex("Account Number"),
    institutionName: getIndex("Institution Name"),
    name: getIndex("Name"),
    customName: getIndex("Custom Name"),
    amount: getIndex("Amount"),
    description: getIndex("Description"),
    category: getIndex("Category"),
    note: getIndex("Note"),
    tags: getIndex("Transaction Tags"),
  };

  return rows.slice(1).flatMap((row, index) => {
    const date = row[indexes.date] ?? "";
    const amount = Number((row[indexes.amount] ?? "0").replace(/[$,]/g, ""));

    if (!date || Number.isNaN(amount)) {
      return [];
    }

    const accountType = row[indexes.accountType] ?? "";
    const accountName = row[indexes.accountName] ?? "";
    const accountNumber = row[indexes.accountNumber] ?? "";
    const institutionName = row[indexes.institutionName] ?? "";
    const accountId = [
      accountType,
      institutionName,
      accountName,
      accountNumber,
    ].join("|");
    const fingerprint = [
      date,
      accountId,
      row[indexes.name] ?? "",
      row[indexes.description] ?? "",
      amount.toFixed(2),
      index,
    ].join("|");

    return {
      id: `tx-${hashString(fingerprint)}`,
      date,
      month: date.slice(0, 7),
      accountType,
      accountName,
      accountNumber,
      institutionName,
      name: row[indexes.name] ?? "",
      customName: row[indexes.customName] ?? "",
      amount,
      description: row[indexes.description] ?? "",
      category: row[indexes.category] ?? "Uncategorized",
      note: row[indexes.note] ?? "",
      tags: row[indexes.tags] ?? "",
      accountId,
    };
  });
}

function toAccount(transaction) {
  return {
    id: transaction.accountId,
    accountType: transaction.accountType,
    accountName: transaction.accountName,
    accountNumber: transaction.accountNumber,
    institutionName: transaction.institutionName,
  };
}

function getMonths() {
  return Array.from(new Set(state.transactions.map((item) => item.month)))
    .sort()
    .reverse();
}

function getAccounts() {
  const byId = new Map();
  for (const transaction of state.transactions) {
    byId.set(transaction.accountId, toAccount(transaction));
  }

  return Array.from(byId.values()).sort((a, b) =>
    `${a.accountType} ${a.accountName}`.localeCompare(
      `${b.accountType} ${b.accountName}`
    )
  );
}

function autoPerson(transaction) {
  const text = [
    transaction.category,
    transaction.name,
    transaction.customName,
    transaction.description,
    transaction.note,
    transaction.tags,
  ]
    .join(" ")
    .toLowerCase();

  if (text.includes("zahra")) {
    return "Zahra";
  }
  if (text.includes("fariba")) {
    return "Fariba";
  }
  if (text.includes("cyrus") || text.includes("cyrua")) {
    return "Cyrus";
  }
  return "Unassigned";
}

function autoAccountOwner(account) {
  const text = [account.accountName, account.accountNumber, account.institutionName]
    .join(" ")
    .toLowerCase();

  if (text.includes("fariba")) {
    return "Fariba";
  }
  if (text.includes("cyrus")) {
    return "Cyrus";
  }
  return "Unassigned";
}

function getTransactionPerson(transaction) {
  return state.settings.transactionPeople[transaction.id] ?? autoPerson(transaction);
}

function getAccountOwner(account) {
  return state.settings.accountOwners[account.id] ?? autoAccountOwner(account);
}

function isSpendingTransaction(transaction) {
  return (
    transaction.amount !== 0 &&
    !SPEND_EXCLUDED_CATEGORIES.has(transaction.category)
  );
}

function isDebtPayment(transaction) {
  return (
    transaction.amount > 0 &&
    (transaction.category === "Credit Card Payment" ||
      transaction.category === "Loan Payment")
  );
}

function paymentKind(transaction) {
  return transaction.category === "Credit Card Payment"
    ? "Credit cards"
    : "Mortgages/loans";
}

function emptyAmountMap(ids, colors) {
  return Object.fromEntries(
    ids.map((id) => [
      id,
      { id, label: id, amount: 0, count: 0, color: colors[id] },
    ])
  );
}

function getStats() {
  const months = getMonths();
  if (!state.selectedMonth && months.length > 0) {
    state.selectedMonth = months[0];
  }

  const monthTransactions = state.transactions
    .filter((transaction) => transaction.month === state.selectedMonth)
    .sort((a, b) => b.date.localeCompare(a.date));
  const accounts = getAccounts();
  const accountLookup = new Map(accounts.map((account) => [account.id, account]));
  const spendingByPerson = emptyAmountMap(PERSON_OPTIONS, PERSON_COLORS);
  const debtByOwner = emptyAmountMap(ACCOUNT_OWNER_OPTIONS, OWNER_COLORS);
  const paymentByKind = {
    "Credit cards": {
      id: "Credit cards",
      label: "Credit cards",
      amount: 0,
      count: 0,
      color: PAYMENT_COLORS["Credit cards"],
    },
    "Mortgages/loans": {
      id: "Mortgages/loans",
      label: "Mortgages/loans",
      amount: 0,
      count: 0,
      color: PAYMENT_COLORS["Mortgages/loans"],
    },
  };
  const monthlyDebtByAccount = new Map();

  for (const transaction of monthTransactions) {
    if (isSpendingTransaction(transaction)) {
      const person = getTransactionPerson(transaction);
      spendingByPerson[person].amount += transaction.amount;
      spendingByPerson[person].count += 1;
    }

    if (isDebtPayment(transaction)) {
      const account = accountLookup.get(transaction.accountId);
      const owner = account ? getAccountOwner(account) : "Unassigned";
      const kind = paymentKind(transaction);
      const existing = monthlyDebtByAccount.get(transaction.accountId) ?? {
        amount: 0,
        count: 0,
      };

      debtByOwner[owner].amount += transaction.amount;
      debtByOwner[owner].count += 1;
      paymentByKind[kind].amount += transaction.amount;
      paymentByKind[kind].count += 1;
      existing.amount += transaction.amount;
      existing.count += 1;
      monthlyDebtByAccount.set(transaction.accountId, existing);
    }
  }

  const spendingRows = PERSON_OPTIONS.map((person) => spendingByPerson[person]);
  const debtRows = ACCOUNT_OWNER_OPTIONS.map((owner) => debtByOwner[owner]);
  const paymentKindRows = Object.values(paymentByKind);
  const totalSpending = spendingRows.reduce((sum, row) => sum + row.amount, 0);
  const assignedSpending = spendingRows
    .filter((row) => row.id !== "Unassigned")
    .reduce((sum, row) => sum + row.amount, 0);
  const debtTotal = debtRows.reduce((sum, row) => sum + row.amount, 0);

  const accountRows = accounts
    .map((account) => {
      const payment = monthlyDebtByAccount.get(account.id) ?? {
        amount: 0,
        count: 0,
      };
      return {
        ...account,
        owner: getAccountOwner(account),
        monthlyPayment: payment.amount,
        monthlyPaymentCount: payment.count,
      };
    })
    .sort(
      (a, b) =>
        b.monthlyPayment - a.monthlyPayment ||
        a.accountName.localeCompare(b.accountName)
    );

  const filteredTransactions = filterTransactions(monthTransactions);
  const latestDate = state.transactions.reduce(
    (latest, transaction) =>
      transaction.date > latest ? transaction.date : latest,
    ""
  );

  return {
    months,
    monthTransactions,
    spendingRows,
    debtRows,
    paymentKindRows,
    accountRows,
    filteredTransactions,
    totalSpending,
    assignedSpending,
    debtTotal,
    latestDate,
  };
}

function filterTransactions(monthTransactions) {
  const normalizedSearch = state.searchTerm.trim().toLowerCase();

  return monthTransactions.filter((transaction) => {
    if (state.transactionMode === "spending" && !isSpendingTransaction(transaction)) {
      return false;
    }

    if (state.transactionMode === "payments" && !isDebtPayment(transaction)) {
      return false;
    }

    if (
      state.personFilter !== "All" &&
      getTransactionPerson(transaction) !== state.personFilter
    ) {
      return false;
    }

    if (!normalizedSearch) {
      return true;
    }

    return [
      transaction.name,
      transaction.customName,
      transaction.description,
      transaction.category,
      transaction.accountName,
      transaction.institutionName,
    ]
      .join(" ")
      .toLowerCase()
      .includes(normalizedSearch);
  });
}

function optionsHtml(options, selected) {
  return options
    .map(
      (option) =>
        `<option value="${escapeHtml(option)}"${option === selected ? " selected" : ""}>${escapeHtml(option)}</option>`
    )
    .join("");
}

function barRowHtml(row, max, denominator) {
  const width = max > 0 ? Math.min(100, (Math.abs(row.amount) / max) * 100) : 0;
  const share = denominator && denominator > 0 ? row.amount / denominator : 0;
  const secondary = denominator ? percentFormat.format(share) : `${row.count} tx`;

  return `
    <div class="bar-row">
      <div class="bar-row-label">
        <span class="legend-dot" style="background: ${row.color}"></span>
        <span>${escapeHtml(row.label)}</span>
      </div>
      <div class="bar-track" style="--bar-color: ${row.color}">
        <span class="bar-fill" style="width: ${width}%"></span>
      </div>
      <div class="bar-row-value">
        <strong>${formatCurrency(row.amount)}</strong>
        <span>${escapeHtml(secondary)}</span>
      </div>
    </div>
  `;
}

function render() {
  const stats = getStats();
  renderNotice();
  renderStatus();
  renderMonthSelect(stats.months);
  renderMetrics(stats);
  renderBars(stats);
  renderAccounts(stats.accountRows);
  renderTransactions(stats.filteredTransactions);
  renderControls();
}

function renderNotice() {
  elements.noticePanel.textContent = state.notice;
  elements.noticePanel.classList.toggle("hidden", !state.notice);
}

function renderStatus() {
  const label =
    state.saveState === "cloud"
      ? "Cloud saved"
      : state.saveState === "saving"
        ? "Saving"
        : state.saveState === "loading"
          ? "Loading"
          : "Local fallback";

  elements.saveStatus.textContent = label;
  elements.saveStatus.className = `status-pill status-${state.saveState}`;
}

function renderMonthSelect(months) {
  elements.monthSelect.disabled = months.length === 0;
  elements.monthSelect.innerHTML =
    months.length === 0
      ? `<option>No data</option>`
      : months
          .map(
            (month) =>
              `<option value="${month}"${month === state.selectedMonth ? " selected" : ""}>${formatMonth(month)}</option>`
          )
          .join("");
}

function renderMetrics(stats) {
  const assignedShare =
    Math.abs(stats.totalSpending) > 0
      ? stats.assignedSpending / stats.totalSpending
      : 0;
  const debtCount = stats.debtRows.reduce((sum, row) => sum + row.count, 0);
  const personCards = PEOPLE.map((person) => {
    const row = stats.spendingRows.find((item) => item.id === person);
    return `
      <article class="metric-card">
        <span>${person}</span>
        <strong>${formatCurrency(row?.amount ?? 0)}</strong>
        <small>${row?.count ?? 0} assigned transactions</small>
      </article>
    `;
  }).join("");

  elements.metricGrid.innerHTML = `
    <article class="metric-card metric-primary">
      <span>Net spending</span>
      <strong>${formatCurrency(stats.totalSpending)}</strong>
      <small>${stats.monthTransactions.length.toLocaleString()} transactions</small>
    </article>
    <article class="metric-card">
      <span>Assigned spend</span>
      <strong>${formatCurrency(stats.assignedSpending)}</strong>
      <small>${percentFormat.format(assignedShare)} of net spending</small>
    </article>
    ${personCards}
    <article class="metric-card metric-payment">
      <span>Debt payments</span>
      <strong>${formatCurrency(stats.debtTotal)}</strong>
      <small>${debtCount} payment rows</small>
    </article>
  `;
}

function renderBars(stats) {
  const maxSpending = Math.max(
    1,
    ...stats.spendingRows.map((row) => Math.abs(row.amount))
  );
  const maxPaymentKind = Math.max(
    1,
    ...stats.paymentKindRows.map((row) => row.amount)
  );

  elements.spendingTitle.textContent = `${formatMonth(state.selectedMonth)} by person`;
  elements.dataRange.textContent = state.transactions.length
    ? `${state.transactions.length.toLocaleString()} rows through ${stats.latestDate}`
    : "No rows loaded";
  elements.spendingBars.innerHTML = stats.spendingRows
    .map((row) => barRowHtml(row, maxSpending))
    .join("");
  elements.debtOwnerBars.innerHTML = stats.debtRows
    .map((row) => barRowHtml(row, Math.max(1, stats.debtTotal), stats.debtTotal))
    .join("");
  elements.paymentKindBars.innerHTML = stats.paymentKindRows
    .map((row) => barRowHtml(row, maxPaymentKind))
    .join("");
}

function renderAccounts(accountRows) {
  if (accountRows.length === 0) {
    elements.accountRows.innerHTML = `<tr><td class="empty-cell" colspan="5">No accounts found</td></tr>`;
    return;
  }

  elements.accountRows.innerHTML = accountRows
    .map(
      (account) => `
        <tr>
          <td>
            <strong>${escapeHtml(account.accountName || "Manual")}</strong>
            <span class="subtle">${
              account.accountNumber
                ? `Account ${escapeHtml(account.accountNumber)}`
                : "No account number"
            }</span>
          </td>
          <td>${escapeHtml(account.institutionName || "Manual")}</td>
          <td><span class="type-badge">${escapeHtml(account.accountType)}</span></td>
          <td>
            <strong>${formatCurrency(account.monthlyPayment)}</strong>
            <span class="subtle">${account.monthlyPaymentCount} rows</span>
          </td>
          <td>
            <select class="select-control compact-select" data-account-owner="${escapeHtml(account.id)}">
              ${optionsHtml(ACCOUNT_OWNER_OPTIONS, account.owner)}
            </select>
          </td>
        </tr>
      `
    )
    .join("");
}

function renderTransactions(transactions) {
  if (transactions.length === 0) {
    elements.transactionRows.innerHTML = `<tr><td class="empty-cell" colspan="6">No transactions match this view</td></tr>`;
    return;
  }

  elements.transactionRows.innerHTML = transactions
    .map((transaction) => {
      const person = getTransactionPerson(transaction);
      const amountClass = transaction.amount < 0 ? "amount negative" : "amount";
      const name = transaction.customName || transaction.name || "Unnamed";

      return `
        <tr>
          <td>${formatDate(transaction.date)}</td>
          <td>
            <strong>${escapeHtml(name)}</strong>
            <span class="subtle">${escapeHtml(transaction.description)}</span>
          </td>
          <td>${escapeHtml(transaction.category)}</td>
          <td>
            <strong>${escapeHtml(transaction.accountName)}</strong>
            <span class="subtle">${escapeHtml(transaction.institutionName)}</span>
          </td>
          <td class="${amountClass}">${formatCurrency(transaction.amount, true)}</td>
          <td>
            <select class="select-control compact-select" data-transaction-person="${transaction.id}">
              ${optionsHtml(PERSON_OPTIONS, person)}
            </select>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderControls() {
  elements.personFilter.value = state.personFilter;
  elements.searchControl.value = state.searchTerm;

  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === state.transactionMode);
  });
}

function setTransactionPerson(transactionId, person) {
  const transaction = state.transactions.find((item) => item.id === transactionId);
  if (!transaction || !PERSON_OPTIONS.includes(person)) {
    return;
  }

  const nextPeople = { ...state.settings.transactionPeople };
  if (person === autoPerson(transaction)) {
    delete nextPeople[transaction.id];
  } else {
    nextPeople[transaction.id] = person;
  }

  persistSettings({ ...state.settings, transactionPeople: nextPeople });
}

function setAccountOwner(accountId, owner) {
  if (!ACCOUNT_OWNER_OPTIONS.includes(owner)) {
    return;
  }

  const account = getAccounts().find((item) => item.id === accountId);
  if (!account) {
    return;
  }

  const nextOwners = { ...state.settings.accountOwners };
  if (owner === autoAccountOwner(account)) {
    delete nextOwners[account.id];
  } else {
    nextOwners[account.id] = owner;
  }

  persistSettings({ ...state.settings, accountOwners: nextOwners });
}

function persistSettings(nextSettings) {
  state.settings = normalizeSettings(nextSettings);
  writeLocalSettings(state.settings);
  state.saveState = "saving";
  render();

  fetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ settings: state.settings }),
  })
    .then((response) => {
      state.saveState = response.ok ? "cloud" : "local";
      renderStatus();
    })
    .catch(() => {
      state.saveState = "local";
      renderStatus();
    });
}

function exportSettings() {
  const payload = JSON.stringify(state.settings, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "monthly-breakdown-settings.json";
  anchor.click();
  URL.revokeObjectURL(url);
}

function importSettings(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    try {
      persistSettings(normalizeSettings(JSON.parse(String(reader.result ?? "{}"))));
    } catch {
      state.saveState = "local";
      renderStatus();
    }
  };
  reader.readAsText(file);
  event.target.value = "";
}

function resetSettings() {
  if (!window.confirm("Clear transaction and account ownership overrides?")) {
    return;
  }
  persistSettings(emptySettings());
}

function bindEvents() {
  elements.monthSelect.addEventListener("change", (event) => {
    state.selectedMonth = event.target.value;
    render();
  });

  elements.personFilter.addEventListener("change", (event) => {
    state.personFilter = event.target.value;
    render();
  });

  elements.searchControl.addEventListener("input", (event) => {
    state.searchTerm = event.target.value;
    render();
  });

  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      state.transactionMode = button.dataset.mode;
      render();
    });
  });

  document.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      return;
    }

    if (target.dataset.transactionPerson) {
      setTransactionPerson(target.dataset.transactionPerson, target.value);
    }

    if (target.dataset.accountOwner) {
      setAccountOwner(target.dataset.accountOwner, target.value);
    }
  });

  elements.exportSettings.addEventListener("click", exportSettings);
  elements.importSettingsButton.addEventListener("click", () =>
    elements.importSettings.click()
  );
  elements.importSettings.addEventListener("change", importSettings);
  elements.resetSettings.addEventListener("click", resetSettings);
}

async function loadTransactions() {
  try {
    const response = await fetch("/transactions.csv");
    if (!response.ok) {
      throw new Error("Unable to load transactions.csv");
    }
    state.transactions = toTransactions(await response.text());
  } catch (error) {
    state.notice =
      error instanceof Error ? error.message : "Unable to load transaction data";
  }
}

async function loadSettings() {
  const localSettings = readLocalSettings();
  state.settings = localSettings;
  state.saveState = hasSettings(localSettings) ? "local" : "loading";
  renderStatus();

  try {
    const response = await fetch("/api/settings", { cache: "no-store" });
    if (!response.ok) {
      throw new Error("Settings are local on this browser");
    }

    const payload = await response.json();
    const cloudSettings = normalizeSettings(payload.settings);
    if (payload.source === "d1" || hasSettings(cloudSettings)) {
      state.settings = cloudSettings;
      writeLocalSettings(cloudSettings);
      state.saveState = "cloud";
    } else {
      state.saveState = hasSettings(localSettings) ? "local" : "cloud";
    }
  } catch {
    state.saveState = "local";
  }
}

async function init() {
  bindEvents();
  render();
  await Promise.all([loadTransactions(), loadSettings()]);
  render();
}

init();
