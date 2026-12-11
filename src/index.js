const OWNER = "31jjuan-del";
const REPO = "LUCK-SEID-LABS";
const BRANCH = "main";
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_REQUEST_BODY_BYTES = 15 * 1024 * 1024;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const SESSION_MAX_AGE = 7 * 24 * 60 * 60;
const SESSION_COOKIE = "__Host-luck_session";
const PROFILE_FILE = "data/profiles.json";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = env.ALLOWED_ORIGIN || "";
    const corsHeaders = {
      "Access-Control-Allow-Origin": origin === allowedOrigin ? origin : "",
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin"
    };

    if (request.method === "OPTIONS") {
      return origin === allowedOrigin && allowedOrigin
        ? new Response(null, { status: 204, headers: corsHeaders })
        : jsonResponse({ error: "Solicitud no permitida." }, 403, corsHeaders);
    }
    if (!allowedOrigin || origin !== allowedOrigin) {
      return jsonResponse({ error: "Solicitud no permitida." }, 403, corsHeaders);
    }

    const url = new URL(request.url);
    if (url.pathname === "/auth/config" && request.method === "GET") {
      if (!env.GOOGLE_CLIENT_ID) return jsonResponse({ error: "Inicio de sesión no disponible." }, 503, corsHeaders);
      return jsonResponse({ clientId: env.GOOGLE_CLIENT_ID }, 200, corsHeaders);
    }
    if (url.pathname === "/auth/google" && request.method === "POST") {
      return handleGoogleLogin(request, env, corsHeaders);
    }
    if (url.pathname === "/auth/me" && request.method === "GET") {
      const session = await getSession(request, env);
      if (!session) return jsonResponse({ authenticated: false }, 200, corsHeaders);
      let profile;
      try {
        profile = await getProfile(session, env);
      } catch {
        return jsonResponse({ error: "No se pudo cargar el perfil." }, 502, corsHeaders);
      }
      const publishers = (env.PUBLISHER_EMAILS || "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
      return jsonResponse({
        authenticated: true,
        canPublish: publishers.includes(session.email),
        profile
      }, 200, corsHeaders);
    }
    if (url.pathname === "/auth/logout" && request.method === "POST") {
      return jsonResponse({ authenticated: false }, 200, {
        ...corsHeaders,
        "Set-Cookie": sessionCookie("", 0)
      });
    }
    if (url.pathname === "/profile" && request.method === "PUT") {
      const session = await getSession(request, env);
      if (!session) return jsonResponse({ error: "Inicia sesión para editar tu perfil." }, 401, corsHeaders);
      return handleProfileUpdate(request, session, env, corsHeaders);
    }
    if ((url.pathname === "/" || url.pathname === "/publish") && request.method === "POST") {
      return handlePublish(request, env, corsHeaders);
    }

    return jsonResponse({ error: "Solicitud no disponible." }, 404, corsHeaders);
  }
};

async function handleGoogleLogin(request, env, corsHeaders) {
  if (!env.GOOGLE_CLIENT_ID || !hasStrongSessionSecret(env.SESSION_SECRET)) {
    return jsonResponse({ error: "Inicio de sesión no disponible." }, 503, corsHeaders);
  }

  let body;
  try {
    body = JSON.parse(await readRequestBody(request, 16 * 1024));
  } catch {
    return jsonResponse({ error: "No se pudo completar el inicio de sesión." }, 400, corsHeaders);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "No se pudo completar el inicio de sesión." }, 400, corsHeaders);
  }
  const credential = typeof body.credential === "string" ? body.credential : "";
  if (!credential || credential.length > 12_000) {
    return jsonResponse({ error: "No se pudo completar el inicio de sesión." }, 400, corsHeaders);
  }

  let identity;
  try {
    const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!response.ok) throw new Error("Invalid identity token");
    identity = await response.json();
  } catch {
    return jsonResponse({ error: "No se pudo verificar la cuenta de Google." }, 401, corsHeaders);
  }

  const issuerValid = identity.iss === "accounts.google.com" || identity.iss === "https://accounts.google.com";
  const verified = identity.email_verified === true || identity.email_verified === "true";
  const expiresAt = Number(identity.exp);
  if (!issuerValid || identity.aud !== env.GOOGLE_CLIENT_ID || !verified ||
      typeof identity.sub !== "string" || !identity.sub ||
      typeof identity.email !== "string" || !Number.isFinite(expiresAt) || expiresAt <= Date.now() / 1000) {
    return jsonResponse({ error: "La cuenta de Google no es válida." }, 401, corsHeaders);
  }

  const session = {
    sub: identity.sub,
    email: identity.email.toLowerCase(),
    googleName: typeof identity.name === "string" ? identity.name.slice(0, 100) : "",
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE
  };
  const token = await signSession(session, env.SESSION_SECRET);
  return jsonResponse({ authenticated: true }, 200, {
    ...corsHeaders,
    "Set-Cookie": sessionCookie(token, SESSION_MAX_AGE)
  });
}

