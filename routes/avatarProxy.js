const express = require('express');
const router = express.Router();
const axios = require('axios');

router.get('/', async (req, res) => {
  const { url } = req.query;
  if (!url) {
    return res.status(400).json({ error: 'URL parameter is required' });
  }

  try {
    const response = await axios({
      method: 'get',
      url: url,
      responseType: 'stream',
    });

    // Forward image with caching headers
    res.set({
      'Cache-Control': 'public, max-age=86400', // 1 day
      'Content-Type': response.headers['content-type'],
    });

    response.data.pipe(res);
  } catch (error) {
    console.error('Avatar proxy error:', error.message);
    res.status(502).json({ error: 'Failed to fetch avatar' });
  }
});

module.exports = router;
