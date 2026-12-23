'use strict';

const { handleRequest, ensureReady } = require('../server');

module.exports = async function (req, res) {
  try {
    await ensureReady();
    return await handleRequest(req, res);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err.message || 'Internal Server Error' }));
  }
};
