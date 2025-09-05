// Entrypoint - sets up express, views, routes and sockets
require('dotenv').config();
const http = require('http');
const express = require('express');
const path = require('path');
const { connectMongoose } = require('./config/mongoose');
const createServer = require('./server');

const app = express();
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// Routes
app.use('/api/sessions', require('./routes/sessions'));
app.use('/api/messages', require('./routes/messages'));

// Simple UI routes
app.get('/', (req, res) => res.render('index'));
app.get('/chat', (req, res) => res.render('chat'));

const PORT = process.env.PORT || 3000;

(async () => {
  await connectMongoose(process.env.MONGO_URI);
  const server = createServer(app); // attaches socket.io
  server.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));
})();