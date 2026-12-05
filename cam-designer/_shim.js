// 让 motion.js / geometry.js 在 Node 中加载的垫片（仅本地测试用）
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ctx = { window: {}, Math, console };
vm.createContext(ctx);
for (const f of ['motion.js', 'geometry.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, f), 'utf8'), ctx, { filename: f });
}
module.exports = ctx.window.CAM;
