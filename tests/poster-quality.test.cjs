const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('Ahmedabad and Rajkot use a full rounded date badge without a square patch', () => {
  for (const file of ['poster-render.js', 'poster-rajkot.js']) {
    const source = read(file);
    assert.match(source, /roundRect\(1308,19,210,61,30\.5\)|box\(1308,19,210,61,30\.5/);
    assert.doesNotMatch(source, /fillRect\(1332,30,16[01],39\)|rect\(1332,30,16[01],39/);
  }
});

test('poster loads the 3x realistic HD master and both renderers export it at 3x', () => {
  assert.match(read('poster.js'), /ahmedabad-template-hd-v3\.png/);
  assert.equal(fs.existsSync(path.join(root, 'assets/poster/ahmedabad-template-hd-v3.png')), true);
  assert.match(read('poster-render.js'), /Math\.min\(3,/);
  assert.match(read('poster-rajkot.js'), /Math\.min\(3,/);
  assert.match(read('poster-render.js'), /naturalWidth\/1536/);
  assert.match(read('poster-rajkot.js'), /naturalWidth\/1536/);
});