async function handleProfileUpdate(request, session, env, corsHeaders) {
  let body;
  try {
    body = JSON.parse(await readRequestBody(request, MAX_AVATAR_BYTES * 2 + 16 * 1024));
  } catch {
    return jsonResponse({ error: "No se pudo guardar el perfil." }, 400, corsHeaders);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "No se pudo guardar el perfil." }, 400, corsHeaders);
  }

  const gamertag = typeof body.gamertag === "string" ? body.gamertag.trim() : "";
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  if (!/^[\p{L}\p{N}_ -]{3,24}$/u.test(gamertag) ||
      !displayName || displayName.length > 48 || /[\u0000-\u001f\u007f]/.test(displayName)) {
    return jsonResponse({ error: "Revisa el gamertag y el nombre visible." }, 400, corsHeaders);
  }

  const profileId = await profileKey(session.sub, env.SESSION_SECRET);
  let profiles;
  try {
    profiles = await readProfiles(env);
  } catch {
    return jsonResponse({ error: "No se pudo guardar el perfil." }, 502, corsHeaders);
  }

  const existing = profiles.find((profile) => profile && profile.id === profileId);
  let avatar = existing && typeof existing.avatar === "string" ? existing.avatar : "";
  if (body.avatar !== undefined && body.avatar !== null) {
    const image = validateAvatar(body.avatar);
    if (!image) return jsonResponse({ error: "La imagen debe ser PNG, JPEG o WebP y no superar 2 MiB." }, 400, corsHeaders);
    const extension = image.type === "image/jpeg" ? "jpg" : image.type.slice("image/".length);
    const path = `assets/avatars/${profileId}-${crypto.randomUUID()}.${extension}`;
    try {
      await writeRepositoryFile(path, image.base64, env, "Update profile avatar");
    } catch {
      return jsonResponse({ error: "No se pudo guardar la foto de perfil." }, 502, corsHeaders);
    }
    avatar = `./${path}`;
  }

  const profile = { id: profileId, gamertag, displayName, avatar };
  try {
    await saveProfile(profile, env);
  } catch {
    return jsonResponse({ error: "No se pudo guardar el perfil." }, 502, corsHeaders);
  }

  return jsonResponse({ profile: publicProfile(profile) }, 200, corsHeaders);
}

