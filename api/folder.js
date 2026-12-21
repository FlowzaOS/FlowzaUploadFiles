const { newId, json } = require('./_util');

module.exports = (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { error: 'method not allowed' }); }
  const id = newId();
  console.log(`[folder] neu: ${id}`);
  json(res, 200, { id });
};
