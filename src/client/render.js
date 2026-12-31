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

function setHoverDescription(title, description, portraitUrl) {
  document.getElementById('hover-description-title').textContent = title;
  document.getElementById('hover-description-text').textContent = description;
  const portrait = document.getElementById('hover-description-portrait');
  if (portraitUrl) {
    portrait.src = portraitUrl;
    portrait.alt = `${title} portrait`;
    portrait.classList.remove('hidden');
  } else {
    portrait.removeAttribute('src');
    portrait.alt = '';
    portrait.classList.add('hidden');
  }
}

function characterPortrait(character, className, alt = `${character.name} headshot`) {
  const portrait = el('img', className);
  portrait.src = character.portrait;
  portrait.alt = alt;
  portrait.loading = 'lazy';
  portrait.decoding = 'async';
  return portrait;
}

function svgIcon(sprite, symbol, className, viewBox = '0 0 64 64') {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(namespace, 'use');
  use.setAttribute('href', `/assets/${sprite}#${symbol}`);
  svg.appendChild(use);
  return svg;
}

function roomArtFor(roomId) {
  const art = {
    'waking-room': 'room-waking',
    gallery: 'room-gallery',
    'portrait-vault': 'room-gallery',
    library: 'room-library',
    'flooded-archive': 'room-archive',
    kitchen: 'room-kitchen',
    'servants-kitchen': 'room-kitchen',
    nursery: 'room-nursery',
    'memory-room': 'room-memory',
    chapel: 'room-chapel',
    'chapel-crypt': 'room-chapel',
    'saint-orra-sanctuary': 'room-sanctuary',
    'warming-room': 'room-hearth',
    ballroom: 'room-ballroom',
    'music-room': 'room-music',
    attic: 'room-attic',
    bedroom: 'room-bedroom',
    'sealed-study': 'room-bedroom',
    cellar: 'room-cellar',
    'root-cellar': 'room-cellar',
    dungeon: 'room-laboratory',
    'west-wing': 'room-ruin',
    conservatory: 'room-garden',
    'winter-garden': 'room-garden',
    observatory: 'room-observatory',
    'observatory-stairs': 'room-observatory',
    'bell-tower': 'room-bell',
    'servants-hall': 'room-servants',
    'witness-room': 'room-servants',
    'map-room': 'room-map',
    'well-room': 'room-well',
    'echo-gallery': 'room-passage',
    threshold: 'room-threshold',
    'red-parlor': 'room-parlor',
  };
  return art[roomId] || 'room-generic';
}

function renderCharacterToken(player, isMe) {
  const token = el('div', `character-token${player.ghost ? ' is-ghost' : ''}`);
  let subtitle = `${player.character ? player.character.name : 'Unchosen'}`;
  let icon = 'character-unknown';
  if (player.ghost) {
    subtitle = 'Ghost';
    icon = 'character-ghost';
  } else if (player.character) {
    icon = `character-${player.character.id}`;
  }
  if (player.infected && !player.ghost) subtitle += ' · Infected';
  if (player.team !== null) subtitle += ` · Team ${player.team + 1}`;
  const avatar = player.character && !player.ghost
    ? characterPortrait(player.character, 'character-token-avatar', '')
    : svgIcon('character-art.svg', icon, 'character-token-avatar');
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
  const characterDescription = player.character && player.character.description
    ? player.character.description
    : 'A survivor drawn into the house’s story.';
  const conditionDescription = player.ghost
    ? ' This character is now a ghost.'
    : player.infected ? ' This character is infected.' : '';
  const teamDescription = player.team !== null
    ? ` This character is on Team ${player.team + 1}.`
    : '';
  const description =
    `${characterDescription} Brains ${player.stats.brains}, Brawn ${player.stats.brawn}, Booyah ${player.stats.booyah}.${conditionDescription}${teamDescription}`;
  token.tabIndex = 0;
  token.setAttribute('aria-label', `${player.username}: ${description}`);
  token.setAttribute('aria-describedby', 'hover-description');
  token.addEventListener('mouseenter', () => {
    setHoverDescription(
      `${player.username}${isMe ? ' (you)' : ''} — ${subtitle}`,
      description,
      player.character && player.character.portrait,
    );
  });
  token.addEventListener('focus', () => {
    setHoverDescription(
      `${player.username}${isMe ? ' (you)' : ''} — ${subtitle}`,
      description,
      player.character && player.character.portrait,
    );
  });
  token.addEventListener('click', () => {
    setHoverDescription(
      `${player.username}${isMe ? ' (you)' : ''} — ${subtitle}`,
      description,
      player.character && player.character.portrait,
    );
  });
  return token;
}

