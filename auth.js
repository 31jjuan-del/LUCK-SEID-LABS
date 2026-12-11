import { GOOGLE_CLIENT_ID } from "./src/google-config.js";

(() => {
  "use strict";

  const WORKER_ENDPOINT = "https://luck-seid-publisher.juanjosehurtadonaranjo31.workers.dev";
  const elements = {
    signedOut: document.querySelector("#account-signed-out"),
    signedIn: document.querySelector("#account-signed-in"),
    session: document.querySelector("#account-session"),
    loginStatus: document.querySelector("#account-login-status"),
    signIn: document.querySelector("#google-sign-in"),
    signOut: document.querySelector("#account-sign-out"),
    profileForm: document.querySelector("#profile-form"),
    gamertag: document.querySelector("#profile-gamertag"),
    displayName: document.querySelector("#profile-display-name"),
    avatarInput: document.querySelector("#profile-avatar"),
    avatarPreview: document.querySelector("#profile-avatar-preview"),
    profileStatus: document.querySelector("#profile-status"),
    publisher: document.querySelector("#publicar")
  };
  let session = null;
  let googleScriptReady = false;

  function setStatus(element, message, kind = "") {
    element.textContent = message;
    element.classList.toggle("error", kind === "error");
    element.classList.toggle("success", kind === "success");
    element.hidden = !message;
  }

  async function request(path, options = {}) {
    const response = await fetch(`${WORKER_ENDPOINT}${path}`, {
      ...options,
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json", ...(options.headers || {}) }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "No se pudo completar la solicitud.");
    return result;
  }

  function renderSession() {
    const authenticated = Boolean(session && session.authenticated);
    if (elements.signedOut) elements.signedOut.hidden = authenticated;
    if (elements.signedIn) elements.signedIn.hidden = !authenticated;
    if (authenticated) {
      const gamertag = session.profile && session.profile.gamertag;
      if (elements.session) elements.session.textContent = gamertag
        ? `Sesión activa · ${gamertag}`
        : "Sesión activa · Completa tu perfil para elegir un gamertag.";
      if (elements.gamertag) elements.gamertag.value = session.profile.gamertag || "";
      if (elements.displayName) elements.displayName.value = session.profile.displayName || "";
      if (session.profile.avatar && elements.avatarPreview) {
        elements.avatarPreview.src = session.profile.avatar;
        elements.avatarPreview.hidden = false;
      } else if (elements.avatarPreview) {
        elements.avatarPreview.removeAttribute("src");
        elements.avatarPreview.hidden = true;
      }
    } else if (elements.session) {
      elements.session.textContent = "Inicia sesión con Google para crear tu perfil.";
    }
    window.dispatchEvent(new CustomEvent("luck-auth-changed", { detail: { canPublish: Boolean(session && session.canPublish) } }));
  }

  async function refreshSession() {
    session = await request("/auth/me");
    renderSession();
    return session;
  }

  function loadGoogleIdentityServices() {
    if (googleScriptReady || window.google?.accounts?.id) {
      initializeGoogleButton();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = initializeGoogleButton;
    script.onerror = () => setStatus(elements.loginStatus, "No se pudo cargar el inicio de sesión.", "error");
    document.head.append(script);
  }

  function initializeGoogleButton() {
    if (!window.google?.accounts?.id) return;
    googleScriptReady = true;
    window.google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleGoogleCredential
    });
    window.google.accounts.id.renderButton(elements.signIn, {
      type: "standard",
      theme: "filled_black",
      size: "large",
      text: "signin_with",
      shape: "rectangular",
      width: 250
    });
  }

  async function handleGoogleCredential(response) {
    const button = elements.signIn;
    button.setAttribute("aria-busy", "true");
    setStatus(elements.loginStatus, "Verificando tu cuenta…");
    try {
      await request("/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: response.credential })
      });
      await refreshSession();
      if (!session.authenticated) throw new Error("No se pudo iniciar la sesión.");
      setStatus(elements.loginStatus, "");
    } catch (error) {
      setStatus(elements.loginStatus, error instanceof Error ? error.message : "No se pudo iniciar la sesión.", "error");
    } finally {
      button.removeAttribute("aria-busy");
    }
  }

  function fileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("No se pudo leer la foto seleccionada."));
      reader.onload = () => {
        const result = String(reader.result || "");
        const separator = result.indexOf(",");
        if (separator < 0) return reject(new Error("La foto seleccionada no es válida."));
        resolve(result.slice(separator + 1));
      };
      reader.readAsDataURL(file);
    });
  }

  elements.profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = elements.profileForm.querySelector('button[type="submit"]');
    const file = elements.avatarInput.files && elements.avatarInput.files[0];
    const payload = {
      gamertag: elements.gamertag.value.trim(),
      displayName: elements.displayName.value.trim()
    };
    if (!/^[\p{L}\p{N}_ -]{3,24}$/u.test(payload.gamertag)) {
      setStatus(elements.profileStatus, "El gamertag debe tener entre 3 y 24 letras, números, espacios, guiones o guiones bajos.", "error");
      return;
    }
    if (!payload.displayName || payload.displayName.length > 48) {
      setStatus(elements.profileStatus, "El nombre visible es obligatorio y puede tener hasta 48 caracteres.", "error");
      return;
    }
    if (file) {
      if (file.size > 2 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        setStatus(elements.profileStatus, "Elige una imagen PNG, JPEG o WebP de hasta 2 MiB.", "error");
        return;
      }
      try {
        payload.avatar = { type: file.type, data: await fileAsBase64(file) };
      } catch (error) {
        setStatus(elements.profileStatus, error instanceof Error ? error.message : "No se pudo leer la foto.", "error");
        return;
      }
    }

    button.disabled = true;
    setStatus(elements.profileStatus, "Guardando perfil…");
    try {
      await request("/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      await refreshSession();
      elements.avatarInput.value = "";
      setStatus(elements.profileStatus, "Perfil guardado.", "success");
    } catch (error) {
      setStatus(elements.profileStatus, error instanceof Error ? error.message : "No se pudo guardar el perfil.", "error");
    } finally {
      button.disabled = false;
    }
  });

  elements.signOut.addEventListener("click", async () => {
    try {
      await request("/auth/logout", { method: "POST" });
      session = { authenticated: false };
      renderSession();
      setStatus(elements.loginStatus, "");
    } catch (error) {
      setStatus(elements.profileStatus, error instanceof Error ? error.message : "No se pudo cerrar la sesión.", "error");
    }
  });

  async function initialize() {
    try {
      await refreshSession();
    } catch (error) {
      session = null;
      renderSession();
      const message = error instanceof TypeError
        ? "No se pudo conectar al servicio de cuenta. Puedes intentar iniciar sesión con Google."
        : error instanceof Error
          ? error.message
          : "El servicio de cuenta no está disponible.";
      setStatus(elements.loginStatus, message, "error");
    }
    loadGoogleIdentityServices();
  }

  window.LuckAuth = {
    getSession: () => session,
    refreshSession,
    workerEndpoint: WORKER_ENDPOINT
  };
  initialize();
})();
