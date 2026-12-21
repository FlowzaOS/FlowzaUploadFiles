# Flowza (Vercel + Backblaze B2)

Datei-Upload mit Download-Links. Die Dateien liegen in Backblaze B2, die Seite läuft auf Vercel.
Der Browser lädt **direkt zu B2** hoch (Vercel-Funktionen nehmen nur ca. 4,5 MB pro Request an).

## Einrichtung

### 1. Umgebungsvariablen in Vercel (Project → Settings → Environment Variables)
| Name | Bedeutung |
|------|-----------|
| B2_KEY_ID | Application Key ID |
| B2_APP_KEY | Application Key (geheim) |
| B2_BUCKET_ID | Bucket-ID |
| B2_BUCKET_NAME | Bucket-Name |
| KEEP_DAYS | optional, Standard 30 (0 = nie löschen) |
| MAX_GB | optional, Standard 5 |
| CRON_SECRET | optional, beliebiger langer Zufallswert – sichert den Cleanup-Endpunkt |

Der Key braucht Read+Write auf den Bucket (inkl. `shareFiles` für Download-Links, bei "Read and Write" enthalten).

### 2. CORS am B2-Bucket (einmalig)
```
B2_KEY_ID=<key mit writeBuckets> B2_APP_KEY=<key> B2_BUCKET_ID=<bucket-id> node scripts/set-cors.js
```
Optional `ALLOWED_ORIGINS="https://deine-domain.vercel.app"`. Danach den temporären Key wieder löschen.

### 3. Deploy
Repo zu GitHub pushen → bei Vercel "Add New Project" → importieren → Deploy. Oder `npx vercel --prod`.

## Aufbau
- `public/index.html` – Oberfläche
- `api/folder.js` – neue Ordner-ID
- `api/upload-url.js` – Upload-URL + Token für direkten Upload zu B2
- `api/d.js` – Download-Seite (`/d/<id>`)
- `api/f.js` – Datei-Download (Weiterleitung auf signierten B2-Link)
- `api/cleanup.js` – täglicher Cron, löscht Ordner nach KEEP_DAYS
