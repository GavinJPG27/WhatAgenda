let currentSock = null;
let status = 'connecting'; // connecting | qr | open | close
let qr = null;

function setSock(sock) {
  currentSock = sock;
}

function getSock() {
  return currentSock;
}

function setStatus(value) {
  status = value;
  if (value !== 'qr') qr = null;
}

function getStatus() {
  return status;
}

function setQr(value) {
  qr = value;
}

function getQr() {
  return qr;
}

module.exports = { setSock, getSock, setStatus, getStatus, setQr, getQr };
