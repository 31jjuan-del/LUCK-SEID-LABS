const ALLOWED_EXTENSIONS = new Set([".mcaddon", ".mcpack", ".zip", ".mcworld"]);
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const OWNER = "31jjuan-del";
const REPO = "LUCK-SEID-LABS";
const BRANCH = "main";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = env.ALLOWED_ORIGIN || "";
    const corsHeaders = {
      "Access-Control-Allow-Origin": origin === allowedOrigin ? origin : "",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin"
    };

    if (request.method === "OPTIONS") {
      return origin === allowedOrigin && allowedOrigin
        ? new Response(null, { status: 204, headers: corsHeaders })
        : jsonResponse({ error: "Origen no autorizado." }, 403, corsHeaders);
    }
    if (request.method !== "POST") return jsonResponse({ error: "Método no permitido." }, 405, corsHeaders);
    if (!allowedOrigin || origin !== allowedOrigin) return jsonResponse({ error: "Origen no autorizado." }, 403, corsHeaders);

    const authHeader = request.headers.get("Authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!env.ADMIN_KEY || !token || token !== env.ADMIN_KEY) {
      return jsonResponse({ error: "Clave de administración inválida." }, 401, corsHeaders);
    }
    if (!env.GITHUB_TOKEN) return jsonResponse({ error: "Falta configurar GITHUB_TOKEN en el Worker." }, 500, corsHeaders);

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "JSON inválido." }, 400, corsHeaders);
    }

    const addonId = String(body.addon_id || "").trim();
    const version = String(body.version || "").trim();
    let downloadUrl = String(body.download_url || "").trim();
    const rawFileName = String(body.file_name || "").trim();
    const fileBase64 = String(body.file_base64 || "").trim();

    if (!/^[a-z0-9][a-z0-9-]*$/.test(addonId)) {
      return jsonResponse({ error: "addon_id inválido (usa minúsculas, números y guiones)." }, 400, corsHeaders);
    }
    if (!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,99}$/.test(version)) {
      return jsonResponse({ error: "Versión inválida." }, 400, corsHeaders);
    }
    if (Boolean(rawFileName) !== Boolean(fileBase64)) {
      return jsonResponse({ error: "file_name y file_base64 deben enviarse juntos." }, 400, corsHeaders);
    }

    let uploadedPath = "";
    if (fileBase64) {
      const safeName = sanitizeDownloadFilename(rawFileName);
      if (!safeName) return jsonResponse({ error: "Nombre o extensión de archivo no permitido." }, 400, corsHeaders);
      const byteLength = base64ByteLength(fileBase64);
      if (byteLength === null || byteLength > MAX_UPLOAD_BYTES) {
        return jsonResponse({ error: "El archivo debe ser Base64 válido y no superar 20 MiB." }, 413, corsHeaders);
      }

      const repoPath = `assets/downloads/${safeName}`;
      try {
        await uploadFileToGitHub({ path: repoPath, base64Content: fileBase64, token: env.GITHUB_TOKEN,
          message: `chore(downloads): subir ${safeName} para ${addonId} v${version}` });
      } catch (error) {
        return jsonResponse({ error: error instanceof Error ? error.message : "No se pudo subir el archivo." }, 502, corsHeaders);
      }
      uploadedPath = `./${repoPath}`;
      if (!downloadUrl) downloadUrl = uploadedPath;
    }

    if (!downloadUrl || downloadUrl.length > 2048 || !isValidDownloadTarget(downloadUrl)) {
      return jsonResponse({ error: "URL o ruta de descarga inválida." }, 400, corsHeaders);
    }

    const dispatch = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/publicar-addon.yml/dispatches`, {
      method: "POST",
      headers: githubHeaders(env.GITHUB_TOKEN),
      body: JSON.stringify({ ref: BRANCH, inputs: { addon_id: addonId, version, download_url: downloadUrl } })
    });
    if (!dispatch.ok) {
      const details = (await dispatch.text().catch(() => "")).slice(0, 200);
      return jsonResponse({ error: `Error al disparar workflow (HTTP ${dispatch.status}). ${details}` }, 502, corsHeaders);
    }

    return jsonResponse({
      message: uploadedPath ? `Archivo subido a ${uploadedPath} y workflow iniciado.` : "Workflow iniciado.",
      download_url: downloadUrl
    }, 200, corsHeaders);
  }
};

function sanitizeDownloadFilename(name) {
  const base = name.split(/[\\/]/).pop().toLowerCase();
  const clean = base.replace(/[^a-z0-9._-]/g, "-").replace(/-+/g, "-");
  if (clean.length > 120 || !/^[a-z0-9][a-z0-9._-]*\.(mcaddon|mcpack|zip|mcworld)$/.test(clean)) return "";
  return clean;
}

function base64ByteLength(value) {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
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

async function uploadFileToGitHub({ path, base64Content, token, message }) {
  const apiUrl = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
  const headers = githubHeaders(token);
  let sha;
  const lookup = await fetch(`${apiUrl}?ref=${encodeURIComponent(BRANCH)}`, { headers });
  if (lookup.ok) {
    const existing = await lookup.json();
    if (typeof existing.sha === "string") sha = existing.sha;
  } else if (lookup.status !== 404) {
    throw new Error(`No se pudo comprobar el archivo existente (HTTP ${lookup.status}).`);
  }

  const content = { message, content: base64Content, branch: BRANCH };
  if (sha) content.sha = sha;
  const response = await fetch(apiUrl, { method: "PUT", headers, body: JSON.stringify(content) });
  if (!response.ok) {
    const details = (await response.text().catch(() => "")).slice(0, 200);
    throw new Error(`No se pudo subir ${path} (HTTP ${response.status}). ${details}`);
  }
}

function jsonResponse(data, status, extraHeaders = {}) {
  const headers = { "Content-Type": "application/json; charset=utf-8" };
  for (const [key, value] of Object.entries(extraHeaders)) if (value) headers[key] = value;
  return new Response(JSON.stringify(data), { status, headers });
}