function renderMonsterToken(monster) {
  const token = el('div', 'monster-token');
  const avatar = svgIcon(
    'character-art.svg',
    `monster-${monster.kind || 'generic'}`,
    'monster-token-avatar',
  );
  const details = el('span', 'monster-token-details');
  details.appendChild(el('strong', '', monster.name));
  details.appendChild(el('small', '', `Brawn ${monster.stats.brawn}`));
  token.appendChild(avatar);
  token.appendChild(details);
  const description = `${monster.description} Brawn ${monster.stats.brawn}.${monster.attackFlavor ? ` It ${monster.attackFlavor}.` : ''}`;
  token.tabIndex = 0;
  token.setAttribute('aria-label', `${monster.name}: ${description}`);
  token.setAttribute('aria-describedby', 'hover-description');
  token.addEventListener('mouseenter', () => {
    setHoverDescription(monster.name, description);
  });
  token.addEventListener('focus', () => {
    setHoverDescription(monster.name, description);
  });
  token.addEventListener('click', () => {
    setHoverDescription(monster.name, description);
  });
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
    const selectedProfile = el('div', 'selection-character');
    selectedProfile.appendChild(characterPortrait(
      chosenCharacter,
      'selected-character-portrait',
    ));
    const selectedDetails = el('div', 'selected-character-copy');
    selectedDetails.appendChild(el('strong', '', chosenCharacter.name));
    selectedDetails.appendChild(el('p', 'character-choice-bio', chosenCharacter.description));
    selectedDetails.appendChild(el(
      'div',
      '',
      `Brains ${chosenCharacter.brains} | Brawn ${chosenCharacter.brawn} | Booyah ${chosenCharacter.booyah}`,
    ));
    selectedProfile.appendChild(selectedDetails);
    itemChoices.appendChild(selectedProfile);
    update.itemOptions.forEach(item => {
      itemChoices.appendChild(button(`Start with ${item.name}`, () => {
        chooseCharacter(chosenCharacter.id, item.id);
      }));
    });
    return;
  }

  instructions.textContent = 'First choose a character.';
  update.characterOptions.forEach(character => {
    const card = el('div', 'choice-card character-choice-card');
    card.appendChild(characterPortrait(character, 'character-choice-portrait'));
    const details = el('div', 'character-choice-details');
    details.appendChild(el('strong', '', character.name));
    details.appendChild(el('p', 'character-choice-bio', character.description));
    details.appendChild(el(
      'div',
      '',
      `Brains ${character.brains} | Brawn ${character.brawn} | Booyah ${character.booyah}`,
    ));
    card.appendChild(details);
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
  title.textContent = pendingEvent.kind === 'monster'
    ? `Monster encounter: ${pendingEvent.title}`
    : pendingEvent.title;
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
  document.getElementById('main-status').textContent = update.mainStatus;

  const player = update.me;
  const stats = document.getElementById('stats');
  if (player) {
    const conditions = [player.ghost && 'GHOST', player.infected && 'INFECTED', player.warded && 'WARDED', player.team !== null && `TEAM ${player.team + 1}`].filter(Boolean);
    stats.innerHTML = '';
    stats.appendChild(el('h3', '', player.character ? player.character.name : 'Choose a character'));
    if (player.character) {
      const profile = el('div', 'stats-character-profile');
      profile.appendChild(characterPortrait(player.character, 'stats-character-portrait', ''));
      profile.appendChild(el('p', 'stats-character-bio', player.character.description));
      stats.appendChild(profile);
    }
    stats.appendChild(el('div', '', `Username: ${player.username}`));
    stats.appendChild(el('div', '', `Brains ${player.stats.brains} | Brawn ${player.stats.brawn} | Booyah ${player.stats.booyah}`));
    stats.appendChild(el('div', 'conditions', conditions.join('  ')));
  }

  const inventory = document.getElementById('inventory');
  inventory.innerHTML = '';
  (player.items || []).forEach(item => {
    const row = el('div', 'inventory-item');
    row.appendChild(el('strong', '', item.name));
    if (item.rarity === 'rare') row.appendChild(el('small', 'item-rarity', 'Rare'));
    row.appendChild(el('span', '', item.description));
    row.appendChild(el('span', 'item-effect-description', item.effectDescription || 'No known effect.'));
    if (item.effect !== 'cure') {
      const useButton = button('Use item', () => useItem(item.id));
      useButton.disabled = update.actionPending || update.gameOver || player.ghost || player.infected;
      row.appendChild(useButton);
    }
    inventory.appendChild(row);
  });

  const rosterPanel = document.getElementById('player-roster-panel');
  const roster = document.getElementById('player-roster');
  document.getElementById('player-roster-count').textContent = `(${update.players.length})`;
  roster.innerHTML = '';
  update.players.forEach(other => {
    const entry = el('div', 'player-roster-entry');
    entry.appendChild(renderCharacterToken(other, other.id === player.id));
    entry.appendChild(el('small', 'player-roster-location', other.roomName));
    roster.appendChild(entry);
  });
  const resetRosterHover = () => setHoverDescription(
    'Player roster',
    'Open the roster or hover or focus a portrait to review a player.',
  );
  roster.onmouseleave = resetRosterHover;
  roster.onfocusout = event => {
    if (!roster.contains(event.relatedTarget)) resetRosterHover();
  };

  const board = document.getElementById('room-board');
  board.innerHTML = '';
  board.onmouseleave = () => setHoverDescription(
    'Explore the house',
    'Hover over or focus a room, character, or creature to learn more.',
  );
  board.onfocusout = event => {
    if (!board.contains(event.relatedTarget)) {
      setHoverDescription(
        'Explore the house',
        'Hover over or focus a room, character, or creature to learn more.',
      );
    }
  };
  const centerX = player.room.x;
  const centerY = player.room.y;
  const occupiedRows = new Set(update.rooms.map(room => room.y - centerY + 3));
  board.style.gridTemplateRows = Array.from({ length: 5 }, (_, index) => {
    const row = index + 1;
    if (row === 3) return centerY === null ? '12px' : 'minmax(230px, auto)';
    return occupiedRows.has(row) ? 'minmax(96px, auto)' : '12px';
  }).join(' ');
  update.rooms.forEach(room => {
    const tile = el('div', 'room-tile');
    tile.style.gridColumn = `${room.x - centerX + 3}`;
    tile.style.gridRow = `${room.y - centerY + 3}`;
    tile.tabIndex = 0;
    tile.setAttribute('aria-label', `${room.name}. Hover or focus to read the description.`);
    tile.setAttribute('aria-describedby', 'hover-description');
    const isCurrentRoom = room.x === centerX && room.y === centerY;
    tile.classList.add(isCurrentRoom ? 'current-room' : 'neighbor-room');
    const roomPlayers = update.players.filter(
      other => other.room.x === room.x && other.room.y === room.y,
    );
    const roomMonsters = room.monsters || [];
    if (isCurrentRoom && roomPlayers.length + roomMonsters.length > 4) {
      tile.classList.add('crowded-room');
    }
    const illustration = el('div', 'room-art');
    illustration.setAttribute('aria-hidden', 'true');
    illustration.appendChild(svgIcon(
      'room-art.svg',
      roomArtFor(room.id),
      'room-art-image',
      '0 0 240 140',
    ));
    tile.appendChild(illustration);
    tile.appendChild(el('strong', 'room-name', room.name));
    if (isCurrentRoom) tile.appendChild(el('small', 'room-current-label', 'You are here'));
    if (room.searchesRemaining !== undefined) {
      tile.appendChild(el(
        'small',
        'room-search-status',
        room.searchesRemaining ? `${room.searchesRemaining} searches left` : 'Scoured clean',
      ));
    }
    if (room.monsterSafe) {
      tile.appendChild(el('small', 'room-safety-status', 'Monster attacks harmless'));
    }
    const showRoomDescription = () => setHoverDescription(room.name, room.description);
    tile.addEventListener('mouseenter', showRoomDescription);
    tile.addEventListener('focus', showRoomDescription);
    room.doors.forEach(direction => {
      const door = el('span', `door door-${direction}`);
      door.setAttribute('aria-label', `${direction} door`);
      tile.appendChild(door);
    });
    room.items.forEach(item => {
      tile.appendChild(el('div', 'room-item-marker', `Item: ${item.name}`));
    });
    const occupants = el('div', 'room-occupants');
    const addEntityToken = token => {
      token.addEventListener('mouseleave', event => {
        if (tile.contains(event.relatedTarget)) showRoomDescription();
      });
      token.addEventListener('blur', event => {
        if (tile.contains(event.relatedTarget)) showRoomDescription();
      });
      occupants.appendChild(token);
    };
    const visiblePlayers = isCurrentRoom ? roomPlayers : roomPlayers.slice(0, 4);
    visiblePlayers.forEach(other => (
      addEntityToken(renderCharacterToken(other, other.id === player.id))
    ));
    roomMonsters.forEach(monster => addEntityToken(renderMonsterToken(monster)));
    const hiddenPlayerCount = roomPlayers.length - visiblePlayers.length;
    if (hiddenPlayerCount) {
      const morePlayers = button(`+${hiddenPlayerCount}`, () => {
        rosterPanel.open = true;
        rosterPanel.querySelector('summary').focus();
      });
      morePlayers.classList.add('room-occupant-overflow');
      morePlayers.setAttribute('aria-label', `Show ${hiddenPlayerCount} more players in the roster`);
      morePlayers.title = 'Open the player roster';
      occupants.appendChild(morePlayers);
    }
    if (occupants.childElementCount) tile.appendChild(occupants);
    tile.addEventListener('click', event => {
      if (event.target.closest('button, .character-token, .monster-token')) return;
      showRoomDescription();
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
      (currentRoom.monsters || []).forEach(monster => {
        actions.appendChild(button(`Attack ${monster.name}`, () => (
          submitAction({ type: 'attack', targetId: monster.id })
        )));
      });
      if (currentRoom.brawnRest) {
        const startingBrawn = player.character ? player.character.brawn : player.stats.brawn;
        const restButton = button(
          player.stats.brawn < startingBrawn ? 'Rest (+1 Brawn)' : 'Rest (Brawn full)',
          () => submitAction({ type: 'rest' }),
        );
        restButton.disabled = update.actionPending || player.ghost ||
          player.stats.brawn >= startingBrawn;
        restButton.title = `Recover 1 Brawn per round, up to your starting value of ${startingBrawn}.`;
        actions.appendChild(restButton);
      }
    }
    ['north', 'east', 'south', 'west'].forEach(direction => {
      const moveButton = button(`Move ${direction}`, () => (
        submitAction({ type: 'move', direction })
      ));
      moveButton.disabled = !currentRoom || !currentRoom.doors.includes(direction);
      if (moveButton.disabled) moveButton.title = `There is no ${direction} door in this room.`;
      actions.appendChild(moveButton);
    });
    const searchButton = button(
      currentRoom && currentRoom.searchesRemaining > 0
        ? `Search (${currentRoom.searchesRemaining} left)`
        : 'Searched clean',
      () => submitAction({ type: 'search' }),
    );
    searchButton.disabled = !currentRoom || currentRoom.searchesRemaining <= 0;
    actions.appendChild(searchButton);
    actions.appendChild(button('Drop all', () => submitAction({ type: 'drop' })));
    const attackTargets = update.players.filter(
      other => other.id !== player.id &&
        other.room.x === player.room.x && other.room.y === player.room.y,
    );
    if (attackTargets.length > 3) {
      const attackGroup = el('details', 'action-choice-group');
      attackGroup.appendChild(el('summary', '', `Attack a player (${attackTargets.length})`));
      const targetList = el('div', 'action-choice-list');
      attackTargets.forEach(other => targetList.appendChild(button(
        `Attack ${other.username}`,
        () => submitAction({ type: 'attack', targetId: other.id }),
      )));
      attackGroup.appendChild(targetList);
      actions.appendChild(attackGroup);
    } else {
      attackTargets.forEach(other => actions.appendChild(button(
        `Attack ${other.username}`,
        () => submitAction({ type: 'attack', targetId: other.id }),
      )));
    }
  }

  const log = document.getElementById('action-log');
  log.innerHTML = '';
  update.actionLog.forEach(message => log.appendChild(el('div', '', message)));
}
