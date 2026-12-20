/* 打包为单文件版：把 styles.css / data.js / app.js 内联进 index.html
 * 用法：node build.js  →  生成「竞赛雷达-单文件版.html」 */
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

const css = read('styles.css');
const data = read('data.js');
const app = read('app.js');
let html = read('index.html');

// 注意：必须用函数式替换，否则内容里的 "$$" 会被当成转义符吃掉
html = html.replace(
  '<link rel="stylesheet" href="styles.css" />',
  () => '<style>\n' + css + '\n</style>'
);
html = html.replace(
  '<script src="data.js"></script>',
  () => '<!-- 数据层（内联） -->\n<script>\n' + data + '\n</script>'
);
html = html.replace(
  '<script src="app.js"></script>',
  () => '<!-- 应用逻辑（内联） -->\n<script>\n' + app + '\n</script>'
);

html = html.replace(
  '<title>竞赛雷达 · 赛事情报与客观评价系统</title>',
  () => '<title>竞赛雷达 · 赛事情报与客观评价系统</title>\n<!-- 单文件版：样式 / 数据 / 逻辑全部内联，可单独发送，双击即可运行 -->'
);

const out = path.join(dir, '竞赛雷达-单文件版.html');
fs.writeFileSync(out, html, 'utf8');

// 另存一份纯 ASCII 文件名：.url/.lnk 快捷方式里带中文名在部分系统上会解码成乱码
const outAscii = path.join(dir, 'competition-radar.html');
fs.writeFileSync(outAscii, html, 'utf8');

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log('已生成:', out);
console.log('已生成:', outAscii);
console.log('体积:', kb(Buffer.byteLength(html)), '（原 4 个文件合计约', kb(Buffer.byteLength(css) + Buffer.byteLength(data) + Buffer.byteLength(app) + Buffer.byteLength(read('index.html'))), '）');
if (html.includes('href="styles.css"') || html.includes('src="app.js"')) {
  console.error('警告：仍有外部引用未替换');
}
