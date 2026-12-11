# LUCK SEID LABS

## Cuenta y perfiles

El acceso usa Google Identity Services y el Worker `luck-seid-publisher`. Los perfiles y sus avatares se guardan en este repositorio y son públicos; no se almacenan correos electrónicos ni tokens de Google en el perfil. El inicio de sesión permite editar únicamente el perfil de la cuenta autenticada. La publicación conserva su flujo de GitHub Actions y se limita a las cuentas autorizadas en el Worker.

Antes de desplegar los cambios, configura el Worker:

- `ALLOWED_ORIGIN`: origen HTTPS exacto del sitio (sin ruta).
- `GOOGLE_CLIENT_ID`: ID de cliente OAuth para una aplicación web, con el origen del sitio autorizado en Google Cloud.
- `SESSION_SECRET`: secreto aleatorio de al menos 32 bytes para firmar sesiones.
- `GITHUB_TOKEN`: token con permisos para actualizar contenido y ejecutar el workflow del repositorio.
- `PUBLISHER_EMAILS`: direcciones de las cuentas verificadas que pueden publicar, separadas por comas.

Mantén los valores secretos únicamente en la configuración privada del Worker. El ID de cliente de Google es público y el Worker lo entrega al navegador para cargar el botón de Google. El sitio y el Worker deben usar HTTPS. El Worker configura la cookie de sesión como `HttpOnly`, `Secure` y `SameSite=None`; si el navegador bloquea cookies entre sitios, configura un dominio del Worker que comparta sitio con el frontend.

Los perfiles se persisten en `data/profiles.json` y las imágenes validadas se guardan en `assets/avatars/`. Se aceptan PNG, JPEG y WebP de hasta 2 MiB; el gamertag admite de 3 a 24 letras, números, espacios, guiones o guiones bajos.
