(() => {
  "use strict";

  const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
  const MAX_REQUEST_BODY_BYTES = 15 * 1024 * 1024;
  const form = document.querySelector("#publisher-form");
  const addonSelect = document.querySelector("#publisher-addon-id");
  const status = document.querySelector("#publisher-status");
  const submitButton = form.querySelector('button[type="submit"]');
  const newIdInput = document.querySelector("#publisher-new-addon-id");
  const fileInput = document.querySelector("#addon-file");
  const imageInput = document.querySelector("#publisher-image");
  const termsInput = document.querySelector("#publisher-terms");

  newIdInput.addEventListener("input", () => {
    newIdInput.value = newIdInput.value.toLowerCase();
  });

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
    const chosenImage = imageInput.files && imageInput.files[0];
    const addonName = String(data.get("name") || "").trim();
    if (!termsInput.checked) {
      setStatus("Acepta los términos de publicación antes de enviar.", "error");
      return;
    }
    if (chosenImage) {
      if (chosenImage.size > 5 * 1024 * 1024) {
        setStatus("La imagen principal no puede superar 5 MiB.", "error");
        return;
      }
      if (!["image/png", "image/jpeg", "image/webp"].includes(chosenImage.type)) {
        setStatus("La imagen principal debe ser PNG, JPEG o WebP.", "error");
        return;
      }
    }
    const typedId = String(data.get("new_addon_id") || "").trim().toLowerCase();
    const addonId = typedId || String(data.get("addon_id") || "").trim() ||
      addonName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const payload = {
      addon_id: addonId,
      version: String(data.get("version") || "").trim(),
      download_url: String(data.get("download_url") || "").trim()
    };

    if (!/^[a-z0-9][a-z0-9-]*$/.test(payload.addon_id)) {
      setStatus("El addon_id debe usar minúsculas, números y guiones, y comenzar con una letra o número.", "error");
      return;
    }
    if (!payload.version || (!payload.download_url && !chosenFile)) {
      setStatus("Indica la versión y una URL o selecciona un archivo.", "error");
      return;
    }
    if (chosenFile) {
      if (chosenFile.size > MAX_UPLOAD_BYTES) {
        setStatus("El archivo no puede superar 10 MiB.", "error");
        return;
      }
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
      const requestBody = JSON.stringify(payload);
      if (new TextEncoder().encode(requestBody).byteLength > MAX_REQUEST_BODY_BYTES) {
        throw new Error("La solicitud no puede superar 15 MiB.");
      }
      const response = await fetch(`${window.LuckAuth.workerEndpoint}/publish`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: requestBody,
        credentials: "include",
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

  for (const input of [imageInput, fileInput]) {
    const zone = input.closest(".drop-zone");
    input.addEventListener("change", () => {
      const file = input.files && input.files[0];
      if (file) {
        const strong = zone.querySelector("strong");
        const small = zone.querySelector("small");
        strong.textContent = file.name;
        small.textContent = `${Math.max(1, Math.round(file.size / 1024))} KiB seleccionado`;
      }
    });
    ["dragenter", "dragover"].forEach((type) => {
      zone.addEventListener(type, (event) => {
        event.preventDefault();
        zone.classList.add("dragging");
      });
    });
    ["dragleave", "drop"].forEach((type) => {
      zone.addEventListener(type, (event) => {
        event.preventDefault();
        zone.classList.remove("dragging");
      });
    });
    zone.addEventListener("drop", (event) => {
      if (!event.dataTransfer?.files?.length) return;
      input.files = event.dataTransfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  loadAddonIds();
})();
