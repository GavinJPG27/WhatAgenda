const { EventEmitter } = require('events');

const hub = new EventEmitter();
hub.setMaxListeners(50);

module.exports = hub;
