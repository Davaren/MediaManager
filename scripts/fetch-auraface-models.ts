import { downloadAuraFaceModels } from '../server/core/ai/auraFaceDownload';

downloadAuraFaceModels((label, done, total) => {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  process.stdout.write(`\r${label} — ${pct}%`);
}).then(() => {
  console.log('\nAuraFace models downloaded.');
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
