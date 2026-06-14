const Database = require('better-sqlite3');
const path =
  'C:\\Users\\ddown\\AppData\\Roaming\\media-manager\\backup-cache\\546c7d45-f8f7-44f6-bc09-bb74ab215a93\\3d0d7e5fb2ce288813306e4d4636395e047a3d28.db';

try {
  const db = new Database(path, { readonly: true });
  const msgGroup = db
    .prepare("SELECT COUNT(*) AS c FROM msg_group")
    .get();
  console.log('electron-open-ok', msgGroup);
  db.close();
} catch (e) {
  console.error('electron-open-fail', e.message);
  process.exit(1);
}
