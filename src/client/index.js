// Learn more about this file at:
// https://victorzhou.com/blog/build-an-io-game-part-1/#3-client-entrypoints
import {
  createGame,
  askForGameList,
  connect,
  startGame,
  sendChatToServer,
} from './networking';
import { processGameUpdate } from './state';
import { addChatMessage, setupChat } from './chatlog';
import { downloadAssets } from './assets';

// I'm using a tiny subset of Bootstrap here for convenience - there's some wasted CSS,
// but not much. In general, you should be careful using Bootstrap because it makes it
// easy to unnecessarily bloat your site.
import './css/bootstrap-reboot.css';
import './css/main.css';


const startMenu = document.getElementById('opening-menu');
const createGameButton = document.getElementById('create-game-button');
const waitForPlayersMenu = document.getElementById('wait-for-players-menu');
const joinGameButton = document.getElementById('join-game-button');
const chooseGameToJoinMenu = document.getElementById('choose-game-to-join-menu');
const startGameButton = document.getElementById('start-game-button');

const usernameInput = document.getElementById('username-input');

Promise.all([
  connect(onGameOver, processGameUpdate, addChatMessage),
  downloadAssets(),
]).then(() => {
  setupChat(sendChatToServer);
  startMenu.classList.remove('hidden');
  usernameInput.focus();
  createGameButton.onclick = () => {
    // Create a new game!
    startMenu.classList.add('hidden');
    console.log(`Creating new game for ${usernameInput.value}`);
    createGame(usernameInput.value);
    waitForPlayersMenu.classList.remove('hidden');
  };
  joinGameButton.onclick = () => {
    // Join an existing game!
    startMenu.classList.add('hidden');
    console.log(`${usernameInput.value} wants to join a game`);
    askForGameList();
    chooseGameToJoinMenu.classList.remove('hidden');
  };
  startGameButton.onclick = () => {
    // Start the game
    startGame();
  };
  // usernameInput.focus();
  // playButton.onclick = () => {
  // Play!
  // play(usernameInput.value);
  // playMenu.classList.add('hidden');
  // initState();
  // startCapturingInput();
  // startRendering();
  // setLeaderboardHidden(false);
  // };
}).catch(console.error);

function onGameOver() {
  // stopCapturingInput();
  // stopRendering();
  // playMenu.classList.remove('hidden');
  // setLeaderboardHidden(true);
}
