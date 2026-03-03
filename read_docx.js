const fs = require('fs');
const zip = new (require('adm-zip'))(process.argv[2]);
const xml = zip.readAsText('word/document.xml');
console.log(xml.replace(/<[^>]+>/g, ' '));