async function handlePublish(request, env, corsHeaders) {
  const session = await getSession(request, env);
  const publishers = (env.PUBLISHER_EMAILS || "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
  if (!session || !publishers.includes(session.email)) {
    return jsonResponse({ error: "Esta cuenta no tiene permiso para publicar." }, 403, corsHeaders);
  }
  if (!env.GITHUB_TOKEN) return jsonResponse({ error: "No se pudo completar la publicación." }, 503, corsHeaders);

  const contentLength = request.headers.get("Content-Length");
  if (contentLength !== null && (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_REQUEST_BODY_BYTES)) {
    return jsonResponse({ error: "La solicitud no es válida o es demasiado grande." }, 413, corsHeaders);
  }

  let body;
  try {
    body = JSON.parse(await readRequestBody(request, MAX_REQUEST_BODY_BYTES));
  } catch (error) {
    const status = error instanceof RequestTooLargeError ? 413 : 400;
    return jsonResponse({ error: status === 413 ? "La solicitud no es válida o es demasiado grande." : "La solicitud no es válida." }, status, corsHeaders);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "La solicitud no es válida." }, 400, corsHeaders);
  }

  const addonId = String(body.addon_id || "").trim();
  const version = String(body.version || "").trim();
  let downloadUrl = String(body.download_url || "").trim();
  const rawFileName = String(body.file_name || "").trim();
  const fileBase64 = String(body.file_base64 || "").trim();

  if (!/^[a-z0-9][a-z0-9-]*$/.test(addonId) ||
      !/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,99}$/.test(version) ||
      Boolean(rawFileName) !== Boolean(fileBase64)) {
    return jsonResponse({ error: "Revisa los datos de publicación." }, 400, corsHeaders);
  }

  let uploadedPath = "";
  if (fileBase64) {
    const safeName = sanitizeDownloadFilename(rawFileName);
    if (!safeName) return jsonResponse({ error: "El archivo no es válido." }, 400, corsHeaders);
    const byteLength = base64ByteLength(fileBase64);
    if (byteLength === null || byteLength > MAX_UPLOAD_BYTES) {
      return jsonResponse({ error: "El archivo no puede superar 10 MiB." }, 413, corsHeaders);
    }

    const repoPath = `assets/downloads/${safeName}`;
    try {
      await writeRepositoryFile(repoPath, fileBase64, env, `Upload add-on file for ${addonId} v${version}`);
    } catch {
      return jsonResponse({ error: "No se pudo guardar el archivo." }, 502, corsHeaders);
    }
    uploadedPath = `./${repoPath}`;
    if (!downloadUrl) downloadUrl = uploadedPath;
  }

  if (!downloadUrl || downloadUrl.length > 2048 || !isValidDownloadTarget(downloadUrl)) {
    return jsonResponse({ error: "La URL de descarga no es válida." }, 400, corsHeaders);
  }

  try {
    const dispatch = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/publicar-addon.yml/dispatches`, {
      method: "POST",
      headers: githubHeaders(env.GITHUB_TOKEN),
      body: JSON.stringify({ ref: BRANCH, inputs: { addon_id: addonId, version, download_url: downloadUrl } })
    });
    if (!dispatch.ok) return jsonResponse({ error: "No se pudo iniciar la publicación." }, 502, corsHeaders);
  } catch {
    return jsonResponse({ error: "No se pudo iniciar la publicación." }, 502, corsHeaders);
  }

  return jsonResponse({
    message: uploadedPath ? "Archivo recibido y publicación iniciada." : "Publicación iniciada."
  }, 200, corsHeaders);
}

async function getProfile(session, env) {
  const profileId = await profileKey(session.sub, env.SESSION_SECRET);
  const profiles = await readProfiles(env);
  const profile = profiles.find((item) => item && item.id === profileId);
  return profile ? publicProfile(profile) : {
    gamertag: "",
    displayName: session.googleName || "",
    avatar: ""
  };
}

function publicProfile(profile) {
  return {
    gamertag: typeof profile.gamertag === "string" ? profile.gamertag : "",
    displayName: typeof profile.displayName === "string" ? profile.displayName : "",
    avatar: typeof profile.avatar === "string" ? profile.avatar : ""
  };
}

async function getSession(request, env) {
  if (!hasStrongSessionSecret(env.SESSION_SECRET)) return null;
  const cookieHeader = request.headers.get("Cookie") || "";
  const token = cookieHeader.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  if (!token) return null;
  return verifySession(token, env.SESSION_SECRET);
}

async function signSession(payload, secret) {
  const encoded = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await sign(`${encoded}`, secret);
  return `${encoded}.${base64UrlEncode(signature)}`;
}

async function verifySession(token, secret) {
  const [encoded, signature, extra] = token.split(".");
  if (!encoded || !signature || extra) return null;
  try {
    const payloadBytes = base64UrlDecode(encoded);
    const signatureBytes = base64UrlDecode(signature);
    if (!await verify(`${encoded}`, signatureBytes, secret)) return null;
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    if (typeof payload.sub !== "string" || typeof payload.email !== "string" ||
        typeof payload.exp !== "number" || payload.exp <= Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}

async function verify(value, signature, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, signature, new TextEncoder().encode(value));
}

async function profileKey(subject, secret) {
  const digest = await sign(subject, secret);
  return base64UrlEncode(digest);
}

function sessionCookie(value, maxAge) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=${maxAge}`;
}

function hasStrongSessionSecret(secret) {
  return typeof secret === "string" && new TextEncoder().encode(secret).byteLength >= 32;
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
}

async function readProfiles(env) {
  const result = await getRepositoryFile(PROFILE_FILE, env);
  if (result === null) return [];
  return parseProfiles(await repositoryFileText(result));
}

async function saveProfile(profile, env) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const stored = await getRepositoryFile(PROFILE_FILE, env);
    const profiles = stored ? parseProfiles(await repositoryFileText(stored)) : [];
    const nextProfiles = profiles.filter((item) => item && item.id !== profile.id);
    nextProfiles.push(profile);
    const bytes = new TextEncoder().encode(JSON.stringify(nextProfiles, null, 2) + "\n");
    const payload = {
      message: "Update public profiles",
      content: encodeBase64(bytes),
      branch: BRANCH
    };
    if (stored && typeof stored.sha === "string") payload.sha = stored.sha;
    const response = await fetch(repositoryContentsUrl(PROFILE_FILE), {
      method: "PUT",
      headers: githubHeaders(env.GITHUB_TOKEN),
      body: JSON.stringify(payload)
    });
    if (response.ok) return;
    if (response.status !== 409 && response.status !== 422) throw new Error("Repository write failed");
  }
  throw new Error("Repository write conflict");
}

