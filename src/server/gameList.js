const Constants = require('../shared/constants');

const Game = require('./game');


class GameList {
  constructor() {
    this.games = {};
  }

  createGame(socket, username) {
    console.log(`Creating game for ${username}`);
    // const gameId = this.generateGameId();
    const game = new Game(`${username}'s House`, socket.id);
    this.games[socket.id] = game;
    game.addPlayer(socket, username);
    // socket.join(socket.id);
    // socket.emit(Constants.MSG_TYPES.GAME_UPDATE, game.getState());
  }

  getAvailableGames(socket) {
    // Send list of available games to the player, but only if canJoin is true
    const availableGames = Object.values(this.games).filter(game => game.canJoin);
    const gameList = availableGames.map(game => ({ name: game.name, id: game.id }));
    socket.emit(Constants.MSG_TYPES.GAME_LIST, gameList);
    console.log('Sending available games to player');
  }

  joinGame(socket, gameId, username) {
    console.log(`Joining game ${gameId} as ${username}`);
    const game = this.games[gameId];
    if (game && game.canJoin && Object.keys(game.players).length < 10) {
      game.addPlayer(socket, username);
    } else {
      console.log(`Game ${gameId} is not available`);
    }
  }

  startGame(socket) {
    // determine which game the player is in
    const currentGame = Object.values(this.games).find(
      existingGame => existingGame.players[socket.id],
    );
    if (currentGame) {
      if (currentGame.hostId !== socket.id) {
        console.log(`Only the host can start ${currentGame.name}`);
        socket.emit(Constants.MSG_TYPES.CHAT, {
          username: 'System',
          message: 'Only the host can start the game.',
        });
        return;
      }
      console.log(`Starting game ${currentGame.name}`);
      currentGame.start();
    } else {
      console.log(`Game not found for player ${socket.id}`);
    }
  }

  endGame(socket) {
    // determine which game the player is in
    const currentGame = Object.values(this.games).find(
      existingGame => existingGame.players[socket.id],
    );
    if (currentGame) {
      console.log(`Ending game ${currentGame.name}`);
      currentGame.removePlayer(socket);
      if (Object.keys(currentGame.players).length === 0) {
        clearInterval(currentGame.updateInterval);
        clearInterval(currentGame.roundTimeout);
        delete this.games[currentGame.id];
      } else {
        currentGame.broadcastPlayerList();
        currentGame.sendGameData();
      }
    } else {
      console.log(`Game not found for player ${socket.id}`);
    }
  }
}

module.exports = GameList;
