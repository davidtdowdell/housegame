import {
  chooseCharacter,
  submitAction,
  submitLore,
  chooseEvent,
  useItem,
  startNewGame,
} from './networking';

let selectedCharacterId = null;
let activeLoreKey = null;
let activeEventId = null;
let activeHauntId = null;
let dismissedHauntId = null;
let activeGameOverId = null;
let dismissedGameOverId = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export default renderGame;
export { renderGame, renderCharacterSelection };

function button(text, handler) {
  const node = el('button', 'action-button', text);
  node.onclick = handler;
  return node;
}

function renderCharacterToken(player, isMe) {
  const token = el('div', `character-token${player.ghost ? ' is-ghost' : ''}`);
  let avatarLabel = '?';
  let subtitle = `${player.character ? player.character.name : 'Unchosen'}`;
  if (player.ghost) {
    avatarLabel = 'G';
    subtitle = 'Ghost';
  } else if (player.character) {
    avatarLabel = player.character.name.slice(0, 2).toUpperCase();
  }
  if (player.infected && !player.ghost) subtitle += ' · Infected';
  const avatar = el(
    'span',
    'character-token-avatar',
    avatarLabel,
  );
  const details = el('span', 'character-token-details');
  details.appendChild(el('strong', '', `${player.username}${isMe ? ' (you)' : ''}`));
  details.appendChild(el(
    'small',
    '',
    subtitle,
  ));
  token.appendChild(avatar);
  token.appendChild(details);
  token.style.setProperty('--token-color', player.infected ? '#a52e32' : playerColor(player.id));
  token.title = `${player.username}: ${details.textContent}`;
  token.setAttribute('aria-label', token.title);
  return token;
}

function playerColor(id) {
  const seed = String(id || '').split('').reduce(
    (value, character) => (value * 31 + character.charCodeAt(0)) % 360,
    0,
  );
  return `hsl(${seed} 55% 38%)`;
}

function renderCharacterSelection(update) {
  const choices = document.getElementById('character-choices');
  const itemChoices = document.getElementById('starting-item-choices');
  const instructions = document.getElementById('selection-instructions');
  choices.innerHTML = '';
  itemChoices.innerHTML = '';
  if (!update.me || update.me.character) return;
  const chosenCharacter = update.characterOptions.find(
    character => character.id === selectedCharacterId,
  );
  if (chosenCharacter) {
    instructions.textContent = `Choose a starting item for ${chosenCharacter.name}.`;
    choices.appendChild(button('Choose a different character', () => {
      selectedCharacterId = null;
      renderCharacterSelection(update);
    }));
    itemChoices.appendChild(el(
      'div',
      'selection-character',
      `${chosenCharacter.name} — Brains ${chosenCharacter.brains} | Brawn ${chosenCharacter.brawn} | Booyah ${chosenCharacter.booyah}`,
    ));
    update.itemOptions.forEach(item => {
      itemChoices.appendChild(button(`Start with ${item.name}`, () => {
        chooseCharacter(chosenCharacter.id, item.id);
      }));
    });
    return;
  }

  instructions.textContent = 'First choose a character.';
  update.characterOptions.forEach(character => {
    const card = el('div', 'choice-card');
    card.appendChild(el('strong', '', character.name));
    card.appendChild(el(
      'div',
      '',
      `Brains ${character.brains} | Brawn ${character.brawn} | Booyah ${character.booyah}`,
    ));
    card.appendChild(button('Choose this character', () => {
      selectedCharacterId = character.id;
      renderCharacterSelection(update);
    }));
    choices.appendChild(card);
  });
}

