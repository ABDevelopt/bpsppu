const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware untuk menyajikan aset statis dari folder public
app.use(express.static(path.join(__dirname, 'public')));

// Health check / API status endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    app: 'BPS PPU Web Portal',
    timestamp: new Date().toISOString()
  });
});

// Fallback route untuk melayani index.html pada semua request
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Menjalankan server
app.listen(PORT, () => {
  console.log('====================================================');
  console.log(`🚀 Server BPS PPU aktif di: http://localhost:${PORT}`);
  console.log(`📊 Lingkungan: ${process.env.NODE_ENV || 'development'}`);
  console.log('====================================================');
});
