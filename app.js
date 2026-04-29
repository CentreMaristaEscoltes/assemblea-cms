(function () {
  "use strict";

  const STORAGE_KEY = "cmsAssembleaVotingV2";
  const CHANNEL_KEY = "cms-assemblea-live-v2";
  const SESSION_TOKEN_KEY = "cmsAssembleaTokenV2";
  const PROPOSAL_OPTIONS = [
    { id: "yes", label: "Sí" },
    { id: "no", label: "No" },
    { id: "abstention", label: "Abstenció" },
  ];
  const CATEGORY_COLORS = ["#245fc4", "#176b52", "#b86b16", "#c5465b", "#177f85", "#7047c6", "#aa4b0f"];

  let state = loadState();
  let currentView = "admin";
  let toastTimer = null;
  let channel = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const refs = {
    tabs: $$(".tab"),
    views: {
      admin: $("#adminView"),
      register: $("#registerView"),
      vote: $("#voteView"),
      results: $("#resultsView"),
    },
    syncLabel: $("#syncLabel"),
    metricPolls: $("#metricPolls"),
    metricOpen: $("#metricOpen"),
    metricVoters: $("#metricVoters"),
    metricVotes: $("#metricVotes"),
    metricPending: $("#metricPending"),
    categoryForm: $("#categoryForm"),
    categoryGrid: $("#categoryGrid"),
    weightHealth: $("#weightHealth"),
    registrationToggle: $("#registrationToggle"),
    manualVoterForm: $("#manualVoterForm"),
    manualFullName: $("#manualFullName"),
    manualEmail: $("#manualEmail"),
    manualCategory: $("#manualCategory"),
    bulkVoterForm: $("#bulkVoterForm"),
    bulkVoters: $("#bulkVoters"),
    requestList: $("#requestList"),
    pendingRequestsStatus: $("#pendingRequestsStatus"),
    requestForm: $("#requestForm"),
    requestFullName: $("#requestFullName"),
    requestEmail: $("#requestEmail"),
    requestCategory: $("#requestCategory"),
    registrationModeStatus: $("#registrationModeStatus"),
    registrationQueuePreview: $("#registrationQueuePreview"),
    pollForm: $("#pollForm"),
    pollTitle: $("#pollTitle"),
    pollDescription: $("#pollDescription"),
    pollType: $("#pollType"),
    optionEditor: $("#optionEditor"),
    optionInputs: $("#optionInputs"),
    addOptionButton: $("#addOptionButton"),
    closeAllButton: $("#closeAllButton"),
    pollList: $("#pollList"),
    voterSearch: $("#voterSearch"),
    voterTable: $("#voterTable"),
    auditSearch: $("#auditSearch"),
    auditTable: $("#auditTable"),
    exportAuditButton: $("#exportAuditButton"),
    accessForm: $("#accessForm"),
    tokenInput: $("#tokenInput"),
    voterIdentity: $("#voterIdentity"),
    openPollStatus: $("#openPollStatus"),
    openPolls: $("#openPolls"),
    voterHistory: $("#voterHistory"),
    downloadVoterPdfButton: $("#downloadVoterPdfButton"),
    resultsList: $("#resultsList"),
    exportAllButton: $("#exportAllButton"),
    loadDemoButton: $("#loadDemoButton"),
    resetButton: $("#resetButton"),
    toast: $("#toast"),
  };

  init();

  function init() {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    const requestedView = params.get("view");
    if (token) {
      state.currentToken = token.trim().toUpperCase();
      persistSessionToken(state.currentToken);
      currentView = "vote";
    } else {
      state.currentToken = readSessionToken();
    }
    if (requestedView && refs.views[requestedView]) {
      currentView = requestedView;
    }

    refs.tokenInput.value = state.currentToken || "";
    buildOptionInputs(["Candidatura A", "Candidatura B"]);
    bindEvents();
    setupRealtime();
    render();
  }

  function bindEvents() {
    refs.tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        currentView = tab.dataset.view;
        renderViewState();
      });
    });

    refs.pollType.addEventListener("change", renderPollTypeState);

    refs.addOptionButton.addEventListener("click", () => {
      const values = getOptionInputValues();
      if (values.length >= 3) {
        toast("Màxim 3 opcions.");
        return;
      }
      buildOptionInputs([...values, `Candidatura ${String.fromCharCode(65 + values.length)}`]);
    });

    refs.categoryForm.addEventListener("submit", (event) => {
      event.preventDefault();
      saveCategories();
    });

    refs.manualVoterForm.addEventListener("submit", (event) => {
      event.preventDefault();
      addManualVoter();
    });

    refs.bulkVoterForm.addEventListener("submit", (event) => {
      event.preventDefault();
      importBulkVoters();
    });

    refs.requestForm.addEventListener("submit", (event) => {
      event.preventDefault();
      submitRegistrationRequest();
    });

    refs.pollForm.addEventListener("submit", (event) => {
      event.preventDefault();
      createPoll(event.submitter?.value || "draft");
    });

    refs.closeAllButton.addEventListener("click", closeAllOpenPolls);
    refs.exportAuditButton.addEventListener("click", exportAuditCsv);
    refs.accessForm.addEventListener("submit", (event) => {
      event.preventDefault();
      loginVoter();
    });
    refs.downloadVoterPdfButton.addEventListener("click", downloadCurrentVoterPdf);
    refs.exportAllButton.addEventListener("click", exportAllData);
    refs.loadDemoButton.addEventListener("click", loadDemo);
    refs.resetButton.addEventListener("click", resetData);
    refs.voterSearch.addEventListener("input", renderVoterTable);
    refs.auditSearch.addEventListener("input", renderAuditTable);

    refs.requestList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-request-action]");
      if (!button) return;
      handleRequestAction(button.dataset.requestAction, button.dataset.requestId);
    });

    refs.pollList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-poll-action]");
      if (!button) return;
      handlePollAction(button.dataset.pollAction, button.dataset.pollId);
    });

    refs.voterTable.addEventListener("click", (event) => {
      const button = event.target.closest("[data-voter-action]");
      if (!button) return;
      handleVoterAction(button.dataset.voterAction, button.dataset.voterId);
    });

    refs.openPolls.addEventListener("submit", (event) => {
      const form = event.target.closest("[data-vote-form]");
      if (!form) return;
      event.preventDefault();
      submitVote(form.dataset.voteForm, new FormData(form).get("choice"));
    });

    refs.resultsList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-result-export]");
      if (!button) return;
      exportPollResults(button.dataset.resultExport);
    });
  }

  function setupRealtime() {
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(CHANNEL_KEY);
      channel.onmessage = (event) => {
        if (event.data?.type === "sync") {
          refreshFromStorage();
        }
      };
      refs.syncLabel.textContent = "Local + directe";
    } else {
      refs.syncLabel.textContent = "Local";
    }

    window.addEventListener("storage", (event) => {
      if (event.key === STORAGE_KEY) {
        refreshFromStorage();
      }
    });
  }

  function refreshFromStorage() {
    const next = loadState();
    if (next.updatedAt !== state.updatedAt) {
      next.currentToken = readSessionToken();
      state = next;
      render();
    }
  }

  function createDefaultCategories() {
    return Array.from({ length: 7 }, (_, index) => ({
      id: `cat_${index + 1}`,
      name: `Categoria ${index + 1}`,
      weight: 0,
      color: CATEGORY_COLORS[index],
    }));
  }

  function createEmptyState() {
    return {
      version: 2,
      updatedAt: Date.now(),
      registrationOpen: true,
      currentToken: "",
      categories: createDefaultCategories(),
      voters: [],
      registrationRequests: [],
      polls: [],
      ballots: [],
    };
  }

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!saved || typeof saved !== "object") return createEmptyState();
      const base = createEmptyState();
      const categories = Array.isArray(saved.categories) && saved.categories.length === 7
        ? saved.categories.map((category, index) => ({
            id: category.id || `cat_${index + 1}`,
            name: category.name || `Categoria ${index + 1}`,
            weight: toNumber(category.weight),
            color: category.color || CATEGORY_COLORS[index],
          }))
        : base.categories;
      return {
        ...base,
        ...saved,
        categories,
        voters: Array.isArray(saved.voters) ? saved.voters : [],
        registrationRequests: Array.isArray(saved.registrationRequests) ? saved.registrationRequests : [],
        polls: Array.isArray(saved.polls) ? saved.polls : [],
        ballots: Array.isArray(saved.ballots) ? saved.ballots : [],
      };
    } catch (error) {
      return createEmptyState();
    }
  }

  function syncState() {
    state.updatedAt = Date.now();
    const { currentToken, ...sharedState } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...sharedState, currentToken: "" }));
    if (channel) {
      channel.postMessage({ type: "sync", updatedAt: state.updatedAt });
    }
    render();
  }

  function render() {
    renderViewState();
    renderSummary();
    renderCategoryEditor();
    renderCategorySelectors();
    renderRequests();
    renderPollTypeState();
    renderPollList();
    renderVoterTable();
    renderAuditTable();
    renderRegister();
    renderVote();
    renderResults();
  }

  function renderViewState() {
    refs.tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.view === currentView));
    Object.entries(refs.views).forEach(([name, view]) => {
      view.classList.toggle("active", name === currentView);
    });
  }

  function renderSummary() {
    refs.metricPolls.textContent = state.polls.length;
    refs.metricOpen.textContent = state.polls.filter((poll) => poll.status === "open").length;
    refs.metricVoters.textContent = getActiveVoters().length;
    refs.metricVotes.textContent = state.ballots.length;
    refs.metricPending.textContent = getPendingRequests().length;
  }

  function renderCategoryEditor() {
    const summary = getCurrentCategorySummary();
    refs.categoryGrid.innerHTML = state.categories
      .map((category) => {
        const stats = summary.find((item) => item.id === category.id);
        return `
          <div class="category-row">
            <div class="category-name-wrap">
              <span class="swatch" style="background:${escapeHtml(category.color)}"></span>
              <input type="text" maxlength="60" value="${escapeHtml(category.name)}" data-category-name="${category.id}" aria-label="Nom de categoria" />
            </div>
            <input type="number" step="0.01" min="0" max="100" value="${toNumber(category.weight).toFixed(2)}" data-category-weight="${category.id}" aria-label="Pes categoria" />
            <span class="category-meta">${stats.count}</span>
            <span class="category-meta">${formatPercent(stats.unitWeight)}</span>
          </div>
        `;
      })
      .join("");

    const totalWeight = summary.reduce((acc, item) => acc + item.weight, 0);
    refs.weightHealth.textContent = `${formatPercent(totalWeight)}`;
    refs.weightHealth.className = `mini-status ${Math.abs(totalWeight - 100) < 0.01 ? "ok" : "warn"}`;
    refs.registrationToggle.checked = Boolean(state.registrationOpen);
  }

  function renderCategorySelectors() {
    const options = state.categories
      .map((category) => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}</option>`)
      .join("");
    refs.manualCategory.innerHTML = options;
    refs.requestCategory.innerHTML = options;
  }

  function renderRequests() {
    const pending = getPendingRequests();
    refs.pendingRequestsStatus.textContent = pending.length ? `${pending.length} pendents` : "0 pendents";
    refs.pendingRequestsStatus.className = `mini-status ${pending.length ? "warn" : "ok"}`;

    if (!state.registrationRequests.length) {
      refs.requestList.innerHTML = emptyState("Sense sol·licituds.");
      return;
    }

    refs.requestList.innerHTML = state.registrationRequests
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((request) => {
        const category = getCategoryName(request.categoryId);
        const statusClass =
          request.status === "pending" ? "draft" : request.status === "approved" ? "open" : "closed";
        return `
          <article class="list-row">
            <div class="row-main">
              <div class="row-copy">
                <h4>${escapeHtml(request.fullName)}</h4>
                <p>${escapeHtml(request.email)} · ${escapeHtml(category)} · ${formatDate(request.createdAt)}</p>
              </div>
              <div class="table-actions">
                <span class="status-pill ${statusClass}">${statusLabel(request.status)}</span>
                ${
                  request.status === "pending"
                    ? `
                      <button class="secondary-button" type="button" data-request-action="approve" data-request-id="${request.id}">
                        ${icon("m5 12 4 4L19 6")}
                        Aprova
                      </button>
                      <button class="ghost-button danger" type="button" data-request-action="reject" data-request-id="${request.id}">
                        ${icon("M6 12h12")}
                        Rebutja
                      </button>
                    `
                    : ""
                }
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderPollTypeState() {
    refs.optionEditor.classList.toggle("hidden", refs.pollType.value !== "election");
  }

  function renderPollList() {
    if (!state.polls.length) {
      refs.pollList.innerHTML = emptyState("Encara no hi ha votacions creades.");
      return;
    }

    refs.pollList.innerHTML = state.polls
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((poll) => {
        const ballots = getBallotsForPoll(poll.id);
        const emittedWeight = sum(ballots.map((ballot) => ballot.weight));
        const eligibleCount = poll.snapshot?.eligibleVoterIds?.length || 0;
        return `
          <article class="list-row">
            <div class="row-main">
              <div class="row-copy">
                <div class="meta-row">
                  <h4>${escapeHtml(poll.title)}</h4>
                  <span class="status-pill ${poll.status}">${statusLabel(poll.status)}</span>
                  <span class="badge">${poll.type === "proposal" ? "Sí / No / Abstenció" : "Opcions + Abstenció"}</span>
                </div>
                ${poll.description ? `<p>${escapeHtml(poll.description)}</p>` : ""}
                <div class="inline-stats poll-meta">
                  <span class="mini-status">cens: ${eligibleCount}</span>
                  <span class="mini-status">vots: ${ballots.length}</span>
                  <span class="mini-status">pes emès: ${formatPercent(emittedWeight)}</span>
                  ${
                    poll.openedAt
                      ? `<span class="mini-status">${poll.status === "closed" ? "tancada" : "oberta"} ${formatDate(poll.status === "closed" ? poll.closedAt : poll.openedAt)}</span>`
                      : ""
                  }
                </div>
                ${renderPollInlineTotals(poll)}
              </div>
              <div class="table-actions">
                ${
                  poll.status !== "open"
                    ? `
                      <button class="secondary-button" type="button" data-poll-action="open" data-poll-id="${poll.id}">
                        ${icon("M9 18 15 12 9 6")}
                        Obre
                      </button>
                    `
                    : `
                      <button class="secondary-button" type="button" data-poll-action="close" data-poll-id="${poll.id}">
                        ${icon("M7 7h10v10H7z")}
                        Tanca
                      </button>
                    `
                }
                ${
                  poll.status === "closed"
                    ? `
                      <button class="secondary-button" type="button" data-poll-action="reopen" data-poll-id="${poll.id}">
                        ${icon("M4 12a8 8 0 0 1 13-6m3 0v6h-6")}
                        Reobre
                      </button>
                    `
                    : ""
                }
                <button class="secondary-button" type="button" data-poll-action="export" data-poll-id="${poll.id}">
                  ${icon("M12 3v12m0 0 4-4m-4 4-4-4M5 21h14")}
                  CSV
                </button>
                <button class="ghost-button danger" type="button" data-poll-action="delete" data-poll-id="${poll.id}">
                  ${icon("M6 7h12M9 7V5h6v2m-8 0 1 13h8l1-13")}
                  Esborra
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderPollInlineTotals(poll) {
    const totals = getPollOptionTotals(poll);
    if (!totals.length) return "";
    return `
      <div class="poll-totals">
        ${totals
          .map((item) => {
            const width = Math.max(item.weight, item.count ? 2 : 0);
            return `
              <div class="total-line">
                <strong>${escapeHtml(item.label)}</strong>
                <div class="bar-track"><div class="bar" style="width:${Math.min(width, 100)}%"></div></div>
                <span>${item.count} vots</span>
                <span>${formatPercent(item.weight)}</span>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function renderVoterTable() {
    const search = refs.voterSearch.value.trim().toLowerCase();
    const voters = state.voters
      .slice()
      .sort((a, b) => a.fullName.localeCompare(b.fullName, "ca"))
      .filter((voter) => {
        if (!search) return true;
        const haystack = [voter.fullName, voter.email, voter.token, getCategoryName(voter.categoryId)]
          .join(" ")
          .toLowerCase();
        return haystack.includes(search);
      });

    if (!voters.length) {
      refs.voterTable.innerHTML = `
        <tr><td colspan="8" class="muted">Sense votants.</td></tr>
      `;
      return;
    }

    const summary = getCurrentCategorySummary();
    refs.voterTable.innerHTML = voters
      .map((voter) => {
        const stats = summary.find((item) => item.id === voter.categoryId);
        const votes = state.ballots.filter((ballot) => ballot.voterId === voter.id).length;
        return `
          <tr>
            <td>${escapeHtml(voter.fullName)}</td>
            <td>${escapeHtml(voter.email)}</td>
            <td>${escapeHtml(getCategoryName(voter.categoryId))}</td>
            <td>${formatPercent(stats?.unitWeight || 0)}</td>
            <td><code>${escapeHtml(voter.token)}</code></td>
            <td><span class="status-pill ${voter.status === "active" ? "open" : "closed"}">${voter.status === "active" ? "Actiu" : "Inactiu"}</span></td>
            <td>${votes}</td>
            <td>
              <div class="table-actions">
                <button class="secondary-button" type="button" data-voter-action="copy" data-voter-id="${voter.id}">
                  ${icon("M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1")}
                  Link
                </button>
                <button class="ghost-button ${voter.status === "active" ? "danger" : ""}" type="button" data-voter-action="toggle" data-voter-id="${voter.id}">
                  ${icon(voter.status === "active" ? "M6 12h12" : "m5 12 4 4L19 6")}
                  ${voter.status === "active" ? "Desactiva" : "Activa"}
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderAuditTable() {
    const search = refs.auditSearch.value.trim().toLowerCase();
    const ballots = state.ballots
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .filter((ballot) => {
        if (!search) return true;
        const haystack = [
          ballot.pollTitle,
          ballot.voterName,
          ballot.email,
          ballot.categoryName,
          ballot.choiceLabel,
          ballot.receipt,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(search);
      });

    if (!ballots.length) {
      refs.auditTable.innerHTML = `<tr><td colspan="7" class="muted">Sense vots.</td></tr>`;
      return;
    }

    refs.auditTable.innerHTML = ballots
      .map(
        (ballot) => `
          <tr>
            <td>${escapeHtml(ballot.pollTitle)}</td>
            <td>${escapeHtml(ballot.voterName)}</td>
            <td>${escapeHtml(ballot.categoryName)}</td>
            <td>${escapeHtml(ballot.choiceLabel)}</td>
            <td>${formatPercent(ballot.weight)}</td>
            <td>${formatDate(ballot.createdAt)}</td>
            <td><code>${escapeHtml(ballot.receipt)}</code></td>
          </tr>
        `,
      )
      .join("");
  }

  function renderRegister() {
    refs.registrationModeStatus.textContent = state.registrationOpen ? "Obert" : "Tancat";
    refs.registrationModeStatus.className = `mini-status ${state.registrationOpen ? "ok" : "danger"}`;

    const pending = getPendingRequests();
    const approved = state.registrationRequests.filter((request) => request.status === "approved").length;
    const byCategory = getPendingCategoryCounts();
    refs.registrationQueuePreview.innerHTML = `
      <article>
        <strong>${pending.length}</strong>
        <span>pendents</span>
      </article>
      <article>
        <strong>${approved}</strong>
        <span>aprovades</span>
      </article>
      ${byCategory
        .map(
          (item) => `
            <article>
              <strong>${escapeHtml(item.name)}</strong>
              <span>${item.count} pendents</span>
            </article>
          `,
        )
        .join("")}
    `;
  }

  function renderVote() {
    const token = state.currentToken || refs.tokenInput.value.trim().toUpperCase();
    refs.tokenInput.value = token;
    refs.downloadVoterPdfButton.disabled = true;

    if (!token) {
      refs.voterIdentity.innerHTML = "";
      refs.openPollStatus.textContent = "Sense accés";
      refs.openPolls.innerHTML = emptyState("Introdueix el teu codi personal.");
      refs.voterHistory.innerHTML = emptyState("Els teus vots apareixeran aquí.");
      return;
    }

    const voter = state.voters.find((item) => item.token === token);
    if (!voter || voter.status !== "active") {
      refs.voterIdentity.innerHTML = `
        <div class="identity-card">
          <strong>Codi no disponible.</strong>
          <span class="muted">Revisa l'enllaç o demana un nou accés.</span>
        </div>
      `;
      refs.openPollStatus.textContent = "Accés invàlid";
      refs.openPolls.innerHTML = emptyState("No hi ha votacions habilitades amb aquest codi.");
      refs.voterHistory.innerHTML = emptyState("No hi ha historial per aquest accés.");
      return;
    }

    const currentUnit = getCurrentCategorySummary().find((item) => item.id === voter.categoryId)?.unitWeight || 0;
    refs.voterIdentity.innerHTML = `
      <div class="identity-card">
        <div class="identity-grid">
          <div class="identity-item">
            <span>Votant</span>
            <strong>${escapeHtml(voter.fullName)}</strong>
          </div>
          <div class="identity-item">
            <span>Correu</span>
            <strong>${escapeHtml(voter.email)}</strong>
          </div>
          <div class="identity-item">
            <span>Categoria</span>
            <strong>${escapeHtml(getCategoryName(voter.categoryId))}</strong>
          </div>
          <div class="identity-item">
            <span>Pes actual</span>
            <strong>${formatPercent(currentUnit)}</strong>
          </div>
        </div>
      </div>
    `;

    const openPolls = state.polls
      .filter((poll) => poll.status === "open" && isVoterEligibleForPoll(voter.id, poll))
      .sort((a, b) => new Date(b.openedAt || b.createdAt) - new Date(a.openedAt || a.createdAt));

    refs.openPollStatus.textContent = `${openPolls.length} obertes`;
    refs.openPolls.innerHTML = openPolls.length
      ? openPolls.map((poll) => renderVoteCard(poll, voter.id)).join("")
      : emptyState("Ara mateix no tens votacions obertes.");

    const history = state.ballots
      .filter((ballot) => ballot.voterId === voter.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    refs.voterHistory.innerHTML = history.length
      ? history
          .map(
            (ballot) => `
              <article class="list-row">
                <div class="row-main">
                  <div class="row-copy">
                    <h4>${escapeHtml(ballot.pollTitle)}</h4>
                    <p>${escapeHtml(ballot.choiceLabel)} · ${escapeHtml(ballot.categoryName)} · ${formatDate(ballot.createdAt)}</p>
                  </div>
                  <div class="summary-tags">
                    <span class="mini-status">${formatPercent(ballot.weight)}</span>
                    <code>${escapeHtml(ballot.receipt)}</code>
                  </div>
                </div>
              </article>
            `,
          )
          .join("")
      : emptyState("Encara no has emès cap vot.");

    refs.downloadVoterPdfButton.disabled = history.length === 0;
  }

  function renderVoteCard(poll, voterId) {
    const ballot = getBallotForPollAndVoter(poll.id, voterId);
    const snapshotCategory = getPollCategorySnapshot(poll, getVoterById(voterId)?.categoryId);
    const unitWeight = snapshotCategory?.unitWeight || 0;

    if (ballot) {
      return `
        <article class="vote-card">
          <div class="row-copy">
            <div class="meta-row">
              <h4>${escapeHtml(poll.title)}</h4>
              <span class="status-pill open">Vot emès</span>
            </div>
            ${poll.description ? `<p>${escapeHtml(poll.description)}</p>` : ""}
            <div class="vote-foot">
              <span class="vote-note">${escapeHtml(ballot.choiceLabel)} · ${formatPercent(ballot.weight)}</span>
              <code>${escapeHtml(ballot.receipt)}</code>
            </div>
          </div>
        </article>
      `;
    }

    return `
      <article class="vote-card">
        <form data-vote-form="${poll.id}">
          <div class="row-copy">
            <div class="meta-row">
              <h4>${escapeHtml(poll.title)}</h4>
              <span class="status-pill open">Oberta</span>
            </div>
            ${poll.description ? `<p>${escapeHtml(poll.description)}</p>` : ""}
          </div>
          <div class="choice-grid">
            ${getOptionsForPoll(poll)
              .map(
                (option, index) => `
                  <label class="choice">
                    <input type="radio" name="choice" value="${escapeHtml(option.id)}" ${index === 0 ? "required" : ""} />
                    <span>${escapeHtml(option.label)}</span>
                  </label>
                `,
              )
              .join("")}
          </div>
          <div class="vote-foot">
            <span class="vote-note">Pes del teu vot en aquesta votació: ${formatPercent(unitWeight)}</span>
            <button class="primary-button" type="submit">
              ${icon("m5 12 4 4L19 6")}
              Emet vot
            </button>
          </div>
        </form>
      </article>
    `;
  }

  function renderResults() {
    if (!state.polls.length) {
      refs.resultsList.innerHTML = emptyState("Sense votacions.");
      return;
    }

    refs.resultsList.innerHTML = state.polls
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .map((poll) => renderResultPanel(poll))
      .join("");
  }

  function renderResultPanel(poll) {
    const ballots = getBallotsForPoll(poll.id);
    const totals = getPollOptionTotals(poll);
    const emittedWeight = sum(ballots.map((ballot) => ballot.weight));
    const eligible = poll.snapshot?.eligibleVoterIds?.length || 0;
    const categories = getPollCategoryBreakdown(poll);

    return `
      <section class="panel">
        <div class="panel-head">
          <div class="row-copy">
            <div class="meta-row">
              <h3>${escapeHtml(poll.title)}</h3>
              <span class="status-pill ${poll.status}">${statusLabel(poll.status)}</span>
            </div>
            ${poll.description ? `<p>${escapeHtml(poll.description)}</p>` : ""}
          </div>
          <button class="secondary-button" type="button" data-result-export="${poll.id}">
            ${icon("M12 3v12m0 0 4-4m-4 4-4-4M5 21h14")}
            CSV
          </button>
        </div>

        <div class="result-kpis">
          <article class="flat-tile"><strong>${eligible}</strong><span>votants habilitats</span></article>
          <article class="flat-tile"><strong>${ballots.length}</strong><span>vots emesos</span></article>
          <article class="flat-tile"><strong>${formatPercent(emittedWeight)}</strong><span>pes emès</span></article>
          <article class="flat-tile"><strong>${formatPercent(sum(categories.map((item) => item.totalCategoryWeight)))}</strong><span>pes censat</span></article>
        </div>

        <div class="option-summary-grid result-section">
          ${totals
            .map(
              (item) => `
                <article class="flat-tile">
                  <strong>${escapeHtml(item.label)}</strong>
                  <span>${item.count} vots · ${formatPercent(item.weight)}</span>
                  <div class="poll-totals">
                    <div class="total-line">
                      <strong>Pes</strong>
                      <div class="bar-track"><div class="bar" style="width:${Math.min(item.weight, 100)}%"></div></div>
                      <span>${formatPercent(item.weight)}</span>
                      <span>${item.count}</span>
                    </div>
                  </div>
                </article>
              `,
            )
            .join("")}
        </div>

        <div class="result-section">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Categoria</th>
                  <th>Pes categoria</th>
                  <th>Cens</th>
                  <th>Pes/vot</th>
                  <th>Vots emesos</th>
                  <th>Pes emès</th>
                  <th>Repartiment</th>
                </tr>
              </thead>
              <tbody>
                ${categories
                  .map(
                    (item) => `
                      <tr>
                        <td>${escapeHtml(item.name)}</td>
                        <td>${formatPercent(item.totalCategoryWeight)}</td>
                        <td>${item.censusCount}</td>
                        <td>${formatPercent(item.unitWeight)}</td>
                        <td>${item.count}</td>
                        <td>${formatPercent(item.emittedWeight)}</td>
                        <td>${escapeHtml(item.breakdownLabel)}</td>
                      </tr>
                    `,
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        <details class="details-block">
          <summary>Vots individuals (${ballots.length})</summary>
          <div class="details-body">
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Votant</th>
                    <th>Correu</th>
                    <th>Categoria</th>
                    <th>Opció</th>
                    <th>Pes</th>
                    <th>Data</th>
                    <th>Comprovant</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    ballots.length
                      ? ballots
                          .slice()
                          .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
                          .map(
                            (ballot) => `
                              <tr>
                                <td>${escapeHtml(ballot.voterName)}</td>
                                <td>${escapeHtml(ballot.email)}</td>
                                <td>${escapeHtml(ballot.categoryName)}</td>
                                <td>${escapeHtml(ballot.choiceLabel)}</td>
                                <td>${formatPercent(ballot.weight)}</td>
                                <td>${formatDate(ballot.createdAt)}</td>
                                <td><code>${escapeHtml(ballot.receipt)}</code></td>
                              </tr>
                            `,
                          )
                          .join("")
                      : `<tr><td colspan="7" class="muted">Sense vots.</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        </details>
      </section>
    `;
  }

  function saveCategories() {
    const nextCategories = state.categories.map((category) => ({
      ...category,
      name: $(`[data-category-name="${category.id}"]`)?.value.trim() || category.name,
      weight: toNumber($(`[data-category-weight="${category.id}"]`)?.value),
    }));

    const total = sum(nextCategories.map((category) => category.weight));
    if (nextCategories.some((category) => !category.name)) {
      toast("Cada categoria necessita nom.");
      return;
    }
    if (Math.abs(total - 100) > 0.01) {
      toast("El pes total de categories ha de ser 100%.");
      return;
    }

    state.categories = nextCategories;
    state.registrationOpen = refs.registrationToggle.checked;
    syncState();
    toast("Categories desades.");
  }

  function addManualVoter() {
    const fullName = refs.manualFullName.value.trim();
    const email = refs.manualEmail.value.trim().toLowerCase();
    const categoryId = refs.manualCategory.value;

    const result = addVoter({
      fullName,
      email,
      categoryId,
      source: "manual",
    });
    if (!result.ok) {
      toast(result.message);
      return;
    }

    refs.manualVoterForm.reset();
    renderCategorySelectors();
    syncState();
    toast("Votant afegit.");
  }

  function importBulkVoters() {
    const lines = refs.bulkVoters.value
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    if (!lines.length) {
      toast("No hi ha línies per importar.");
      return;
    }

    let added = 0;
    let skipped = 0;
    lines.forEach((line) => {
      const parts = line.split(/[;,\t|]/).map((part) => part.trim()).filter(Boolean);
      if (parts.length < 3) {
        skipped += 1;
        return;
      }
      const [fullName, emailRaw, categoryRaw] = parts;
      const categoryId = resolveCategoryId(categoryRaw);
      if (!categoryId) {
        skipped += 1;
        return;
      }
      const result = addVoter({
        fullName,
        email: emailRaw.toLowerCase(),
        categoryId,
        source: "bulk",
      });
      if (result.ok) {
        added += 1;
      } else {
        skipped += 1;
      }
    });

    refs.bulkVoters.value = "";
    syncState();
    toast(`Importats ${added}. Omesos ${skipped}.`);
  }

  function submitRegistrationRequest() {
    if (!state.registrationOpen) {
      toast("Les altes estan tancades.");
      return;
    }

    const fullName = refs.requestFullName.value.trim();
    const email = refs.requestEmail.value.trim().toLowerCase();
    const categoryId = refs.requestCategory.value;

    if (!fullName || !email || !categoryId) {
      toast("Falten dades.");
      return;
    }
    if (emailExists(email)) {
      toast("Aquest correu ja existeix al cens o en una sol·licitud.");
      return;
    }

    state.registrationRequests.push({
      id: makeId("request"),
      fullName,
      email,
      categoryId,
      status: "pending",
      createdAt: new Date().toISOString(),
    });

    refs.requestForm.reset();
    syncState();
    toast("Sol·licitud enviada.");
  }

  function handleRequestAction(action, requestId) {
    const request = state.registrationRequests.find((item) => item.id === requestId);
    if (!request) return;

    if (action === "approve") {
    const result = addVoter({
      fullName: request.fullName,
      email: request.email,
      categoryId: request.categoryId,
      source: "request",
      ignoreRequestId: request.id,
    });
      if (!result.ok) {
        toast(result.message);
        return;
      }
      request.status = "approved";
      request.approvedAt = new Date().toISOString();
      syncState();
      toast("Alta aprovada.");
      return;
    }

    if (action === "reject") {
      request.status = "rejected";
      request.rejectedAt = new Date().toISOString();
      syncState();
      toast("Alta rebutjada.");
    }
  }

  function createPoll(mode) {
    const title = refs.pollTitle.value.trim();
    const description = refs.pollDescription.value.trim();
    const type = refs.pollType.value;
    const options =
      type === "proposal"
        ? PROPOSAL_OPTIONS
        : [
            ...getOptionInputValues().map((label) => ({ id: slugify(label), label })),
            { id: "abstention", label: "Abstenció" },
          ];

    if (!title) {
      toast("Falta el títol.");
      return;
    }

    if (type === "election" && options.length < 2) {
      toast("Cal com a mínim una opció més Abstenció.");
      return;
    }

    const poll = {
      id: makeId("poll"),
      title,
      description,
      type,
      status: "draft",
      options,
      snapshot: null,
      createdAt: new Date().toISOString(),
      openedAt: null,
      closedAt: null,
    };

    state.polls.unshift(poll);
    refs.pollForm.reset();
    buildOptionInputs(["Candidatura A", "Candidatura B"]);
    renderPollTypeState();

    if (mode === "open") {
      const result = openPoll(poll.id);
      if (!result.ok) {
        state.polls = state.polls.filter((item) => item.id !== poll.id);
        toast(result.message);
        return;
      }
    }

    syncState();
    toast(mode === "open" ? "Votació creada i oberta." : "Votació creada.");
  }

  function openPoll(pollId) {
    const poll = state.polls.find((item) => item.id === pollId);
    if (!poll) return { ok: false, message: "Votació no trobada." };

    const totalWeight = sum(state.categories.map((category) => toNumber(category.weight)));
    if (Math.abs(totalWeight - 100) > 0.01) {
      return { ok: false, message: "Configura les categories a 100% abans d'obrir." };
    }

    if (!poll.snapshot) {
      const activeVoters = getActiveVoters();
      if (!activeVoters.length) {
        return { ok: false, message: "No hi ha cens actiu per obrir la votació." };
      }
      poll.snapshot = createPollSnapshot(activeVoters, state.categories);
    }

    poll.status = "open";
    poll.openedAt = poll.openedAt || new Date().toISOString();
    poll.closedAt = null;
    return { ok: true };
  }

  function handlePollAction(action, pollId) {
    const poll = state.polls.find((item) => item.id === pollId);
    if (!poll) return;

    if (action === "open") {
      const result = openPoll(pollId);
      if (!result.ok) {
        toast(result.message);
        return;
      }
      syncState();
      toast("Votació oberta.");
      return;
    }

    if (action === "close") {
      poll.status = "closed";
      poll.closedAt = new Date().toISOString();
      syncState();
      toast("Votació tancada.");
      return;
    }

    if (action === "reopen") {
      poll.status = "open";
      poll.closedAt = null;
      syncState();
      toast("Votació reoberta.");
      return;
    }

    if (action === "delete") {
      const confirmed = window.confirm("Vols esborrar la votació i tots els seus vots?");
      if (!confirmed) return;
      state.polls = state.polls.filter((item) => item.id !== pollId);
      state.ballots = state.ballots.filter((ballot) => ballot.pollId !== pollId);
      syncState();
      toast("Votació esborrada.");
      return;
    }

    if (action === "export") {
      exportPollResults(pollId);
    }
  }

  function closeAllOpenPolls() {
    const openPolls = state.polls.filter((poll) => poll.status === "open");
    if (!openPolls.length) {
      toast("No hi ha votacions obertes.");
      return;
    }
    openPolls.forEach((poll) => {
      poll.status = "closed";
      poll.closedAt = new Date().toISOString();
    });
    syncState();
    toast(`${openPolls.length} votacions tancades.`);
  }

  function handleVoterAction(action, voterId) {
    const voter = getVoterById(voterId);
    if (!voter) return;

    if (action === "copy") {
      copyText(makeVoterLink(voter.token));
      return;
    }

    if (action === "toggle") {
      voter.status = voter.status === "active" ? "inactive" : "active";
      syncState();
      toast(voter.status === "active" ? "Votant reactivat." : "Votant desactivat.");
    }
  }

  function loginVoter() {
    state.currentToken = refs.tokenInput.value.trim().toUpperCase();
    persistSessionToken(state.currentToken);
    renderVote();
  }

  function submitVote(pollId, choiceId) {
    const voter = state.voters.find((item) => item.token === state.currentToken && item.status === "active");
    if (!voter) {
      toast("Accés no disponible.");
      return;
    }
    if (!choiceId) {
      toast("Selecciona una opció.");
      return;
    }

    const poll = state.polls.find((item) => item.id === pollId && item.status === "open");
    if (!poll) {
      toast("La votació ja no és oberta.");
      return;
    }
    if (!isVoterEligibleForPoll(voter.id, poll)) {
      toast("Aquest votant no forma part del cens d'aquesta votació.");
      return;
    }
    if (getBallotForPollAndVoter(poll.id, voter.id)) {
      toast("Ja has votat aquesta proposta.");
      return;
    }

    const option = getOptionsForPoll(poll).find((item) => item.id === choiceId);
    const categorySnapshot = getPollCategorySnapshot(poll, voter.categoryId);
    const weight = categorySnapshot?.unitWeight || 0;
    const receipt = makeReceipt();

    state.ballots.push({
      id: makeId("ballot"),
      pollId: poll.id,
      pollTitle: poll.title,
      voterId: voter.id,
      voterName: voter.fullName,
      email: voter.email,
      categoryId: voter.categoryId,
      categoryName: categorySnapshot?.name || getCategoryName(voter.categoryId),
      choiceId,
      choiceLabel: option?.label || choiceId,
      weight,
      categoryWeight: categorySnapshot?.totalCategoryWeight || 0,
      unitWeight: categorySnapshot?.unitWeight || 0,
      receipt,
      createdAt: new Date().toISOString(),
    });

    syncState();
    toast(`Vot registrat. ${receipt}`);
  }

  function downloadCurrentVoterPdf() {
    const voter = state.voters.find((item) => item.token === state.currentToken);
    if (!voter) {
      toast("Cap votant actiu.");
      return;
    }
    const ballots = state.ballots
      .filter((ballot) => ballot.voterId === voter.id)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    if (!ballots.length) {
      toast("Aquest votant encara no ha votat.");
      return;
    }

    const lines = [
      `Votant: ${voter.fullName}`,
      `Correu: ${voter.email}`,
      `Categoria: ${getCategoryName(voter.categoryId)}`,
      `Codi: ${voter.token}`,
      "",
      "Historial de vot:",
      ...ballots.flatMap((ballot) => [
        `- ${ballot.pollTitle}`,
        `  Opcio: ${ballot.choiceLabel}`,
        `  Pes: ${formatPercent(ballot.weight)}`,
        `  Data: ${formatDate(ballot.createdAt)}`,
        `  Comprovant: ${ballot.receipt}`,
        "",
      ]),
    ];

    downloadPdf(`${slugify(voter.fullName || "votant")}-vots.pdf`, "Resum de vots", lines);
    toast("PDF preparat.");
  }

  function exportAllData() {
    downloadFile("assemblea-cms-dades.json", JSON.stringify(state, null, 2), "application/json");
  }

  function exportAuditCsv() {
    if (!state.ballots.length) {
      toast("No hi ha vots per exportar.");
      return;
    }
    const rows = [["votacio", "votant", "correu", "categoria", "opcio", "pes", "data", "comprovant"]];
    state.ballots.forEach((ballot) => {
      rows.push([
        ballot.pollTitle,
        ballot.voterName,
        ballot.email,
        ballot.categoryName,
        ballot.choiceLabel,
        formatPercent(ballot.weight),
        formatDate(ballot.createdAt),
        ballot.receipt,
      ]);
    });
    downloadCsv("auditoria-vots.csv", rows);
  }

  function exportPollResults(pollId) {
    const poll = state.polls.find((item) => item.id === pollId);
    if (!poll) return;

    const totals = getPollOptionTotals(poll);
    const rows = [["votacio", "opcio", "vots", "pes"]];
    totals.forEach((item) => rows.push([poll.title, item.label, item.count, formatPercent(item.weight)]));
    rows.push([]);
    rows.push(["categoria", "pes_categoria", "cens", "pes_vot", "vots_emesos", "pes_emes"]);
    getPollCategoryBreakdown(poll).forEach((item) => {
      rows.push([
        item.name,
        formatPercent(item.totalCategoryWeight),
        item.censusCount,
        formatPercent(item.unitWeight),
        item.count,
        formatPercent(item.emittedWeight),
      ]);
    });
    rows.push([]);
    rows.push(["votant", "correu", "categoria", "opcio", "pes", "data", "comprovant"]);
    getBallotsForPoll(poll.id).forEach((ballot) => {
      rows.push([
        ballot.voterName,
        ballot.email,
        ballot.categoryName,
        ballot.choiceLabel,
        formatPercent(ballot.weight),
        formatDate(ballot.createdAt),
        ballot.receipt,
      ]);
    });
    downloadCsv(`${slugify(poll.title)}.csv`, rows);
  }

  function loadDemo() {
    if (
      state.polls.length ||
      state.voters.length ||
      state.registrationRequests.length ||
      state.ballots.length
    ) {
      const confirmed = window.confirm("Vols substituir les dades actuals per una demo?");
      if (!confirmed) return;
    }

    const categories = createDefaultCategories().map((category, index) => ({
      ...category,
      name: [
        "Socis numeraris",
        "Socis joves",
        "Delegacions",
        "Personal tècnic",
        "Junta",
        "Col·laboradors",
        "Entitats convidades",
      ][index],
      weight: [24, 18, 16, 12, 10, 10, 10][index],
    }));

    const voters = [
      ["Anna Soler", "anna@cms.cat", categories[0].id],
      ["Marc Vidal", "marc@cms.cat", categories[0].id],
      ["Laia Costa", "laia@cms.cat", categories[1].id],
      ["Jordi Roca", "jordi@cms.cat", categories[2].id],
      ["Marta Puig", "marta@cms.cat", categories[3].id],
      ["Nora Serra", "nora@cms.cat", categories[4].id],
      ["Pau Ferrer", "pau@cms.cat", categories[5].id],
      ["Clara Mas", "clara@cms.cat", categories[6].id],
    ].map(([fullName, email, categoryId]) => ({
      id: makeId("voter"),
      fullName,
      email,
      categoryId,
      token: "",
      status: "active",
      source: "demo",
      createdAt: new Date().toISOString(),
    }));
    const usedTokens = new Set();
    voters.forEach((voter) => {
      voter.token = makeToken(usedTokens);
      usedTokens.add(voter.token);
    });

    const pendingRequests = [
      {
        id: makeId("request"),
        fullName: "Oriol Casals",
        email: "oriol@cms.cat",
        categoryId: categories[1].id,
        status: "pending",
        createdAt: new Date().toISOString(),
      },
      {
        id: makeId("request"),
        fullName: "Sílvia Gil",
        email: "silvia@cms.cat",
        categoryId: categories[2].id,
        status: "pending",
        createdAt: new Date().toISOString(),
      },
    ];

    const openPoll = {
      id: makeId("poll"),
      title: "Aprovació de l'acta anterior",
      description: "Votació ordinària d'obertura.",
      type: "proposal",
      status: "open",
      options: PROPOSAL_OPTIONS,
      snapshot: createPollSnapshot(voters, categories),
      createdAt: new Date().toISOString(),
      openedAt: new Date().toISOString(),
      closedAt: null,
    };

    const closedPoll = {
      id: makeId("poll"),
      title: "Elecció de la secretaria",
      description: "Càrrec anual.",
      type: "election",
      options: [
        { id: "candidatura-a", label: "Candidatura A" },
        { id: "candidatura-b", label: "Candidatura B" },
        { id: "candidatura-c", label: "Candidatura C" },
        { id: "abstention", label: "Abstenció" },
      ],
      status: "closed",
      snapshot: createPollSnapshot(voters, categories),
      createdAt: new Date(Date.now() - 86400000).toISOString(),
      openedAt: new Date(Date.now() - 82800000).toISOString(),
      closedAt: new Date(Date.now() - 79200000).toISOString(),
    };

    const draftPoll = {
      id: makeId("poll"),
      title: "Ratificació del pressupost",
      description: "Esborrany preparat per al punt econòmic.",
      type: "proposal",
      status: "draft",
      options: PROPOSAL_OPTIONS,
      snapshot: null,
      createdAt: new Date().toISOString(),
      openedAt: null,
      closedAt: null,
    };

    const closedBallots = [
      [voters[0], "candidatura-a"],
      [voters[1], "candidatura-b"],
      [voters[2], "candidatura-a"],
      [voters[3], "candidatura-c"],
      [voters[4], "candidatura-a"],
      [voters[5], "abstention"],
      [voters[6], "candidatura-b"],
      [voters[7], "candidatura-a"],
    ].map(([voter, choiceId]) => makeDemoBallot(closedPoll, voter, choiceId));

    const openBallots = [
      [voters[0], "yes"],
      [voters[2], "yes"],
      [voters[5], "abstention"],
    ].map(([voter, choiceId]) => makeDemoBallot(openPoll, voter, choiceId));

    state = {
      version: 2,
      updatedAt: Date.now(),
      registrationOpen: true,
      currentToken: voters[0].token,
      categories,
      voters,
      registrationRequests: pendingRequests,
      polls: [openPoll, closedPoll, draftPoll],
      ballots: [...closedBallots, ...openBallots],
    };

    refs.tokenInput.value = state.currentToken;
    persistSessionToken(state.currentToken);
    syncState();
    toast("Demo carregada.");
  }

  function resetData() {
    const confirmed = window.confirm("Vols eliminar totes les dades d'aquest navegador?");
    if (!confirmed) return;
    state = createEmptyState();
    refs.tokenInput.value = "";
    refs.voterSearch.value = "";
    refs.auditSearch.value = "";
    persistSessionToken("");
    syncState();
    toast("Dades reiniciades.");
  }

  function addVoter({ fullName, email, categoryId, source, ignoreRequestId = null }) {
    if (!fullName || !email || !categoryId) {
      return { ok: false, message: "Falten dades del cens." };
    }
    if (!resolveCategoryId(categoryId)) {
      return { ok: false, message: "Categoria no trobada." };
    }
    if (emailExists(email, ignoreRequestId)) {
      return { ok: false, message: "Aquest correu ja existeix." };
    }
    state.voters.push({
      id: makeId("voter"),
      fullName,
      email,
      categoryId,
      token: makeToken(),
      status: "active",
      source,
      createdAt: new Date().toISOString(),
    });
    return { ok: true };
  }

  function emailExists(email, ignoreRequestId = null) {
    const normalized = email.trim().toLowerCase();
    return (
      state.voters.some((voter) => voter.email === normalized) ||
      state.registrationRequests.some(
        (request) =>
          request.email === normalized &&
          request.status !== "rejected" &&
          request.id !== ignoreRequestId,
      )
    );
  }

  function createPollSnapshot(voters, categoriesSource = state.categories) {
    const categories = categoriesSource.map((category) => {
      const categoryVoters = voters.filter((voter) => voter.categoryId === category.id && voter.status === "active");
      const censusCount = categoryVoters.length;
      const totalCategoryWeight = toNumber(category.weight);
      return {
        categoryId: category.id,
        name: category.name,
        color: category.color,
        censusCount,
        totalCategoryWeight,
        unitWeight: censusCount ? totalCategoryWeight / censusCount : 0,
      };
    });
    return {
      createdAt: new Date().toISOString(),
      eligibleVoterIds: voters.filter((voter) => voter.status === "active").map((voter) => voter.id),
      categories,
    };
  }

  function getCurrentCategorySummary() {
    const active = getActiveVoters();
    return state.categories.map((category) => {
      const count = active.filter((voter) => voter.categoryId === category.id).length;
      const weight = toNumber(category.weight);
      return {
        id: category.id,
        name: category.name,
        weight,
        color: category.color,
        count,
        unitWeight: count ? weight / count : 0,
      };
    });
  }

  function getPendingCategoryCounts() {
    const counts = getPendingRequests().map((request) => request.categoryId);
    return state.categories
      .map((category) => ({
        name: category.name,
        count: counts.filter((id) => id === category.id).length,
      }))
      .filter((item) => item.count > 0);
  }

  function getPollOptionTotals(poll) {
    const ballots = getBallotsForPoll(poll.id);
    return getOptionsForPoll(poll).map((option) => ({
      id: option.id,
      label: option.label,
      count: ballots.filter((ballot) => ballot.choiceId === option.id).length,
      weight: sum(ballots.filter((ballot) => ballot.choiceId === option.id).map((ballot) => ballot.weight)),
    }));
  }

  function getPollCategoryBreakdown(poll) {
    const ballots = getBallotsForPoll(poll.id);
    const options = getOptionsForPoll(poll);
    const snapshotCategories = poll.snapshot?.categories || [];
    return snapshotCategories.map((category) => {
      const categoryBallots = ballots.filter((ballot) => ballot.categoryId === category.categoryId);
      const emittedWeight = sum(categoryBallots.map((ballot) => ballot.weight));
      const breakdownLabel = options
        .map((option) => {
          const optionBallots = categoryBallots.filter((ballot) => ballot.choiceId === option.id);
          const weight = sum(optionBallots.map((ballot) => ballot.weight));
          return optionBallots.length ? `${option.label}: ${optionBallots.length} (${formatPercent(weight)})` : null;
        })
        .filter(Boolean)
        .join(" · ") || "Sense vots";
      return {
        name: category.name,
        count: categoryBallots.length,
        censusCount: category.censusCount,
        totalCategoryWeight: category.totalCategoryWeight,
        unitWeight: category.unitWeight,
        emittedWeight,
        breakdownLabel,
      };
    });
  }

  function getOptionsForPoll(poll) {
    return poll.options || PROPOSAL_OPTIONS;
  }

  function getActiveVoters() {
    return state.voters.filter((voter) => voter.status === "active");
  }

  function getPendingRequests() {
    return state.registrationRequests.filter((request) => request.status === "pending");
  }

  function getBallotsForPoll(pollId) {
    return state.ballots.filter((ballot) => ballot.pollId === pollId);
  }

  function getBallotForPollAndVoter(pollId, voterId) {
    return state.ballots.find((ballot) => ballot.pollId === pollId && ballot.voterId === voterId);
  }

  function isVoterEligibleForPoll(voterId, poll) {
    return Boolean(poll.snapshot?.eligibleVoterIds?.includes(voterId));
  }

  function getPollCategorySnapshot(poll, categoryId) {
    return poll.snapshot?.categories?.find((category) => category.categoryId === categoryId);
  }

  function getVoterById(voterId) {
    return state.voters.find((voter) => voter.id === voterId);
  }

  function resolveCategoryId(rawValue) {
    const normalized = String(rawValue || "").trim().toLowerCase();
    return state.categories.find((category) => {
      return category.id.toLowerCase() === normalized || category.name.toLowerCase() === normalized;
    })?.id;
  }

  function getCategoryName(categoryId) {
    return state.categories.find((category) => category.id === categoryId)?.name || "Sense categoria";
  }

  function buildOptionInputs(values) {
    refs.optionInputs.innerHTML = values
      .slice(0, 3)
      .map(
        (value, index) => `
          <div class="option-row">
            <input type="text" maxlength="90" value="${escapeHtml(value)}" aria-label="Opció ${index + 1}" />
            <button class="icon-only danger" type="button" data-remove-option="${index}" title="Treu opció">
              ${icon("M6 12h12")}
            </button>
          </div>
        `,
      )
      .join("");

    refs.optionInputs.querySelectorAll("[data-remove-option]").forEach((button) => {
      button.addEventListener("click", () => {
        const valuesNow = getOptionInputValues();
        if (valuesNow.length <= 1) {
          toast("Cal almenys una opció.");
          return;
        }
        valuesNow.splice(Number(button.dataset.removeOption), 1);
        buildOptionInputs(valuesNow);
      });
    });
  }

  function getOptionInputValues() {
    return $$("input", refs.optionInputs)
      .map((input) => input.value.trim())
      .filter(Boolean)
      .slice(0, 3);
  }

  function makeVoterLink(token) {
    return `${window.location.href.replace(/[?#].*$/, "")}?view=vote&token=${encodeURIComponent(token)}`;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Enllaç copiat.");
    } catch (error) {
      window.prompt("Copia aquest enllaç:", text);
    }
  }

  function downloadCsv(filename, rows) {
    const csv = rows.map((row) => row.map(escapeCsv).join(",")).join("\n");
    downloadFile(filename, "\uFEFF" + csv, "text/csv;charset=utf-8");
  }

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function downloadPdf(filename, title, lines) {
    const wrapped = wrapLines(lines, 88);
    const pages = chunk(wrapped, 36);
    const objects = [null];
    const pageIds = [];
    const contentIds = [];
    let nextId = 3;

    pages.forEach(() => {
      pageIds.push(nextId++);
      contentIds.push(nextId++);
    });
    const fontId = nextId++;
    const kids = pageIds.map((id) => `${id} 0 R`).join(" ");

    objects[1] = latin1Bytes("<< /Type /Catalog /Pages 2 0 R >>");
    objects[2] = latin1Bytes(`<< /Type /Pages /Kids [${kids}] /Count ${pageIds.length} >>`);
    objects[fontId] = latin1Bytes("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");

    pages.forEach((pageLines, index) => {
      objects[pageIds[index]] = latin1Bytes(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentIds[index]} 0 R >>`,
      );
      const stream = buildPdfPageStream(title, pageLines, index + 1, pages.length);
      objects[contentIds[index]] = concatBytes(
        latin1Bytes(`<< /Length ${stream.length} >>\nstream\n`),
        stream,
        latin1Bytes("\nendstream"),
      );
    });

    const pdfBytes = buildPdfBytes(objects);
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function buildPdfPageStream(title, lines, pageNumber, totalPages) {
    const rows = [
      "BT",
      "/F1 16 Tf",
      "50 790 Td",
      `(${escapePdfString(title)}) Tj`,
      "0 -22 Td",
      "/F1 10 Tf",
      `(${escapePdfString(`Generat ${formatDate(new Date().toISOString())} · pàgina ${pageNumber}/${totalPages}`)}) Tj`,
      "0 -20 Td",
      "/F1 11 Tf",
      "14 TL",
      ...lines.flatMap((line) => [`(${escapePdfString(line)}) Tj`, "T*"]),
      "ET",
    ];
    return latin1Bytes(rows.join("\n"));
  }

  function buildPdfBytes(objects) {
    const header = Uint8Array.from([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]);
    const parts = [header];
    const offsets = [0];
    let length = header.length;

    for (let id = 1; id < objects.length; id += 1) {
      offsets[id] = length;
      const start = latin1Bytes(`${id} 0 obj\n`);
      const end = latin1Bytes("\nendobj\n");
      parts.push(start, objects[id], end);
      length += start.length + objects[id].length + end.length;
    }

    const xrefStart = length;
    let xref = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let id = 1; id < objects.length; id += 1) {
      xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
    parts.push(latin1Bytes(xref), latin1Bytes(trailer));
    return concatBytes(...parts);
  }

  function wrapLines(lines, maxLength) {
    const output = [];
    lines.forEach((line) => {
      const text = String(line ?? "");
      if (!text) {
        output.push("");
        return;
      }
      let current = text;
      while (current.length > maxLength) {
        const slice = current.slice(0, maxLength);
        const breakIndex = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf("-"));
        const cut = breakIndex > 20 ? breakIndex : maxLength;
        output.push(current.slice(0, cut).trimEnd());
        current = current.slice(cut).trimStart();
      }
      output.push(current);
    });
    return output;
  }

  function chunk(items, size) {
    const chunks = [];
    for (let index = 0; index < items.length; index += size) {
      chunks.push(items.slice(index, index + size));
    }
    return chunks.length ? chunks : [[]];
  }

  function latin1Bytes(text) {
    const bytes = new Uint8Array(text.length);
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      bytes[index] = code <= 255 ? code : 63;
    }
    return bytes;
  }

  function concatBytes(...arrays) {
    const total = arrays.reduce((acc, array) => acc + array.length, 0);
    const joined = new Uint8Array(total);
    let offset = 0;
    arrays.forEach((array) => {
      joined.set(array, offset);
      offset += array.length;
    });
    return joined;
  }

  function escapePdfString(value) {
    return String(value ?? "")
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)");
  }

  function persistSessionToken(token) {
    if (token) {
      window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    } else {
      window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
    }
  }

  function readSessionToken() {
    return window.sessionStorage.getItem(SESSION_TOKEN_KEY) || "";
  }

  function makeDemoBallot(poll, voter, choiceId) {
    const option = getOptionsForPoll(poll).find((item) => item.id === choiceId);
    const snapshotCategory = getPollCategorySnapshot(poll, voter.categoryId);
    return {
      id: makeId("ballot"),
      pollId: poll.id,
      pollTitle: poll.title,
      voterId: voter.id,
      voterName: voter.fullName,
      email: voter.email,
      categoryId: voter.categoryId,
      categoryName: snapshotCategory.name,
      choiceId,
      choiceLabel: option.label,
      weight: snapshotCategory.unitWeight,
      categoryWeight: snapshotCategory.totalCategoryWeight,
      unitWeight: snapshotCategory.unitWeight,
      receipt: makeReceipt(),
      createdAt: new Date().toISOString(),
    };
  }

  function makeId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function makeToken(extraUsed = new Set()) {
    let token = "";
    do {
      token = `CMS-${randomChunk()}-${randomChunk()}`;
    } while (state.voters.some((voter) => voter.token === token) || extraUsed.has(token));
    return token;
  }

  function makeReceipt() {
    return `R-${randomChunk()}-${randomChunk()}`;
  }

  function randomChunk() {
    const array = new Uint32Array(1);
    window.crypto.getRandomValues(array);
    return array[0].toString(36).slice(0, 4).toUpperCase().padEnd(4, "X");
  }

  function statusLabel(status) {
    return (
      {
        draft: "Esborrany",
        open: "Oberta",
        closed: "Tancada",
        pending: "Pendent",
        approved: "Aprovada",
        rejected: "Rebutjada",
      }[status] || status
    );
  }

  function formatDate(value) {
    if (!value) return "—";
    return new Intl.DateTimeFormat("ca-ES", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(value));
  }

  function formatPercent(value) {
    return `${toNumber(value).toLocaleString("ca-ES", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}%`;
  }

  function sum(values) {
    return values.reduce((acc, value) => acc + toNumber(value), 0);
  }

  function toNumber(value) {
    return Number(value || 0);
  }

  function slugify(value) {
    return (
      String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") || "item"
    );
  }

  function emptyState(message) {
    return `<div class="empty-state">${escapeHtml(message)}</div>`;
  }

  function icon(path) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"></path></svg>`;
  }

  function toast(message) {
    refs.toast.textContent = message;
    refs.toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => refs.toast.classList.remove("show"), 2500);
  }

  function escapeCsv(value) {
    const text = String(value ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
})();