export function renderLoreDialog(pendingLore) {
  const dialog = document.getElementById('lore-dialog');
  const form = document.getElementById('lore-form');
  const input = document.getElementById('lore-input');
  const label = document.getElementById('lore-label');
  const description = document.getElementById('lore-description');
  const submit = document.getElementById('lore-submit');
  form.onsubmit = event => {
    event.preventDefault();
    if (!activeLoreKey || !input.value.trim()) return;
    input.disabled = true;
    submit.disabled = true;
    submitLore(activeLoreKey, input.value);
  };

  if (!pendingLore) {
    activeLoreKey = null;
    dialog.classList.add('hidden');
    input.value = '';
    input.disabled = false;
    submit.disabled = false;
    return;
  }
  if (activeLoreKey === pendingLore.key) return;

  activeLoreKey = pendingLore.key;
  label.textContent = pendingLore.label;
  description.textContent = 'The story needs this detail before it can continue.';
  input.value = '';
  input.disabled = false;
  submit.disabled = false;
  dialog.classList.remove('hidden');
  input.focus();
}

export function renderEventDialog(pendingEvent) {
  const dialog = document.getElementById('event-dialog');
  const title = document.getElementById('event-title');
  const description = document.getElementById('event-description');
  const choices = document.getElementById('event-choices');
  if (!pendingEvent) {
    activeEventId = null;
    dialog.classList.add('hidden');
    choices.innerHTML = '';
    return;
  }
  if (activeEventId === pendingEvent.id) return;

  activeEventId = pendingEvent.id;
  title.textContent = pendingEvent.title;
  description.textContent = pendingEvent.description;
  choices.innerHTML = '';
  pendingEvent.choices.forEach(choice => {
    const option = el('div', 'event-choice');
    option.appendChild(el('p', '', choice.detail));
    const select = button(choice.label, () => {
      choices.querySelectorAll('button').forEach(buttonElement => {
        buttonElement.setAttribute('disabled', 'disabled');
      });
      chooseEvent(choice.id);
    });
    option.appendChild(select);
    choices.appendChild(option);
  });
  dialog.classList.remove('hidden');
}

export function renderHauntDialog(haunt) {
  const dialog = document.getElementById('haunt-dialog');
  const title = document.getElementById('haunt-title');
  const description = document.getElementById('haunt-description');
  const role = document.getElementById('haunt-role');
  const close = document.getElementById('haunt-close');
  if (!haunt || dismissedHauntId === haunt.id) {
    activeHauntId = null;
    dialog.classList.add('hidden');
    return;
  }
  if (activeHauntId === haunt.id) return;

  activeHauntId = haunt.id;
  title.textContent = `The Haunt: ${haunt.name}`;
  description.textContent = haunt.description;
  role.textContent = haunt.roleDescription;
  close.onclick = () => {
    dismissedHauntId = haunt.id;
    dialog.classList.add('hidden');
  };
  dialog.classList.remove('hidden');
  close.focus();
}

export function renderGameOverDialog(gameOver, isHost) {
  const dialog = document.getElementById('game-over-dialog');
  const title = document.getElementById('game-over-title');
  const summary = document.getElementById('game-over-summary');
  const restart = document.getElementById('start-new-game-button');
  if (!gameOver || dismissedGameOverId === gameOver.id) {
    activeGameOverId = null;
    dialog.classList.add('hidden');
    return;
  }
  if (activeGameOverId === gameOver.id) return;

  activeGameOverId = gameOver.id;
  title.textContent = gameOver.title;
  summary.textContent = `${gameOver.summary} The game lasted ${gameOver.rounds} rounds.`;
  restart.textContent = isHost ? 'Start new game' : 'Close summary';
  restart.onclick = () => {
    if (isHost) {
      restart.disabled = true;
      startNewGame();
    } else {
      dismissedGameOverId = gameOver.id;
      dialog.classList.add('hidden');
    }
  };
  restart.disabled = false;
  dialog.classList.remove('hidden');
}