async function getRepositoryFile(path, env) {
  const url = repositoryContentsUrl(path);
  const response = await fetch(`${url}?ref=${encodeURIComponent(BRANCH)}`, { headers: githubHeaders(env.GITHUB_TOKEN) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Repository read failed");
  return response.json();
}

async function repositoryFileText(file) {
  if (typeof file.content === "string" && file.content.trim()) {
    const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, "")), (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  const response = await fetch(`https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/${PROFILE_FILE}`);
  if (!response.ok) throw new Error("Repository read failed");
  return response.text();
}

function parseProfiles(content) {
  const profiles = JSON.parse(content);
  if (!Array.isArray(profiles)) throw new Error("Invalid profile store");
  return profiles;
}

async function writeRepositoryFile(path, content, env, message) {
  const url = repositoryContentsUrl(path);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const lookup = await fetch(`${url}?ref=${encodeURIComponent(BRANCH)}`, { headers: githubHeaders(env.GITHUB_TOKEN) });
    let sha;
    if (lookup.ok) {
      const existing = await lookup.json();
      if (typeof existing.sha === "string") sha = existing.sha;
    } else if (lookup.status !== 404) {
      throw new Error("Repository lookup failed");
    }
    const payload = { message, content, branch: BRANCH };
    if (sha) payload.sha = sha;
    const response = await fetch(url, {
      method: "PUT",
      headers: githubHeaders(env.GITHUB_TOKEN),
      body: JSON.stringify(payload)
    });
    if (response.ok) return;
    if (response.status !== 409 && response.status !== 422) throw new Error("Repository write failed");
  }
  throw new Error("Repository write conflict");
}

function repositoryContentsUrl(path) {
  return `https://api.github.com/repos/${OWNER}/${REPO}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
}

function encodeBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

function validateAvatar(avatar) {
  if (!avatar || typeof avatar !== "object" || typeof avatar.type !== "string" || typeof avatar.data !== "string") return null;
  const acceptedTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
  if (!acceptedTypes.has(avatar.type) || avatar.data.length > Math.ceil(MAX_AVATAR_BYTES / 3) * 4) return null;
  const byteLength = base64ByteLength(avatar.data);
  if (byteLength === null || byteLength === 0 || byteLength > MAX_AVATAR_BYTES) return null;
  let bytes;
  try {
    bytes = Uint8Array.from(atob(avatar.data), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
  if (!matchesImageType(bytes, avatar.type)) return null;
  return { type: avatar.type, base64: avatar.data };
}

function matchesImageType(bytes, type) {
  if (type === "image/png") {
    return bytes.length >= 45 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
      bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a &&
      bytes[8] === 0 && bytes[9] === 0 && bytes[10] === 0 && bytes[11] === 13 &&
      bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52 &&
      bytes[bytes.length - 8] === 0x49 && bytes[bytes.length - 7] === 0x45 &&
      bytes[bytes.length - 6] === 0x4e && bytes[bytes.length - 5] === 0x44;
  }
  if (type === "image/jpeg") {
    return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
      bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
  }
  const webpChunk = String.fromCharCode(...bytes.subarray(12, 16));
  const chunkSize = bytes[16] | (bytes[17] << 8) | (bytes[18] << 16) | (bytes[19] << 24);
  return bytes.length >= 20 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
    bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 &&
    (webpChunk === "VP8 " || webpChunk === "VP8L" || webpChunk === "VP8X") &&
    (bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24)) === bytes.length - 8 &&
    chunkSize >= 0 && chunkSize <= bytes.length - 20;
}

class RequestTooLargeError extends Error {}

async function readRequestBody(request, maxBytes) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new RequestTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

function sanitizeDownloadFilename(name) {
  const base = name.split(/[\\/]/).pop().toLowerCase();
  const clean = base.replace(/[^a-z0-9._-]/g, "-").replace(/-+/g, "-");
  if (clean.length > 120 || !/^[a-z0-9][a-z0-9._-]*\.(mcaddon|mcpack|zip|mcworld)$/.test(clean)) return "";
  return clean;
}

function base64ByteLength(value) {
  if (value.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return value.length * 3 / 4 - padding;
}

function isValidDownloadTarget(target) {
  if (target.startsWith("./assets/downloads/")) {
    const filename = target.slice("./assets/downloads/".length);
    return !filename.includes("/") && /^[a-z0-9][a-z0-9._-]*\.(mcaddon|mcpack|zip|mcworld)$/.test(filename);
  }
  try {
    const url = new URL(target);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

function githubHeaders(token) {
  return {
    "Authorization": `Bearer ${token}`,
    "Accept": "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "luck-seid-publisher",
    "X-GitHub-Api-Version": "2022-11-28"
  };
}

function jsonResponse(data, status, extraHeaders = {}) {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  for (const [key, value] of Object.entries(extraHeaders)) if (value) headers[key] = value;
  return new Response(JSON.stringify(data), { status, headers });
}
