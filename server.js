#!/usr/bin/env node
'use strict';

const http = require('node:http');
const handler = require('./lib/handler');

const PORT = Number(process.env.PORT || 3000);

const server = http.createServer(handler);

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`  server running on :${PORT}`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));

module.exports = server;
