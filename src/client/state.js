import {
  renderGame,
  renderCharacterSelection,
  renderLoreDialog,
  renderEventDialog,
  renderHauntDialog,
  renderGameOverDialog,
} from './render';

let lastUpdate = null;

export function initState() {}
export function getCurrentState() {
  return lastUpdate;
}

export function processGameUpdate(update) {
  lastUpdate = update;
  const waitMenu = document.getElementById('wait-for-players-menu');
  const gameView = document.getElementById('game-view');
  const characterMenu = document.getElementById('character-selection-menu');
  const startButton = document.getElementById('start-game-button');
  if (!update.started) {
    waitMenu.classList.remove('hidden');
    gameView.classList.add('hidden');
    characterMenu.classList.add('hidden');
  } else if (!update.me.character) {
    waitMenu.classList.add('hidden');
    gameView.classList.add('hidden');
    characterMenu.classList.remove('hidden');
    renderCharacterSelection(update);
  } else {
    waitMenu.classList.add('hidden');
    gameView.classList.remove('hidden');
    characterMenu.classList.add('hidden');
  }
  document.getElementById('choose-game-to-join-menu').classList.add('hidden');
  startButton.classList.toggle('hidden', !update.me.isHost);
  renderLoreDialog(update.pendingLore);
  renderEventDialog(update.pendingEvent);
  renderHauntDialog(update.haunt);
  renderGameOverDialog(update.gameOver, update.me.isHost);
  renderGame(update);
}
