# Flowza — Vercel-Version

Datei-Upload mit Download-Links, Backblaze B2 als Speicher. Das ist die auf
Vercel umgebaute Fassung des Projekts — nicht einfach `server.js` hochladen,
Vercel kann keinen Dauer-Prozess mit `http.createServer` + `.listen()` hosten.
Stattdessen: eine Funktion pro Route unter `/api`, `index.html` liegt statisch
in `/public`.

## Der wichtige Unterschied zur Render-Version

Vercel-Functions akzeptieren Request-Bodies nur bis **4.5 MB**. Die alte
Variante hat Uploads durch den Server geleitet (`POST /api/upload/:id` mit der
Datei im Body) — das geht hier nicht mehr, sonst bricht jeder Upload > 4.5 MB
mit `413 FUNCTION_PAYLOAD_TOO_LARGE` ab.

Deshalb läuft der Upload jetzt zweistufig:
1. Browser fragt `/api/upload-url/:id` (winzige JSON-Antwort) nach einer
   B2-Upload-URL + Token.
2. Browser lädt die Datei **direkt zu Backblaze B2 hoch**, am Vercel-Server
   vorbei. Fortschrittsanzeige funktioniert weiterhin (XHR `upload.onprogress`
   zeigt den Fortschritt des direkten Uploads).

`index.html` ist bereits entsprechend angepasst.

## Nötig: CORS-Regel im B2-Bucket

Weil der Browser jetzt direkt auf `https://<pod>.backblazeb2.com/...` POSTet,
muss der Bucket das erlauben. Im Backblaze-Dashboard oder per B2-CLI:

```json
[
  {
    "corsRuleName": "flowza-direct-upload",
    "allowedOrigins": ["https://DEINE-APP.vercel.app"],
    "allowedOperations": ["b2_upload_file", "b2_upload_part"],
    "allowedHeaders": ["authorization", "content-type", "x-bz-file-name", "x-bz-content-sha1"],
    "maxAgeSeconds": 3600
  }
]
```

Mit der B2-CLI: `b2 bucket update --cors-rules "$(cat cors.json)" <bucket-name> allPrivate`
(Platzhalter-Domain durch deine echte `*.vercel.app`- oder Custom-Domain ersetzen.
Nach jedem Domain-Wechsel muss die Regel aktualisiert werden.)

## Downloads

`GET /f/:id/:name` läuft weiterhin über eine Vercel-Function, die die Datei von
B2 durchreicht (Response-Bodies sind nicht auf 4.5 MB begrenzt, nur die
Funktionslaufzeit zählt — siehe unten).

## Variablen (Environment Variables in Vercel setzen, Projekt → Settings → Environment Variables)

| Name | Bedeutung |
|------|-----------|
| B2_KEY_ID | Application Key ID aus Backblaze |
| B2_APP_KEY | Application Key (geheim) |
| B2_BUCKET_ID | Bucket-ID |
| B2_BUCKET_NAME | Bucket-Name |
| MAX_GB | Max. Dateigröße (Standard 5) |
| KEEP_DAYS | Ordner nach X Tagen löschen, 0 = nie (Standard 30) |
| CRON_SECRET | optional: Bearer-Token zum Schutz von `/api/cleanup` gegen manuelle Aufrufe |

## Deploy

```
npm i -g vercel
vercel          # erstes Deploy / Projekt verknüpfen
vercel --prod   # Produktions-Deploy
```

Oder: Repo zu GitHub pushen, in Vercel importieren, Env-Variablen eintragen,
Deploy.

## Aufräumen (Cleanup)

Der alte `setInterval(cleanup, 3600*1000)` lief dauerhaft im Prozess — auf
Vercel gibt es keinen Dauerprozess, jede Function-Invocation ist isoliert und
kurzlebig. Cleanup läuft jetzt über **Vercel Cron** (`vercel.json`, Route
`/api/cleanup`), standardmäßig täglich um 03:00 UTC.

**Hobby-Plan-Limit:** Cron-Jobs laufen auf dem kostenlosen Hobby-Plan höchstens
einmal pro Tag — ein häufigerer Schedule lässt das Deployment fehlschlagen.
Für stündliches Aufräumen (wie im Original) wird der Pro-Plan benötigt.

## Download-Zeitlimit

`/f/:id/:name` streamt die Datei durch die Function hindurch, läuft also in
das Funktions-Zeitlimit (`maxDuration`, hier auf 60s gesetzt). Für sehr große
oder sehr langsame Downloads kann das knapp werden — Workaround wäre, B2s
eigene (signierte) Download-URLs zu nutzen und per 302 dorthin umzuleiten,
statt durchzuleiten. Für die meisten Dateigrößen reicht die aktuelle Lösung.

## Sicherheit

- Der B2 Application Key bleibt auf dieses eine Bucket beschränkt (Read+Write)
  — nie einen Master Key einsetzen.
- Secrets gehören ausschließlich in Vercels Environment Variables, nie in eine
  Datei im Repo.
