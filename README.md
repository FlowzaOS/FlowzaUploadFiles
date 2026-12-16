# Flowza

Einfacher Datei-Upload mit Download-Links. Kein npm-Paket nötig, nur Node.js (>= 18).

## Lokal starten
```
node server.js
```
Dann `http://localhost:3000` öffnen.

## Einstellungen (Umgebungsvariablen)
| Name | Standard | Bedeutung |
|------|----------|-----------|
| PORT | 3000 | Port (Render setzt ihn selbst) |
| MAX_GB | 5 | Maximale Größe pro Datei in GB |
| KEEP_DAYS | 30 | Ordner nach X Tagen löschen, 0 = nie |
| UPLOAD_DIR | ./uploads | Speicherort der Dateien |

## Auf Render
1. Repo auf GitHub hochladen.
2. Render → New → Web Service → Repo wählen.
3. Runtime: Node · Build Command: leer lassen · Start Command: `node server.js`.
4. Deploy. Die Seite läuft unter der angezeigten `onrender.com`-Adresse.

Hinweis: Auf dem Gratis-Plan ist der Speicher nicht dauerhaft. Für dauerhafte Dateien braucht es einen Bezahlplan mit Disk (Mount `/data`, Variable `UPLOAD_DIR=/data`).
