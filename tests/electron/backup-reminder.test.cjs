const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ui = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ui-components.js'), 'utf8');

test('the backup reminder uses a seven-day window', () => {
  assert.match(ui, /6048e5/);
  assert.match(ui, /BACKUP_REMINDER_ENABLED/);
  assert.match(ui, /BACKUP_REMINDER_LAST_SHOWN/);
});

test('the backup reminder re-checks while the app stays open', () => {
  assert.match(ui, /setInterval\(check, 36e5\)/);
  assert.match(ui, /window\.addEventListener\("focus", onFocus\)/);
  assert.match(ui, /document\.addEventListener\("visibilitychange", onVisible\)/);
  assert.match(ui, /clearInterval\(interval\)/);
});
