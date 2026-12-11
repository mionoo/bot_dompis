//webhook.js

const express = require('express');
const router = express.Router();


router.post('/aplikasilain', (req, res) => {
  console.log(req.body);
  res.json({ ok: true });
});

module.exports = router;
