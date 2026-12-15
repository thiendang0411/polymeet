// Kiểm tra khóa API và đo tốc độ dịch / giọng đọc:  node bench.js
const path = require('path');
const fs = require('fs');
const ENV_FILE = path.join(__dirname, '.env');
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const { translate, providers } = require('./translator');
const tts = require('./tts');

const SAMPLES = [
  ['Giá này đã bao gồm phí vận chuyển đến cảng Busan.', 'vi', 'ko'],
  ['Chúng tôi cần thêm hai tuần để hoàn tất đơn hàng.', 'vi', 'ja'],
  ['Nous proposons une remise de dix pour cent sur les commandes annuelles.', 'fr', 'vi'],
  ['Can you send the updated quotation by Friday?', 'en', 'zh'],
];

(async () => {
  console.log(`Khóa có hiệu lực: ${providers.available.join(', ')}`);
  console.log(`Dịch nhanh: ${providers.fast} · Dịch chuẩn: ${providers.quality} · Giọng AI: ${tts.provider || 'chưa có (giọng trình duyệt)'}\n`);
  for (const mode of ['fast', 'quality']) {
    console.log(`== ${mode === 'fast' ? 'Phụ đề nhanh' : 'Bản dịch chuẩn'} ==`);
    for (const [text, from, to] of SAMPLES) {
      const t0 = Date.now();
      try {
        const out = await translate(text, from, to, { mode });
        console.log(`${String(Date.now() - t0).padStart(5)}ms  ${from}->${to}  ${out}`);
      } catch (e) { console.log(`  LỖI  ${from}->${to}  ${e.message}`); }
    }
    console.log('');
  }
})();
