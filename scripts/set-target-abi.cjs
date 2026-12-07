const fs = require('fs');
const path = require('path');

const propsFile = path.join(__dirname, '..', 'src-tauri', 'gen', 'android', 'app', 'tauri.properties');
const abi = process.argv[2] || '';

let content = fs.existsSync(propsFile) ? fs.readFileSync(propsFile, 'utf8') : '';
content = content.replace(/\n?tauri\.target\.abi=.*/g, '');

if (abi) {
  content = content.trimEnd() + `\ntauri.target.abi=${abi}\n`;
}

fs.writeFileSync(propsFile, content);
console.log(`tauri.target.abi=${abi || '(cleared)'}`);
