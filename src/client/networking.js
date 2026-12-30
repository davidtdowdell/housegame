import io from 'socket.io-client';
import { listPlayers, listGames } from './playerList';

const Constants = require('../shared/constants');

const socketProtocol = window.location.protocol.includes('https') ? 'wss' : 'ws';
const socket = io(`${socketProtocol}://${window.location.host}`, { reconnection: false });
let gameUpdateHandler = null;

const connectedPromise = new Promise(resolve => socket.on('connect', resolve));

export const joinSelectedGame = (gameId, username) => {
  socket.emit(Constants.MSG_TYPES.JOIN_GAME, gameId, username);
};

export const connect = (onGameOver, onGameUpdate, onChat) => connectedPromise.then(() => {
  gameUpdateHandler = onGameUpdate;
  socket.on(Constants.MSG_TYPES.PLAYER_LIST, listPlayers);
  socket.on(Constants.MSG_TYPES.GAME_LIST, data => listGames(data, joinSelectedGame));
  socket.on(Constants.MSG_TYPES.GAME_UPDATE, onGameUpdate);
  socket.on(Constants.MSG_TYPES.GAME_OVER, onGameOver);
  socket.on(Constants.MSG_TYPES.CHAT, onChat);
  socket.on('disconnect', () => {
    document.getElementById('disconnect-modal').classList.remove('hidden');
  });
});

export const createGame = username => socket.emit(Constants.MSG_TYPES.CREATE_GAME, username);
export const askForGameList = () => socket.emit(Constants.MSG_TYPES.ASK_FOR_GAME_LIST);
export const startGame = () => socket.emit(Constants.MSG_TYPES.START_GAME);
export const chooseCharacter = (characterId, itemId) => {
  socket.emit(Constants.MSG_TYPES.CHOOSE_CHARACTER, characterId, itemId, update => {
    if (update && gameUpdateHandler) gameUpdateHandler(update);
  });
};
export const submitAction = action => socket.emit(Constants.MSG_TYPES.SUBMIT_ACTION, action);
export const useItem = itemId => socket.emit(Constants.MSG_TYPES.USE_ITEM, itemId);
export const startNewGame = () => socket.emit(Constants.MSG_TYPES.START_NEW_GAME);
export const submitLore = (key, value) => {
  socket.emit(Constants.MSG_TYPES.SUBMIT_LORE, key, value);
};
export const chooseEvent = choiceId => socket.emit(Constants.MSG_TYPES.CHOOSE_EVENT, choiceId);
export const sendChatToServer = message => socket.emit(Constants.MSG_TYPES.CHAT, message);
