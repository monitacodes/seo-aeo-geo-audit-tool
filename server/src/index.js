require('dotenv').config();
const { createApp } = require('./app');
const { createStore } = require('./store');

const PORT = process.env.PORT || 4000;
createStore().then((store) => {
  createApp(store).listen(PORT, () => {
    console.log(`SEO/AEO/GEO audit API listening on http://localhost:${PORT}`);
    console.log(process.env.MONGO_URI ? 'Storage: MongoDB' : 'Storage: local JSON file (set MONGO_URI for MongoDB)');
  });
}).catch((error) => { console.error('Failed to start:', error.message); process.exit(1); });
