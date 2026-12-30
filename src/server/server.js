const express = require('express');
const webpack = require('webpack');
const webpackDevMiddleware = require('webpack-dev-middleware');
const socketio = require('socket.io');

const Constants = require('../shared/constants');
// const Game = require('./game');
const GameList = require('./gameList');
const webpackConfig = require('../../webpack.dev');

// Setup an Express server
const app = express();
app.use(express.static('public'));

if (process.env.NODE_ENV === 'development') {
  // Setup Webpack for development
  const compiler = webpack(webpackConfig);
  app.use(webpackDevMiddleware(compiler));
} else {
  // Static serve the dist/ folder in production
  app.use(express.static('dist'));
}

// Listen on port
const port = process.env.PORT || 3000;
const server = app.listen(port);
console.log(`Server listening on port ${port}`);

// Setup socket.io
const io = socketio(server);

// Listen for socket.io connections
io.on('connection', socket => {
  console.log('Player connected!', socket.id);
  // Listen for game creation
  socket.on(Constants.MSG_TYPES.CREATE_GAME, createGame);
  // Listen for game list request
  socket.on(Constants.MSG_TYPES.ASK_FOR_GAME_LIST, getGameList);
  // Listen for game joining
  socket.on(Constants.MSG_TYPES.JOIN_GAME, joinGame);
  // Listen for game starting
  socket.on(Constants.MSG_TYPES.START_GAME, startGame);
  socket.on(Constants.MSG_TYPES.CHOOSE_CHARACTER, chooseCharacter);
  socket.on(Constants.MSG_TYPES.SUBMIT_ACTION, submitAction);
  socket.on(Constants.MSG_TYPES.SUBMIT_LORE, submitLore);
  socket.on(Constants.MSG_TYPES.CHOOSE_EVENT, chooseEvent);
  socket.on(Constants.MSG_TYPES.USE_ITEM, useItem);
  socket.on(Constants.MSG_TYPES.START_NEW_GAME, startNewGame);

  socket.on(Constants.MSG_TYPES.CHAT, message => {
    console.log('Chat message received:', message);
    const username = socket.username || 'Anonymous'; // Replace with actual username logic
    // Broadcast the chat message to all players
    io.emit(Constants.MSG_TYPES.CHAT, { username, message });
  });

  socket.on(Constants.MSG_TYPES.INPUT, handleInput);
  socket.on('disconnect', onDisconnect);
});

// Setup the Game List
const gameList = new GameList();

function createGame(username) {
  this.username = username || 'Anonymous';
  gameList.createGame(this, username);
}

function getGameList() {
  gameList.getAvailableGames(this);
}

function joinGame(gameId, username) {
  this.username = username || 'Anonymous';
  console.log(`Joining game ${gameId} as ${username}`);
  gameList.joinGame(this, gameId, username);
}

function startGame() {
  gameList.startGame(this);
}

function chooseCharacter(characterId, itemId, acknowledge) {
  const game = Object.values(gameList.games).find(
    existingGame => existingGame.players[this.id],
  );
  if (!game || !game.chooseCharacter(this, characterId, itemId)) {
    if (acknowledge) acknowledge(null);
    return;
  }
  if (acknowledge) acknowledge(game.createUpdate(game.players[this.id]));
}

function submitAction(action) {
  const game = Object.values(gameList.games).find(
    existingGame => existingGame.players[this.id],
  );
  if (game) game.queueAction(this, action);
}

function submitLore(key, value) {
  const game = Object.values(gameList.games).find(
    existingGame => existingGame.players[this.id],
  );
  if (game) game.submitLore(this, key, value);
}

function chooseEvent(choiceId) {
  const game = Object.values(gameList.games).find(
    existingGame => existingGame.players[this.id],
  );
  if (game) game.chooseEvent(this, choiceId);
}

function useItem(itemId) {
  const game = Object.values(gameList.games).find(
    existingGame => existingGame.players[this.id],
  );
  if (game) game.useItem(game.players[this.id], itemId);
}

function startNewGame() {
  const game = Object.values(gameList.games).find(
    existingGame => existingGame.players[this.id],
  );
  if (game) game.startNewGame(this);
}

function handleInput(dir) {
  const currentGame = Object.values(gameList.games).find(
    existingGame => existingGame.players[this.id],
  );
  if (currentGame) currentGame.handleInput(this, dir);
}

function onDisconnect() {
  console.log('Player disconnected!', this.id);
  gameList.endGame(this);
}
