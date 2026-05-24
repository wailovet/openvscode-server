const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

const vsdaDir = path.join(ROOT, 'node_modules', 'vsda');
const wasmDir = path.join(vsdaDir, 'rust', 'web');

fs.mkdirSync(wasmDir, { recursive: true });

// Minimal valid WASM stub (just magic + version bytes)
const minimalWasm = Buffer.from([
  0x00, 0x61, 0x73, 0x6d, // magic: \0asm
  0x01, 0x00, 0x00, 0x00  // version: 1
]);
fs.writeFileSync(path.join(wasmDir, 'vsda_bg.wasm'), minimalWasm);
console.log('[vsda] Created stub vsda_bg.wasm');

// AMD module that the browser's importAMDNodeModule loads
fs.writeFileSync(path.join(wasmDir, 'vsda.js'), `
define("vsda", ["require", "exports"], function (require, exports) {
  "use strict";
  var Validator = (function () {
    function Validator() {}
    Validator.prototype.create = function () {};
    Validator.prototype.validate = function (input) { return 'valid'; };
    return Validator;
  }());
  var Signer = (function () {
    function Signer() {}
    Signer.prototype.sign = function (input) { return 'signed:' + input; };
    return Signer;
  }());
  exports.validator = Validator;
  exports.signer = Signer;
});
`.trim());
console.log('[vsda] Created vsda.js AMD module');

// CommonJS entry for Node.js require('vsda')
fs.writeFileSync(path.join(vsdaDir, 'index.js'), `
class Validator {
  create() {}
  validate(input) { return 'valid'; }
}
class Signer {
  sign(input) { return 'signed:' + input; }
}
exports.validator = Validator;
exports.signer = Signer;
`.trim());
console.log('[vsda] Created index.js (CommonJS) stub');
