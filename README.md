# Flowza

Datei-Upload mit Download-Links. Kein npm-Paket nötig, nur Node.js (>= 18).
Speichert Dateien in Backblaze B2 (nicht lokal) — läuft damit auch auf Hostern ohne dauerhaften Speicher (z. B. Render Free Tier).

## Nötige Umgebungsvariablen (Secrets, NIE ins Repo committen)
| Name | Bedeutung |
|------|-----------|
| B2_KEY_ID | Application Key ID aus Backblaze |
| B2_APP_KEY | Application Key (geheim) aus Backblaze |
| B2_BUCKET_ID | Bucket-ID aus Backblaze |
| B2_BUCKET_NAME | Bucket-Name aus Backblaze |

Lokal: Werte in eine eigene `.env`-Datei schreiben (liegt in `.gitignore`, wird nie committed), dann starten mit:
```
node --env-file=.env server.js
```

## Weitere Einstellungen (optional)
| Name | Standard | Bedeutung |
|------|----------|-----------|
| PORT | 3000 | Port (Render setzt ihn selbst) |
| MAX_GB | 5 | Maximale Größe pro Datei in GB |
| KEEP_DAYS | 30 | Ordner nach X Tagen löschen, 0 = nie |

## Auf Render
1. Repo auf GitHub hochladen – **ohne** `.env`-Datei (die steht in `.gitignore`).
2. Render → New → Web Service → Repo wählen.
3. Runtime: Node · Build Command: leer lassen · Start Command: `node server.js`.
4. Unter "Environment" die vier B2_*-Variablen eintragen.
5. Deploy. Die Seite läuft unter der angezeigten `onrender.com`-Adresse.

## Sicherheit
- Der B2 Application Key ist auf dieses eine Bucket beschränkt (Read+Write) – nie einen Master Key hier einsetzen.
- Secrets gehören ausschließlich in die Umgebungsvariablen des Hosters, nie in eine Datei im Repo.
