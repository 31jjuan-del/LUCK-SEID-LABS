(() => {
  "use strict";

  const PUBLISHER_ENDPOINT = "https://luck-seid-publisher.juanjosehurtadonaranjo31.workers.dev";
  const form = document.querySelector("#publisher-form");
  const addonSelect = document.querySelector("#publisher-addon-id");
  const status = document.querySelector("#publisher-status");
  const submitButton = form.querySelector('button[type="submit"]');
  const addonIdField = addonSelect.closest(".publisher-field");
  const downloadUrlInput = document.querySelector("#publisher-download-url");

  // Keep the existing HTML compatible while exposing the new upload and ID options.
  const newIdField = document.createElement("div");
  newIdField.className = "publisher-field";
  newIdField.innerHTML = '<label for="publisher-new-addon-id">O escribe un addon_id nuevo</label><input id="publisher-new-addon-id" name="new_addon_id" type="text" maxlength="64" pattern="[a-z0-9][a-z0-9-]*" placeholder="mi-nuevo-addon" autocomplete="off">';
  addonIdField.insertAdjacentElement("afterend", newIdField);

  const fileField = document.createElement("div");
  fileField.className = "publisher-field publisher-field-wide";
  fileField.innerHTML = '<label for="addon-file">Archivo del add-on (.mcaddon, .mcpack, .zip o .mcworld)</label><input id="addon-file" name="addon_file" type="file" accept=".mcaddon,.mcpack,.zip,.mcworld">';
  document.querySelector("#publisher-download-url").closest(".publisher-field").insertAdjacentElement("beforebegin", fileField);

  const newIdInput = document.querySelector("#publisher-new-addon-id");
  const fileInput = document.querySelector("#addon-file");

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

      addonSelect.replaceChildren(new Option("Selecciona un add-on existente", ""));
      for (const addon of addons) {
        if (addon && typeof addon.id === "string" && addon.id.trim()) {
          addonSelect.add(new Option(`${addon.title || addon.id} (${addon.id})`, addon.id));
        }
      }
    } catch (error) {
      addonSelect.replaceChildren(new Option("No se pudieron cargar; escribe un ID nuevo", ""));
      setStatus(error instanceof Error ? error.message : "Error al cargar los add-ons.", "error");
    }
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("No se pudo leer el archivo seleccionado."));
      reader.onload = () => {
        const result = String(reader.result || "");
        const separator = result.indexOf(",");
        if (separator < 0) return reject(new Error("No se pudo codificar el archivo."));
        resolve(result.slice(separator + 1));
      };
      reader.readAsDataURL(file);
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const data = new FormData(form);
    const chosenFile = fileInput.files && fileInput.files[0];
    const typedId = String(data.get("new_addon_id") || "").trim();
    const addonId = typedId || String(data.get("addon_id") || "").trim();
    const payload = {
      addon_id: addonId,
      version: String(data.get("version") || "").trim(),
      download_url: String(data.get("download_url") || "").trim()
    };
    const adminKey = String(data.get("admin_key") || "").trim();

    if (!/^[a-z0-9][a-z0-9-]*$/.test(payload.addon_id)) {
      setStatus("El addon_id debe usar minúsculas, números y guiones, y comenzar con una letra o número.", "error");
      return;
    }
    if (!payload.version || !adminKey || (!payload.download_url && !chosenFile)) {
      setStatus("Indica la versión, ADMIN_KEY y una URL o selecciona un archivo.", "error");
      return;
    }
    if (chosenFile) {
      const extension = chosenFile.name.toLowerCase().match(/\.[^.]+$/)?.[0];
      if (![".mcaddon", ".mcpack", ".zip", ".mcworld"].includes(extension)) {
        setStatus("El archivo debe ser .mcaddon, .mcpack, .zip o .mcworld.", "error");
        return;
      }
      try {
        payload.file_name = chosenFile.name;
        payload.file_base64 = await readFileAsBase64(chosenFile);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "No se pudo leer el archivo.", "error");
        return;
      }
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