function renderGame(update) {
  document.getElementById('game-name-value').textContent = update.name;
  document.getElementById('turn-indicator').textContent =
    `Round ${update.round}${update.haunt ? ` - Haunt: ${update.haunt.name}` : ''}`;

  const player = update.me;
  const stats = document.getElementById('stats');
  if (player) {
    const conditions = [player.ghost && 'GHOST', player.infected && 'INFECTED', player.team !== null && `TEAM ${player.team + 1}`].filter(Boolean);
    stats.innerHTML = '';
    stats.appendChild(el('h3', '', player.character ? player.character.name : 'Choose a character'));
    stats.appendChild(el('div', '', `Username: ${player.username}`));
    stats.appendChild(el('div', '', `Brains ${player.stats.brains} | Brawn ${player.stats.brawn} | Booyah ${player.stats.booyah}`));
    stats.appendChild(el('div', 'conditions', conditions.join('  ')));
  }

  const inventory = document.getElementById('inventory');
  inventory.innerHTML = '';
  (player.items || []).forEach(item => {
    const row = el('div', 'inventory-item');
    row.appendChild(el('strong', '', item.name));
    row.appendChild(el('span', '', item.description));
    row.appendChild(el('span', 'item-effect-description', item.effectDescription || 'No known effect.'));
    if (item.effect !== 'cure') {
      const useButton = button('Use item', () => useItem(item.id));
      useButton.disabled = update.actionPending || update.gameOver || player.ghost || player.infected;
      row.appendChild(useButton);
    }
    inventory.appendChild(row);
  });

  const board = document.getElementById('room-board');
  board.innerHTML = '';
  const centerX = player.room.x;
  const centerY = player.room.y;
  update.rooms.forEach(room => {
    const tile = el('div', 'room-tile');
    tile.style.gridColumn = `${room.x - centerX + 3}`;
    tile.style.gridRow = `${room.y - centerY + 3}`;
    tile.tabIndex = 0;
    tile.setAttribute('aria-label', `${room.name}. Select to read the description.`);
    if (room.x === centerX && room.y === centerY) tile.classList.add('current-room');
    tile.appendChild(el('strong', 'room-name', room.name));
    tile.appendChild(el('div', 'room-description', room.description));
    room.doors.forEach(direction => {
      const door = el('span', `door door-${direction}`);
      door.setAttribute('aria-label', `${direction} door`);
      tile.appendChild(door);
    });
    room.items.forEach(item => {
      tile.appendChild(el('div', 'room-item-marker', `Item: ${item.name}`));
    });
    update.players
      .filter(other => other.room.x === room.x && other.room.y === room.y)
      .forEach(other => tile.appendChild(renderCharacterToken(other, other.id === player.id)));
    tile.addEventListener('click', event => {
      if (event.target.closest('button')) return;
      const wasOpen = tile.classList.contains('show-description');
      board.querySelectorAll('.show-description').forEach(openTile => {
        openTile.classList.remove('show-description');
      });
      if (!wasOpen) tile.classList.add('show-description');
    });
    board.appendChild(tile);
  });

  const actions = document.getElementById('actions');
  actions.innerHTML = '';
  if (update.gameOver) {
    actions.appendChild(el('div', '', 'The Haunt has ended.'));
  } else if (update.actionPending) {
    actions.appendChild(el('div', '', 'Action queued for this round.'));
  } else {
    const currentRoom = update.rooms.find(
      room => room.x === player.room.x && room.y === player.room.y,
    );
    if (currentRoom) {
      currentRoom.items.forEach(item => {
        const pickupButton = button(`Pick up ${item.name}`, () => (
          submitAction({ type: 'pick_up', itemId: item.id })
        ));
        pickupButton.title = `${item.description} ${item.effectDescription || ''}`;
        actions.appendChild(pickupButton);
      });
    }
    ['north', 'east', 'south', 'west'].forEach(direction => actions.appendChild(button(`Move ${direction}`, () => submitAction({ type: 'move', direction }))));
    actions.appendChild(button('Search', () => submitAction({ type: 'search' })));
    actions.appendChild(button('Drop all', () => submitAction({ type: 'drop' })));
    update.players.filter(other => other.id !== player.id && other.room.x === player.room.x && other.room.y === player.room.y).forEach(other => actions.appendChild(button(`Attack ${other.username}`, () => submitAction({ type: 'attack', targetId: other.id }))));
  }

  const log = document.getElementById('action-log');
  log.innerHTML = '';
  update.actionLog.forEach(message => log.appendChild(el('div', '', message)));
}
