import { downloadNsfwModels } from '../server/core/ai/nsfwModelDownload';

downloadNsfwModels((label, done, total) => {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  process.stdout.write(`\r${label} — ${pct}%`);
})
  .then(() => {
    console.log('\nNSFW model downloaded.');
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
