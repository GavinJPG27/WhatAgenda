const QRCode = require('qrcode');

async function qrToDataUrl(text) {
  return QRCode.toDataURL(text, { margin: 1, scale: 8 });
}

module.exports = { qrToDataUrl };
