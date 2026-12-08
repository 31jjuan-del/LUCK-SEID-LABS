(() => {
  "use strict";

  const PUBLISHER_ENDPOINT = "https://luck-seid-publisher.juanjosehurtadonaranjo31.workers.dev";
  const form = document.querySelector("#publisher-form");
  const addonSelect = document.querySelector("#publisher-addon-id");
  const status = document.querySelector("#publisher-status");
  const submitButton = form.querySelector('button[type="submit"]');

  function setStatus(message, kind = "info") {
    status.textContent = message;
    status.classList.remove("error", "success");
    if (kind === "error") status.classList.add("error");
    if (kind === "success") status.classList.add("success");
    status.hidden = !message;
  }

  async function loadAddonIds() {
    try {
      const response = await fetch("./data/addons.json", { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("No se pudo cargar data/addons.json.");
      const addons = await response.json();
      if (!Array.isArray(addons)) throw new Error("El catálogo no tiene un formato válido.");

      addonSelect.replaceChildren(new Option("Selecciona un add-on", ""));
      for (const addon of addons) {
        if (addon && typeof addon.id === "string" && addon.id.trim()) {
          addonSelect.add(new Option(`${addon.title || addon.id} (${addon.id})`, addon.id));
        }
      }
      if (addonSelect.options.length === 1) throw new Error("No hay add-ons con ID para publicar.");
    } catch (error) {
      addonSelect.replaceChildren(new Option("No se pudieron cargar los add-ons", ""));
      addonSelect.disabled = true;
      setStatus(error instanceof Error ? error.message : "Error al cargar los add-ons.", "error");
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    const payload = {
      addon_id: String(data.get("addon_id")).trim(),
      version: String(data.get("version")).trim(),
      download_url: String(data.get("download_url")).trim()
    };
    const adminKey = String(data.get("admin_key")).trim();

    if (!payload.addon_id || !payload.version || !payload.download_url || !adminKey) {
      setStatus("Completa todos los campos.", "error");
      return;
    }

    submitButton.disabled = true;
    setStatus("Enviando solicitud…");
    try {
      const response = await fetch(PUBLISHER_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "Authorization": `Bearer ${adminKey}`
        },
        body: JSON.stringify(payload),
        credentials: "omit",
        cache: "no-store"
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const reason = typeof result.error === "string" ? result.error : `HTTP ${response.status}`;
        throw new Error(`No se pudo iniciar el workflow: ${reason}`);
      }

      form.reset();
      setStatus(typeof result.message === "string" ? result.message : "Workflow iniciado.", "success");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "No se pudo contactar al servicio publicador.", "error");
    } finally {
      submitButton.disabled = false;
    }
  });

  loadAddonIds();
})();
