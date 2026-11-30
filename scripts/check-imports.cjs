const fs = require('fs');
const path = require('path');

const files = [
  'settings-config.js',
  'unified-resource-manager.js',
  'session-services.js',
  'ui-components.js'
];

for (const file of files) {
  const content = fs.readFileSync(path.join('public/assets', file), 'utf8');
  const importRegex = /import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/g;
  let match;
  
  console.log('\n=== ' + file + ' ===');
  
  while ((match = importRegex.exec(content)) !== null) {
    const rawNames = match[1].split(',').map(s => s.trim()).filter(Boolean);
    const from = match[2];
    
    if (from === './vendor.js') continue;
    
    // Get the imported name (before 'as', or the full name if no 'as')
    const names = rawNames.map(n => {
      const parts = n.split(/\s+as\s+/);
      return { imported: parts[0].trim(), local: parts[parts.length - 1].trim() };
    });
    
    try {
      const modPath = path.join('public/assets', from.replace('./', ''));
      if (!fs.existsSync(modPath)) {
        console.log('  MISSING FILE: ' + from);
        continue;
      }
      const mod = fs.readFileSync(modPath, 'utf8');
      const exportMatch = mod.match(/export\s*\{([^}]+)\}/);
      if (!exportMatch) {
        console.log('  NO EXPORTS in ' + from);
        continue;
      }
      // Get export aliases (the name after 'as')
      const exports = exportMatch[1].split(',').map(s => {
        const parts = s.trim().split(/\s+as\s+/);
        return parts.length > 1 ? parts[1].trim() : parts[0].trim();
      }).filter(Boolean);
      
      for (const { imported, local } of names) {
        if (!exports.includes(imported)) {
          console.log('  BROKEN: "' + imported + '" not exported from ' + from);
          console.log('    Available exports: ' + exports.join(', '));
        }
      }
    } catch(e) {
      console.log('  ERROR: ' + e.message);
    }
  }
}
