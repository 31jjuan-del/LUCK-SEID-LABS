(() => {
  "use strict";

  const elements = {
    search: document.querySelector("#search-input"),
    category: document.querySelector("#category-filter"),
    status: document.querySelector("#status-filter"),
    grid: document.querySelector("#addons-grid"),
    message: document.querySelector("#status-message"),
    modal: document.querySelector("#detail-modal"),
    close: document.querySelector("#modal-close"),
    modalStatus: document.querySelector("#modal-status"),
    modalTitle: document.querySelector("#modal-title"),
    modalAuthor: document.querySelector("#modal-author"),
    modalVersion: document.querySelector("#modal-version"),
    modalMcVersion: document.querySelector("#modal-mc-version"),
    modalExperimental: document.querySelector("#modal-experimental"),
    modalDescription: document.querySelector("#modal-description"),
    implemented: document.querySelector("#implemented-list"),
    planned: document.querySelector("#planned-list"),
    requirements: document.querySelector("#requirements-list"),
    installation: document.querySelector("#installation-list"),
    changelog: document.querySelector("#changelog-list"),
    download: document.querySelector("#download-btn"),
    popularCategories: document.querySelector("#popular-categories"),
    statProjects: document.querySelector("#stat-projects"),
    statCategories: document.querySelector("#stat-categories"),
    statPublished: document.querySelector("#stat-published"),
    headerProfile: document.querySelector("#header-profile")
  };

  const VALID_LOCAL_DOWNLOAD = /^\.\/assets\/downloads\/[a-z0-9][a-z0-9._-]*\.mcaddon$/;
  const DOWNLOAD_COUNTS_KEY = "luck-seid-download-counts";
  let downloadCounts = {};
  let creatorsCount = 0;
  let addons = [];
  let lastFocusedElement = null;

  function setMessage(text, kind = "info") {
    elements.message.textContent = text;
    elements.message.classList.toggle("error", kind === "error");
    elements.message.hidden = !text;
  }

  function asText(value, fallback = "") {
    return typeof value === "string" ? value : fallback;
  }

  function asList(value) {
    return Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim()) : [];
  }

  function readDownloadCounts() {
    try {
      const saved = JSON.parse(localStorage.getItem(DOWNLOAD_COUNTS_KEY) || "{}");
      downloadCounts = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    } catch {
      downloadCounts = {};
    }
  }

  function getDownloadCount(addon) {
    const stored = Number(downloadCounts[addon.id]);
    const base = Number(addon.downloads);
    return (Number.isFinite(stored) && stored > 0 ? stored : 0) +
      (Number.isFinite(base) && base > 0 ? base : 0);
  }

  function updatePortalStats() {
    const projectCount = addons.filter((addon) => typeof addon.title === "string" && addon.title.trim()).length;
    const downloadCount = addons.reduce((total, addon) => total + getDownloadCount(addon), 0);
    if (elements.statProjects) elements.statProjects.textContent = String(projectCount);
    if (elements.statCategories) elements.statCategories.textContent = String(downloadCount);
    if (elements.statPublished) elements.statPublished.textContent = String(creatorsCount);
  }

  function addText(parent, tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    node.textContent = text;
    parent.append(node);
    return node;
  }

  function renderList(listElement, values, emptyText) {
    listElement.replaceChildren();
    const items = asList(values);
    if (!items.length) {
      const empty = addText(listElement, "li", "list-empty", emptyText);
      empty.setAttribute("aria-label", emptyText);
      return;
    }
    for (const value of items) addText(listElement, "li", "", value);
  }

  function getCoverFallback(title) {
    const fallback = document.createElement("div");
    fallback.className = "cover-fallback";
    fallback.setAttribute("aria-hidden", "true");
    fallback.textContent = title;
    return fallback;
  }

  function makeCard(addon) {
    const card = document.createElement("article");
    card.className = "addon-card";

    const coverWrap = document.createElement("div");
    coverWrap.className = "cover-wrap";
    const title = asText(addon.title, "Proyecto sin título");
    const fallback = getCoverFallback(title);
    coverWrap.append(fallback);

    const coverPath = asText(addon.cover);
    if (coverPath) {
      const image = document.createElement("img");
      image.className = "cover-image";
      image.src = coverPath;
      image.alt = `Portada de ${title}`;
      image.loading = "lazy";
      image.addEventListener("load", () => fallback.remove(), { once: true });
      image.addEventListener("error", () => image.remove(), { once: true });
      coverWrap.append(image);
    }

    const badgeRow = document.createElement("div");
    badgeRow.className = "card-badges";
    const status = addText(badgeRow, "span", "badge status-badge", asText(addon.status, "Estado sin indicar"));
    status.dataset.status = asText(addon.status);
    if (addon.experimental === true) addText(badgeRow, "span", "badge experimental-badge", "Experimental");
    coverWrap.append(badgeRow);
    card.append(coverWrap);

    const content = document.createElement("div");
    content.className = "card-content";
    addText(content, "h2", "card-title", title);
    const meta = document.createElement("p");
    meta.className = "card-meta";
    addText(meta, "span", "", `Versión ${asText(addon.version, "—")}`);
    addText(meta, "span", "", `Minecraft ${asText(addon.mcVersion, "Por confirmar")}`);
    addText(meta, "span", "", `${getDownloadCount(addon)} descargas`);
    content.append(meta);
    addText(content, "p", "card-summary", asText(addon.summary, "Descripción pendiente."));

    const tags = document.createElement("ul");
    tags.className = "tag-list";
    tags.setAttribute("aria-label", "Etiquetas");
    for (const tag of asList(addon.tags)) addText(tags, "li", "tag", tag);
    content.append(tags);

    const details = addText(content, "button", "button card-button", "Ver detalles");
    details.type = "button";
    details.addEventListener("click", () => openDetails(addon, details));
    card.append(content);
    return card;
  }

  function getSearchText(addon) {
    return [addon.title, addon.summary, addon.description, ...asList(addon.tags)]
      .filter((value) => typeof value === "string")
      .join(" ")
      .toLocaleLowerCase("es");
  }

  function renderCatalog() {
    const query = elements.search.value.trim().toLocaleLowerCase("es");
    const category = elements.category.value;
    const status = elements.status.value;
    const filtered = addons.filter((addon) => {
      const matchesText = !query || getSearchText(addon).includes(query);
      const matchesCategory = !category || addon.category === category;
      const matchesStatus = !status || addon.status === status;
      return matchesText && matchesCategory && matchesStatus;
    });

    elements.grid.replaceChildren(...filtered.map(makeCard));
    if (!addons.length) return;
    setMessage(filtered.length ? "" : "No se encontraron proyectos con esos filtros.");
  }

  function populateCategories() {
    const categories = [...new Set(addons.map((addon) => addon.category).filter((value) => typeof value === "string" && value))]
      .sort((a, b) => a.localeCompare(b, "es"));
    elements.category.replaceChildren(new Option("Todas", ""));
    for (const category of categories) elements.category.add(new Option(category, category));
  }

  function populateSidebar() {
    const counts = new Map();
    for (const addon of addons) {
      const category = asText(addon.category).trim();
      if (category) counts.set(category, (counts.get(category) || 0) + 1);
    }
    const popular = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).slice(0, 5);
    elements.popularCategories.replaceChildren();
    for (const [category, count] of popular) {
      const item = document.createElement("div");
      item.className = "popular-category";
      item.append(document.createTextNode(category));
      const countNode = document.createElement("span");
      countNode.textContent = String(count);
      item.append(countNode);
      item.addEventListener("click", () => {
        elements.category.value = category;
        renderCatalog();
        document.querySelector("#catalogo").scrollIntoView({ behavior: "smooth" });
      });
      item.style.cursor = "pointer";
      elements.popularCategories.append(item);
    }
    if (!popular.length) {
      elements.popularCategories.textContent = "Sin categorías disponibles.";
    }
  }

  function getDownloadType(downloadUrl) {
    const url = downloadUrl.trim();

    if (VALID_LOCAL_DOWNLOAD.test(url)) return "local";

    if (!/^https?:\/\/[^\s]+$/i.test(url)) return null;

    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      if (parsed.username || parsed.password) return null;
      if (/[?#](?:[^=&#]*(?:token|auth|secret|signature|sig)[^=&#]*=|(?:token|auth|secret|signature|sig)=)/i.test(url)) return null;
      return "remote";
    } catch {
      return null;
    }
  }

  function openDetails(addon, trigger) {
    lastFocusedElement = trigger || document.activeElement;
    const status = asText(addon.status, "Estado sin indicar");
    elements.modalStatus.textContent = status;
    elements.modalStatus.dataset.status = status;
    elements.modalTitle.textContent = asText(addon.title, "Proyecto sin título");
    elements.modalAuthor.textContent = asText(addon.author, "Autor sin indicar");
    elements.modalVersion.textContent = asText(addon.version, "—");
    elements.modalMcVersion.textContent = asText(addon.mcVersion, "Por confirmar");
    elements.modalDescription.textContent = asText(addon.description, asText(addon.summary, "Descripción pendiente."));
    elements.modalExperimental.hidden = addon.experimental !== true;

    renderList(elements.implemented, addon.implementedFeatures, "Sin características implementadas indicadas.");
    renderList(elements.planned, addon.plannedFeatures, "Sin características planificadas indicadas.");
    renderList(elements.requirements, addon.requirements, "Requisitos pendientes de confirmar.");
    renderList(elements.installation, addon.installation, "Instrucciones pendientes de confirmar.");
    renderList(elements.changelog, addon.changelog, "Sin entradas de changelog indicadas.");

    const downloadUrl = asText(addon.download).trim();
    const downloadType = getDownloadType(downloadUrl);

    if (downloadType) {
      elements.download.href = downloadUrl;
      elements.download.dataset.addonId = asText(addon.id);
      elements.download.textContent = "Descargar";
      elements.download.setAttribute("aria-disabled", "false");
      elements.download.removeAttribute("tabindex");

      if (downloadType === "remote") {
        elements.download.target = "_blank";
        elements.download.rel = "noopener noreferrer";
        elements.download.removeAttribute("download");
      } else {
        elements.download.removeAttribute("target");
        elements.download.removeAttribute("rel");
        elements.download.setAttribute("download", "");
      }
    } else {
      elements.download.removeAttribute("href");
      elements.download.removeAttribute("target");
      elements.download.removeAttribute("rel");
      elements.download.removeAttribute("download");
      elements.download.textContent = "Próximamente";
      elements.download.setAttribute("aria-disabled", "true");
      elements.download.setAttribute("tabindex", "-1");
    }

    if (typeof elements.modal.showModal === "function") {
      elements.modal.showModal();
    } else {
      elements.modal.setAttribute("open", "");
      elements.close.focus();
    }
  }

  function closeDetails() {
    if (typeof elements.modal.close === "function" && elements.modal.open) {
      elements.modal.close();
    } else {
      elements.modal.removeAttribute("open");
      if (lastFocusedElement && typeof lastFocusedElement.focus === "function") lastFocusedElement.focus();
    }
  }

  async function loadAddons() {
    setMessage("Cargando proyectos…");
    try {
      const [addonsResponse, profilesResponse] = await Promise.all([
        fetch("./data/addons.json", { headers: { Accept: "application/json" } }),
        fetch("./data/profiles.json", { headers: { Accept: "application/json" } })
      ]);
      if (!addonsResponse.ok) throw new Error(`El servidor respondió con HTTP ${addonsResponse.status}.`);
      const data = await addonsResponse.json();
      if (!Array.isArray(data)) throw new Error("El archivo de datos no contiene un arreglo JSON.");
      addons = data.filter((addon) => addon && typeof addon === "object" && !Array.isArray(addon));
      if (profilesResponse.ok) {
        const profiles = await profilesResponse.json();
        creatorsCount = Array.isArray(profiles) ? profiles.filter((profile) => profile && typeof profile.id === "string").length : 0;
      } else {
        creatorsCount = 0;
      }
      readDownloadCounts();
      populateCategories();
      populateSidebar();
      renderCatalog();
      updatePortalStats();
    } catch (error) {
      console.error("No se pudo cargar el catálogo de add-ons:", error);
      elements.grid.replaceChildren();
      setMessage(`No se pudo cargar el catálogo. ${error instanceof Error ? error.message : "Comprueba la conexión y vuelve a intentarlo."}`, "error");
    }
  }

  elements.search.addEventListener("input", renderCatalog);
  elements.category.addEventListener("change", renderCatalog);
  elements.status.addEventListener("change", renderCatalog);
  elements.close.addEventListener("click", closeDetails);
  elements.modal.addEventListener("click", (event) => {
    if (event.target === elements.modal) closeDetails();
  });
  elements.modal.addEventListener("close", () => {
    if (lastFocusedElement && typeof lastFocusedElement.focus === "function") lastFocusedElement.focus();
  });
  elements.modal.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDetails();
  });
  elements.download.addEventListener("click", (event) => {
    if (elements.download.getAttribute("aria-disabled") === "true") event.preventDefault();
    else {
      const addonId = elements.download.dataset.addonId;
      if (addonId) {
        downloadCounts[addonId] = (Number(downloadCounts[addonId]) || 0) + 1;
        try {
          localStorage.setItem(DOWNLOAD_COUNTS_KEY, JSON.stringify(downloadCounts));
        } catch {
          // The browser can still show the in-memory count for this session.
        }
        updatePortalStats();
        elements.download.textContent = "Descarga iniciada";
        window.setTimeout(() => {
          elements.download.textContent = "Descargar";
        }, 1600);
      }
    }
  });
  window.addEventListener("luck-auth-changed", () => {
    const session = window.LuckAuth?.getSession();
    const profile = session?.profile;
    const label = elements.headerProfile?.querySelector(".profile-label");
    const avatar = elements.headerProfile?.querySelector(".profile-avatar");
    if (session?.authenticated && profile) {
      if (label) label.textContent = profile.gamertag || profile.displayName || "Perfil";
      if (avatar) avatar.textContent = String(profile.gamertag || profile.displayName || "LS").slice(0, 2).toUpperCase();
    } else {
      if (label) label.textContent = "Cuenta";
      if (avatar) avatar.textContent = "LS";
    }
  });

  function syncView() {
    document.body.dataset.view = location.hash === "#catalogo" ? "catalog" : "publish";
  }
  window.addEventListener("hashchange", syncView);
  syncView();

  document.querySelectorAll("[data-sort='top']").forEach((link) => {
    link.addEventListener("click", () => {
      addons.sort((a, b) => getDownloadCount(b) - getDownloadCount(a));
      renderCatalog();
    });
  });

  loadAddons();
})();
