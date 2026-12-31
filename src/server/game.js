/* eslint-disable no-param-reassign, no-unused-vars, class-methods-use-this,
  consistent-return, max-len, prefer-destructuring */
const Constants = require('../shared/constants');
const Player = require('./player');
const Monster = require('./monster');
const Room = require('./room');
const characters = require('./data/characters');
const items = require('./data/items');
const rooms = require('./data/rooms');
const events = require('./data/events');
const monsters = require('./data/monsters');
const lore = require('./data/lore');

const DIRECTIONS = {
  north: [0, -1],
  east: [1, 0],
  south: [0, 1],
  west: [-1, 0],
};

function randomOf(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function randomChoices(list, count) {
  return [...list].sort(() => Math.random() - 0.5).slice(0, count);
}

function shuffled(list) {
  const result = [...list];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

class Game {
  constructor(name = 'The House', id = null) {
    this.name = name;
    this.id = id;
    this.hostId = id;
    this.sockets = {};
    this.players = {};
    this.playerNames = {};
    this.canJoin = true;
    this.started = false;
    this.round = 0;
    this.actions = {};
    this.rooms = {};
    this.monsters = [];
    this.nextMonsterId = 0;
    this.lore = {};
    this.storyChoices = {};
    this.storyLocations = {};
    this.storyBonds = [];
    this.storyHistory = [];
    this.hauntDeck = [];
    this.hauntDeckMode = null;
    this.actionLog = [];
    this.haunt = null;
    this.gameOver = null;
    this.gameNumber = 0;
  }

  addPlayer(socket, username) {
    if (!this.canJoin) return false;
    this.sockets[socket.id] = socket;
    this.players[socket.id] = new Player(socket.id, username);
    this.playerNames[socket.id] = username;
    this.broadcastPlayerList();
    return true;
  }

  removePlayer(socket) {
    delete this.sockets[socket.id];
    delete this.players[socket.id];
    delete this.playerNames[socket.id];
    if (this.hostId === socket.id) {
      [this.hostId] = Object.keys(this.players);
    }
  }

  broadcastPlayerList() {
    Object.values(this.sockets).forEach(socket => {
      socket.emit(Constants.MSG_TYPES.PLAYER_LIST, this.playerNames);
    });
  }

  start() {
    if (!this.started) {
      this.started = true;
      this.canJoin = false;
      const wakingRoom = {
        id: 'waking-room',
        name: 'Waking Room',
        description: 'The house holds its breath around a quiet starting circle.',
        doors: ['north', 'east', 'south', 'west'],
        lore: null,
        searches: 2,
      };
      this.rooms['0,0'] = new Room(wakingRoom, 0, 0);

      Object.values(this.players).forEach((player, index) => {
        player.characterOptions = randomChoices(characters, 3);
        player.itemOptions = randomChoices(items.filter(item => item.rarity !== 'rare'), 3);
        player.roomX = null;
        player.roomY = null;
        player.character = null;
        player.stats = { brains: 1, brawn: 1, booyah: 1 };
        player.items = [];
        if (!player.characterOptions.length) player.character = randomOf(characters);
        this.sockets[player.id].emit('character_choices', {
          characters: player.characterOptions,
          items: player.itemOptions,
        });
      });
      this.sendGameData();
      this.scheduleRoundTimeout();
      return true;
    }
    return false;
  }

  startNewGame(socket) {
    if (!this.gameOver || socket.id !== this.hostId) return false;
    clearTimeout(this.roundTimeout);
    const players = {};
    Object.values(this.players).forEach(player => {
      players[player.id] = new Player(player.id, player.username);
    });
    this.players = players;
    this.started = false;
    this.round = 0;
    this.actions = {};
    this.rooms = {};
    this.monsters = [];
    this.nextMonsterId = 0;
    this.lore = {};
    this.storyChoices = {};
    this.storyLocations = {};
    this.storyBonds = [];
    this.storyHistory = [];
    this.actionLog = [];
    this.haunt = null;
    this.gameOver = null;
    this.gameNumber += 1;
    return this.start();
  }

  chooseCharacter(socket, characterId, itemId) {
    const player = this.players[socket.id];
    if (!player || !this.started) return false;
    const character = player.characterOptions.find(value => value.id === characterId);
    const startingItem = player.itemOptions.find(value => value.id === itemId);
    if (!character || !startingItem) return false;
    player.character = { ...character };
    player.stats = { brains: character.brains, brawn: character.brawn, booyah: character.booyah };
    player.items = [{ ...startingItem }];
    player.roomX = 0;
    player.roomY = 0;
    this.queueLoreText(player, `${startingItem.name} ${startingItem.description}`);
    this.log(`${player.username} entered the house as ${character.name}.`);
    this.sendGameData();
    return true;
  }

  submitLore(socket, key, value) {
    const player = this.players[socket.id];
    if (!player || !player.pendingLore || player.pendingLore.key !== key) return false;
    if (!value || typeof value !== 'string') return false;
    const clean = value.trim().slice(0, 40);
    if (!clean) return false;
    if (!this.lore[key]) {
      this.lore[key] = clean;
      this.log(`${player.username} named ${key} "${clean}".`);
    }
    player.pendingLore = null;
    Object.values(this.players).forEach(currentPlayer => {
      this.advanceLoreQueue(currentPlayer);
    });
    this.sendGameData();
    return true;
  }

  queueLoreText(player, text, continuation = null) {
    const keys = [...new Set((text.match(/\{([^}]+)\}/g) || [])
      .map(token => token.slice(1, -1))
      .filter(key => !this.lore[key]))];
    if (!keys.length) {
      if (continuation) continuation();
      return;
    }
    player.loreQueue.push({ keys, continuation });
    this.advanceLoreQueue(player);
  }

  advanceLoreQueue(player) {
    if (player.pendingLore && this.lore[player.pendingLore.key]) {
      player.pendingLore = null;
    }
    if (player.pendingLore) return;
    while (player.loreQueue.length) {
      const [task] = player.loreQueue;
      while (task.keys.length && this.lore[task.keys[0]]) task.keys.shift();
      if (task.keys.length) {
        const [key] = task.keys;
        const definition = lore.find(entry => entry.key === key);
        player.pendingLore = { key, label: definition ? definition.label : key };
        return;
      }
      player.loreQueue.shift();
      if (task.continuation) task.continuation();
      if (player.pendingLore) return;
    }
  }

  queueAction(socket, action) {
    if (!this.started || this.gameOver || !this.players[socket.id] || !action) return false;
    if (!this.players[socket.id].character) return false;
    if (this.players[socket.id].pendingEvent || this.players[socket.id].pendingLore) return false;
    if (this.actions[socket.id]) return false;
    this.actions[socket.id] = { ...action };
    if (Object.keys(this.actions).length === Object.keys(this.players).length) {
      this.resolveTurn();
    } else {
      this.sendGameData();
    }
    return true;
  }

  handleInput(socket, dir) {
    if (this.players[socket.id]) this.players[socket.id].setDirection(dir);
  }

  roll(stat) {
    return Math.floor(Math.random() * 6) + 1 + stat;
  }

  scheduleRoundTimeout() {
    clearTimeout(this.roundTimeout);
    if (!this.started || this.gameOver) return;
    this.roundTimeout = setTimeout(() => {
      this.roundTimeout = null;
      this.resolveTurn();
    }, 30000);
  }

  log(message) {
    this.actionLog.unshift(`${message}`);
    this.actionLog = this.actionLog.slice(0, 40);
  }

  rememberHouse(message) {
    this.storyHistory.push(message);
    this.storyHistory = this.storyHistory.slice(-20);
  }

  resolveTurn() {
    if (!this.started || this.gameOver) return;
    const ordered = Object.values(this.players);
    const monsterActions = this.planMonsterActions();
    // Attacks are fully rolled before any damage is applied.
    const attacks = [];
    ordered.forEach(player => {
      const action = this.actions[player.id];
      if (action && action.type === 'attack') {
        const target = this.players[action.targetId] ||
          this.monsters.find(monster => monster.id === action.targetId);
        if (target && this.entitiesShareRoom(player, target)) {
          attacks.push({ attacker: player, target });
          if (target.isMonster) target.contributors.add(player.id);
        }
      }
    });
    monsterActions.forEach(action => {
      if (action.type !== 'attack') return;
      const monster = this.monsters.find(value => value.id === action.monsterId);
      const target = this.players[action.targetId];
      if (monster && target && this.entitiesShareRoom(monster, target)) {
        attacks.push({ attacker: monster, target });
      }
    });

    const attackResults = attacks.map(({ attacker, target }) => {
      if (attacker.ghost || target.ghost) {
        return { attacker, target, attackRoll: 0, defenseRoll: 0 };
      }
      const attackRoll = this.roll(attacker.stats.brawn + (attacker.attackBonus || 0));
      const defenseRoll = this.roll(target.stats.brawn);
      if (!attacker.isMonster) attacker.attackBonus = 0;
      return { attacker, target, attackRoll, defenseRoll };
    });
    attackResults.forEach(({ attacker, target, attackRoll, defenseRoll }) => {
      if (attacker.ghost || target.ghost) return;
      if (attacker.isMonster && !this.monsters.includes(attacker)) return;
      if (target.isMonster && !this.monsters.includes(target)) return;
      if (attackRoll < defenseRoll) {
        this.log(`${target.isMonster ? target.name : target.username} resisted ${attacker.isMonster ? attacker.name : attacker.username}'s attack.`);
        return;
      }
      if (attacker.isMonster) {
        if (this.applyDamage(
          target,
          'brawn',
          1,
          `${attacker.name} ${attacker.attackFlavor}`,
          'monster',
        )) {
          this.log(`${target.username}'s Brawn is now ${target.stats.brawn}.`);
        }
        return;
      }
      if (target.isMonster) {
        target.stats.brawn = Math.max(0, target.stats.brawn - 1);
        this.log(`${attacker.username} hit ${target.name} (Brawn ${target.stats.brawn}).`);
        if (target.stats.brawn === 0) {
          this.monsters = this.monsters.filter(monster => monster.id !== target.id);
          this.log(`${target.name} crumpled into dust.`);
          this.rewardMonsterContributors(target);
        }
        return;
      }
      if (attacker.infected) {
        target.infected = true;
        target.items = [];
        this.log(`${attacker.username} infected ${target.username}!`);
        return;
      }
      if (target.infected) {
        const cureIndex = attacker.items.findIndex(item => item.effect === 'cure');
        if (cureIndex < 0) {
          this.log(`${attacker.username} needs the Cure to help ${target.username}.`);
          return;
        }
        target.infected = false;
        attacker.items.splice(cureIndex, 1);
        this.log(`${attacker.username} cured ${target.username}.`);
        return;
      }
      if (this.applyDamage(target, 'brawn', 1, `${attacker.username}'s attack`)) {
        this.log(`${attacker.username} hit ${target.username} (Brawn ${target.stats.brawn}).`);
      }
    });

    // Move commands run after attacks have been resolved.
    ordered.forEach(player => {
      const action = this.actions[player.id];
      if (!action || action.type !== 'move') return;
      if (attacks.some(attack => attack.attacker.id === player.id)) return;
      const moveCount = player.infected || player.extraMove ? 2 : 1;
      player.extraMove = false;
      for (let move = 0; move < moveCount; move += 1) {
        this.movePlayer(player, action.direction);
      }
    });

    monsterActions.forEach(action => {
      if (action.type === 'move') {
        this.moveMonster(
          action.monsterId,
          action.targetId,
          action.retreat ? action.direction : null,
        );
      }
    });

    ordered.forEach(player => {
      const action = this.actions[player.id];
      if (!action) return;
      if (action.type === 'search') this.searchRoom(player);
      if (action.type === 'pick_up') this.pickUp(player, action.itemId);
      if (action.type === 'drop') this.dropItems(player);
      if (action.type === 'rest') this.restPlayer(player);
    });

    this.round += 1;
    this.actions = {};
    this.checkHauntEnd();
    this.sendGameData();
    this.scheduleRoundTimeout();
  }

  entitiesShareRoom(first, second) {
    const firstX = first.isMonster ? first.x : first.roomX;
    const firstY = first.isMonster ? first.y : first.roomY;
    const secondX = second.isMonster ? second.x : second.roomX;
    const secondY = second.isMonster ? second.y : second.roomY;
    return firstX === secondX && firstY === secondY;
  }

  findRoomPath(startKey, targetKey) {
    if (startKey === targetKey) return { distance: 0, direction: null };
    const queue = [{ key: startKey, distance: 0, firstDirection: null }];
    const visited = new Set([startKey]);
    const directions = Object.keys(DIRECTIONS);
    while (queue.length) {
      const current = queue.shift();
      const room = this.rooms[current.key];
      if (!room) continue;
      for (let index = 0; index < directions.length; index += 1) {
        const direction = directions[index];
        if (!room.doors.includes(direction)) continue;
        const [dx, dy] = DIRECTIONS[direction];
        const nextKey = `${room.x + dx},${room.y + dy}`;
        if (visited.has(nextKey) || !this.rooms[nextKey]) continue;
        const firstDirection = current.firstDirection || direction;
        if (nextKey === targetKey) {
          return {
            distance: current.distance + 1,
            direction: firstDirection,
          };
        }
        visited.add(nextKey);
        queue.push({
          key: nextKey,
          distance: current.distance + 1,
          firstDirection,
        });
      }
    }
    return null;
  }

  findRoomCycleDistance(roomKey) {
    const room = this.rooms[roomKey];
    if (!room) return null;
    let minimum = Infinity;
    Object.keys(DIRECTIONS).forEach(direction => {
      if (!room.doors.includes(direction)) return;
      const [dx, dy] = DIRECTIONS[direction];
      const neighborKey = `${room.x + dx},${room.y + dy}`;
      if (!this.rooms[neighborKey]) return;
      const path = this.findRoomPath(neighborKey, roomKey);
      if (path) minimum = Math.min(minimum, path.distance + 1);
    });
    return Number.isFinite(minimum) ? minimum : null;
  }

  minimumRoomTourDistance(players, roomKeys) {
    const targets = [...new Set(roomKeys)];
    if (!targets.length) return 0;
    let minimum = Infinity;
    const visitTargets = (startKey, currentKey, remaining, distance, firstTarget) => {
      if (!remaining.length) {
        minimum = Math.min(minimum, distance);
        return;
      }
      remaining.forEach((targetKey, index) => {
        if (firstTarget && targetKey === startKey && remaining.length > 1) return;
        let pathDistance;
        if (targetKey === currentKey) {
          const cycleDistance = this.findRoomCycleDistance(startKey);
          if (!firstTarget || cycleDistance === null) return;
          pathDistance = cycleDistance;
        } else {
          const path = this.findRoomPath(currentKey, targetKey);
          if (!path) return;
          pathDistance = path.distance;
        }
        visitTargets(
          startKey,
          targetKey,
          remaining.filter((key, targetIndex) => targetIndex !== index),
          distance + pathDistance,
          false,
        );
      });
    };
    players.filter(player => !player.ghost).forEach(player => {
      const startKey = `${player.roomX},${player.roomY}`;
      visitTargets(startKey, startKey, targets, 0, true);
    });
    return Number.isFinite(minimum) ? minimum : null;
  }

  findMonsterPath(monster, target) {
    return this.findRoomPath(
      `${monster.x},${monster.y}`,
      `${target.roomX},${target.roomY}`,
    );
  }

  planMonsterActions() {
    const livingPlayers = Object.values(this.players).filter(player => !player.ghost);
    const actions = [];
    this.monsters.forEach(monster => {
      if (!livingPlayers.length) return;
      const paths = livingPlayers
        .map(player => ({ player, path: this.findMonsterPath(monster, player) }))
        .filter(entry => entry.path);
      if (!paths.length) return;
      const shortestDistance = Math.min(...paths.map(entry => entry.path.distance));
      const targets = paths.filter(entry => entry.path.distance === shortestDistance);
      const { player, path } = randomOf(targets);
      const isBeingAttacked = Object.values(this.actions).some(
        action => action && action.type === 'attack' && action.targetId === monster.id,
      );
      const fleeDirection = path.distance === 0 && isBeingAttacked &&
        monster.behavior === 'skittish'
        ? this.findFleeDirection(monster)
        : null;
      actions.push({
        type: path.distance === 0 && !fleeDirection ? 'attack' : 'move',
        monsterId: monster.id,
        targetId: player.id,
        direction: fleeDirection || path.direction,
        retreat: Boolean(fleeDirection),
      });
    });
    return actions;
  }

  findFleeDirection(monster) {
    const room = this.rooms[`${monster.x},${monster.y}`];
    if (!room) return null;
    const exits = Object.keys(DIRECTIONS).filter(direction => {
      if (!room.doors.includes(direction)) return false;
      const [dx, dy] = DIRECTIONS[direction];
      return Boolean(this.rooms[`${room.x + dx},${room.y + dy}`]);
    });
    const safeExits = exits.filter(direction => {
      const [dx, dy] = DIRECTIONS[direction];
      return !Object.values(this.players).some(player => (
        !player.ghost && player.roomX === room.x + dx && player.roomY === room.y + dy
      ));
    });
    const destinations = safeExits.length ? safeExits : exits;
    return destinations.length ? randomOf(destinations) : null;
  }

  moveMonster(monsterId, targetId, direction = null) {
    const monster = this.monsters.find(value => value.id === monsterId);
    if (!monster) return;
    let moveDirection = direction;
    if (!moveDirection) {
      const target = this.players[targetId];
      if (!target || target.ghost) return;
      const path = this.findMonsterPath(monster, target);
      if (!path || !path.direction) return;
      moveDirection = path.direction;
    }
    const room = this.rooms[`${monster.x},${monster.y}`];
    if (!room || !room.doors.includes(moveDirection)) return;
    const [dx, dy] = DIRECTIONS[moveDirection];
    if (!this.rooms[`${monster.x + dx},${monster.y + dy}`]) return;
    monster.x += dx;
    monster.y += dy;
    const destination = this.rooms[`${monster.x},${monster.y}`];
    const target = targetId && this.players[targetId];
    const movement = direction ? 'fled' : 'stalked';
    const targetText = target ? `${target.username} into ` : 'into ';
    this.log(`${monster.name} ${movement} ${targetText}${this.describeLore(destination.name)}.`);
  }

  movePlayer(player, direction) {
    const delta = DIRECTIONS[direction];
    if (!delta) return;
    const current = this.rooms[`${player.roomX},${player.roomY}`];
    if (!current || !current.doors.includes(direction)) return;
    const nextX = player.roomX + delta[0];
    const nextY = player.roomY + delta[1];
    const key = `${nextX},${nextY}`;
    let discoveredRoom = false;
    if (!this.rooms[key]) {
      discoveredRoom = true;
      const definition = randomOf(rooms);
      this.rooms[key] = new Room(definition, nextX, nextY);
      const opposite = { north: 'south', south: 'north', east: 'west', west: 'east' }[direction];
      if (opposite && !this.rooms[key].doors.includes(opposite)) {
        this.rooms[key].doors.push(opposite);
      }
      this.checkHauntStart();
    }
    player.roomX = nextX;
    player.roomY = nextY;
    this.recordHauntRoom(player);
    this.log(`${player.username} moved ${direction}.`);
    if (discoveredRoom) {
      const discovery = Math.random() < 0.35 ? this.randomRoomDiscovery() : null;
      const discovered = this.rooms[key];
      this.queueLoreText(player, `${discovered.name} ${this.roomDescription(discovered)}`, () => {
        const roomName = this.describeLore(discovered.name);
        this.log(`${player.username} discovered ${roomName}.`);
        this.rememberHouse(`The house learned ${player.username}’s footsteps in ${roomName}.`);
        if (discovery) this.revealEncounter(player, discovered, discovery);
      });
    }
  }

  revealEncounter(player, room, encounter) {
    if (encounter.stats) {
      this.nextMonsterId += 1;
      const monster = new Monster(
        `${this.gameNumber}-monster-${this.nextMonsterId}`,
        encounter,
        room.x,
        room.y,
      );
      this.monsters.push(monster);
      this.queueLoreText(player, `${monster.name} ${monster.description}`, () => {
        this.log(`${this.describeLore(monster.name)} emerged in ${this.describeLore(room.name)} and began hunting.`);
      });
      return;
    }
    this.triggerRoomEvent(player, encounter);
  }

  triggerRoomEvent(player, event) {
    this.queueLoreText(
      player,
      `${event.title} ${event.description}`,
      () => {
        player.pendingEvent = event;
      },
    );
  }

  chooseEvent(socket, choiceId) {
    const player = this.players[socket.id];
    const event = player && player.pendingEvent;
    if (!event) return false;
    if (event.choices) {
      let targetId = null;
      const choice = event.choices.find(value => value.id === choiceId) ||
        event.choices.find(value => value.target === 'other_player' &&
          choiceId.indexOf(`${value.id}:`) === 0);
      if (!choice || (!choice.stat && !choice.outcome)) return false;
      if (choice.target === 'other_player') {
        targetId = choiceId.slice(choice.id.length + 1);
        if (!this.players[targetId] || targetId === player.id || this.players[targetId].ghost) {
          return false;
        }
      }
      player.pendingEvent = null;
      this.log(`${player.username} chose "${choice.label}" at ${this.describeLore(event.title)}.`);
      if (choice.stat) {
        const result = this.roll(player.stats[choice.stat]);
        const passed = result >= choice.difficulty;
        this.log(
          `${player.username} ${passed ? 'passed' : 'failed'} the ${choice.stat} check at ${this.describeLore(event.title)} (${result} vs. ${choice.difficulty}).`,
        );
        this.applyEventOutcome(
          player,
          passed ? choice.success : choice.failure,
          event.title,
          targetId,
        );
      } else {
        this.applyEventOutcome(player, choice.outcome, event.title, targetId);
      }
      this.sendGameData();
      return true;
    }
    if (choiceId !== 'leave' && choiceId !== 'risk') return false;

    player.pendingEvent = null;
    if (choiceId === 'leave') {
      this.log(`${player.username} left ${this.describeLore(event.title)} alone.`);
      this.sendGameData();
      return true;
    }
    const result = this.roll(player.stats[event.stat]);
    if (result >= event.difficulty) {
      this.log(`${player.username} passed the ${event.stat} check at ${this.describeLore(event.title)}.`);
      this.applyEventOutcome(player, event.success, event.title);
    } else {
      this.log(`${player.username} failed the ${event.stat} check at ${this.describeLore(event.title)}.`);
      this.applyEventOutcome(player, event.failure, event.title);
    }
    this.sendGameData();
    return true;
  }

  applyEventOutcome(player, outcome, source = 'the house', targetId = null) {
    if (outcome.type === 'stat') {
      player.stats[outcome.stat] = Math.min(6, player.stats[outcome.stat] + outcome.amount);
      this.log(`${player.username} gained ${outcome.amount} ${outcome.stat}.`);
    } else if (outcome.type === 'damage') {
      this.applyDamage(player, outcome.stat, outcome.amount, this.describeLore(source));
    } else if (outcome.type === 'item') {
      const item = items.find(value => value.id === outcome.itemId);
      if (!item) return;
      this.queueLoreText(player, `${item.name} ${item.description}`, () => {
        player.items.push({ ...item });
        this.log(`${player.username} found ${this.describeLore(item.name)}.`);
      });
    } else if (outcome.type === 'open_door') {
      const room = this.rooms[`${player.roomX},${player.roomY}`];
      if (!room) {
        this.log(`${player.username} found no way to change the house from here.`);
        return;
      }
      const closedDirections = Object.keys(DIRECTIONS).filter(
        direction => !room.doors.includes(direction),
      );
      if (closedDirections.length) {
        const direction = randomOf(closedDirections);
        room.doors.push(direction);
        this.log(`${player.username} uncovered a new ${direction} passage in ${this.describeLore(room.name)}.`);
      } else {
        player.extraMove = true;
        this.log(`${player.username} found no sealed wall in ${this.describeLore(room.name)}, but mapped a shortcut for the next move.`);
      }
    } else if (outcome.type === 'extra_move') {
      player.extraMove = true;
      this.log(`${player.username} learned a shortcut and can move twice on the next move.`);
    } else if (outcome.type === 'ward') {
      if (player.warded) {
        player.extraMove = true;
        this.log(`${player.username} was already protected and uncovered a shortcut instead.`);
      } else {
        player.warded = true;
        this.log(`${player.username} accepted the house's protection against the next stat damage.`);
      }
    } else if (outcome.type === 'spawn_monster') {
      const monster = randomOf(monsters);
      this.nextMonsterId += 1;
      const summoned = new Monster(
        `${this.gameNumber}-monster-${this.nextMonsterId}`,
        monster,
        player.roomX,
        player.roomY,
      );
      this.monsters.push(summoned);
      this.queueLoreText(player, `${summoned.name} ${summoned.description}`, () => {
        this.log(`${this.describeLore(summoned.name)} answered the event in ${this.describeLore(source)}.`);
      });
    } else if (outcome.type === 'story_choice') {
      const target = targetId && this.players[targetId];
      this.storyChoices[outcome.key] = outcome.value;
      this.storyLocations[outcome.key] = `${player.roomX},${player.roomY}`;
      const messageTemplate = typeof outcome.message === 'string' ? outcome.message : '';
      this.queueLoreText(player, messageTemplate, () => {
        const message = this.describeLore(messageTemplate)
          .replace(/%player%/g, player.username)
          .replace(/%target%/g, target ? target.username : '');
        this.rememberHouse(message);
        this.log(message);
        if (outcome.relationship && target) {
          const alreadyBonded = this.storyBonds.some(bond => (
            bond.kind === outcome.relationship &&
            ((bond.firstId === player.id && bond.secondId === target.id) ||
              (bond.firstId === target.id && bond.secondId === player.id))
          ));
          if (!alreadyBonded) {
            this.storyBonds.push({
              firstId: player.id,
              secondId: target.id,
              kind: outcome.relationship,
            });
          }
          [player, target].forEach(character => {
            if (character.warded) character.extraMove = true;
            else character.warded = true;
          });
          this.log(`${player.username} and ${target.username} share a secret. Each receives a ward or, if already protected, a shortcut.`);
        }
        if (outcome.effect) this.applyEventOutcome(player, outcome.effect, source, targetId);
      });
    }
  }

  applyDamage(player, stat, amount, source = 'the house', sourceType = 'normal') {
    const room = this.rooms[`${player.roomX},${player.roomY}`];
    if (sourceType === 'monster' && room && room.monsterSafe) {
      this.log(`${player.username} was protected from ${source} in ${this.describeLore(room.name)}.`);
      return false;
    }
    if (player.warded) {
      player.warded = false;
      this.log(`${player.username}'s Heartglass warded off ${source}.`);
      return false;
    }
    const currentStat = player.stats[stat];
    const minimumStat = this.haunt ? 0 : Math.min(currentStat, 1);
    player.stats[stat] = Math.max(minimumStat, currentStat - amount);
    const damage = currentStat - player.stats[stat];
    if (damage === 0) {
      if (!this.haunt && currentStat > 0) {
        this.log(`${player.username}'s ${stat} cannot fall below 1 before the Haunt begins.`);
      }
      return false;
    }
    this.log(`${player.username} lost ${damage} ${stat} to ${source}.`);
    this.checkGhost(player);
    return true;
  }

  searchRoom(player) {
    if (player.ghost) return;
    const room = this.rooms[`${player.roomX},${player.roomY}`];
    if (!room) return;
    if (room.searchesRemaining <= 0) {
      this.log(`${player.username} has already turned over every stone in ${this.describeLore(room.name)}.`);
      return;
    }

    room.searchesRemaining -= 1;
    room.searchesMade += 1;
    if (room.items.length) {
      this.log(`${player.username} searched ${this.describeLore(room.name)} again; ${room.items
        .map(item => this.describeLore(item.name)).join(', ')} is still here to pick up.`);
      return;
    }

    const findChance = [0.5, 0.25, 0.1][room.searchesMade - 1] || 0;
    if (Math.random() < findChance) {
      const item = this.randomItem();
      room.items.push({ ...item });
      this.queueLoreText(player, `${item.name} ${item.description}`, () => {
        this.log(`${player.username} uncovered ${this.describeLore(item.name)} in ${this.describeLore(room.name)}.`);
      });
      return;
    }

    const discovery = Math.random() < 0.45 ? this.randomEventDiscovery() : null;
    if (discovery) {
      this.log(`${player.username} found no useful object in ${this.describeLore(room.name)}, but disturbed something.`);
      this.revealEncounter(player, room, discovery);
    } else {
      this.log(`${player.username} found nothing in ${this.describeLore(room.name)}. ${room.searchesRemaining} ${room.searchesRemaining === 1 ? 'search' : 'searches'} remain here.`);
    }
  }

  restPlayer(player) {
    const room = this.rooms[`${player.roomX},${player.roomY}`];
    if (player.ghost || !player.character || !room || !room.brawnRest) {
      this.log(`${player.username} could not rest here.`);
      return false;
    }
    const startingBrawn = player.character.brawn;
    if (player.stats.brawn >= startingBrawn) {
      this.log(`${player.username} rested, but already has their starting Brawn.`);
      return false;
    }
    player.stats.brawn = Math.min(startingBrawn, player.stats.brawn + 1);
    this.log(`${player.username} rested in ${this.describeLore(room.name)} and recovered 1 Brawn (${player.stats.brawn}/${startingBrawn}).`);
    return true;
  }

  randomRoomDiscovery() {
    return randomOf([...events, ...monsters]);
  }

  randomEventDiscovery() {
    return randomOf(events);
  }

  randomItem() {
    const rareItems = items.filter(item => item.rarity === 'rare');
    const commonItems = items.filter(item => item.rarity !== 'rare');
    return randomOf(rareItems.length && Math.random() < 0.1 ? rareItems : commonItems);
  }

  rewardMonsterContributors(monster) {
    monster.contributors.forEach(playerId => {
      const player = this.players[playerId];
      if (!player || player.ghost) return;
      const item = this.randomItem();
      this.queueLoreText(player, `${item.name} ${item.description}`, () => {
        player.items.push({ ...item });
        this.log(`${player.username} received ${this.describeLore(item.name)} for helping defeat ${monster.name}.`);
      });
    });
  }

  recordHauntRoom(player) {
    if (!this.haunt || this.haunt.type !== 'house_remembers') return;
    const roomKey = `${player.roomX},${player.roomY}`;
    if (!this.haunt.memoryRooms.includes(roomKey) ||
      this.haunt.visitedRooms.includes(roomKey)) return;
    this.haunt.visitedRooms.push(roomKey);
    const room = this.rooms[roomKey];
    const roomName = this.describeLore(room.name);
    this.log(`${player.username} awakened a memory in ${roomName} (${this.haunt.visitedRooms.length}/${this.haunt.memoryRooms.length}).`);
    this.rememberHouse(`The walls replayed one breath of the night in ${roomName}.`);
  }

  pickUp(player, itemId) {
    if (player.ghost || player.infected) return;
    const room = this.rooms[`${player.roomX},${player.roomY}`];
    if (!room) return;
    const playersPicking = Object.values(this.players).filter(other => other.roomX === player.roomX && other.roomY === player.roomY &&
      this.actions[other.id] && this.actions[other.id].type === 'pick_up' &&
      this.actions[other.id].itemId === itemId);
    const winner = randomOf(playersPicking);
    if (winner && winner.id !== player.id) return;
    const index = room.items.findIndex(item => item.id === itemId);
    if (index >= 0) {
      const item = room.items[index];
      const [pickedItem] = room.items.splice(index, 1);
      player.items.push({ ...pickedItem });
      this.queueLoreText(player, `${pickedItem.name} ${pickedItem.description}`, () => {
        this.log(`${player.username} picked up ${this.describeLore(pickedItem.name)}.`);
      });
    }
  }

  dropItems(player) {
    if (!player.items.length) return;
    const room = this.rooms[`${player.roomX},${player.roomY}`];
    player.items.forEach(item => room.items.push({ ...item }));
    const itemNames = player.items
      .map(item => this.describeLore(item.name))
      .join(', ');
    this.log(`${player.username} dropped ${itemNames}.`);
    player.items = [];
  }

  useItem(player, itemId) {
    if (!this.started || this.gameOver || player.ghost ||
      player.pendingEvent || player.pendingLore) return false;
    const index = player.items.findIndex(item => item.id === itemId);
    if (index < 0) return false;
    const item = player.items[index];
    const soloToxicCure = player.infected && this.haunt &&
      this.haunt.type === 'toxic' && Object.keys(this.players).length === 1 &&
      item.effect === 'cure';
    if (player.infected && !soloToxicCure) return false;
    let consume = true;
    if (item.effect === 'raise_brains' || item.effect === 'raise_booyah') {
      const stat = item.effect === 'raise_brains' ? 'brains' : 'booyah';
      if (player.stats[stat] >= 6) {
        this.log(`${player.username} is already at maximum ${stat}.`);
        this.sendGameData();
        return false;
      }
      player.stats[stat] += 1;
      this.log(`${player.username} used ${item.name} to raise ${stat} to ${player.stats[stat]}.`);
    } else if (item.effect === 'door_key') {
      const room = this.rooms[`${player.roomX},${player.roomY}`];
      if (!room) return false;
      const closedDirections = Object.keys(DIRECTIONS).filter(
        direction => !room.doors.includes(direction),
      );
      if (!closedDirections.length) {
        this.log(`${player.username} couldn't find a locked doorway here.`);
        this.sendGameData();
        return false;
      }
      const direction = randomOf(closedDirections);
      room.doors.push(direction);
      this.log(`${player.username} unlocked a new ${direction} doorway with ${item.name}.`);
    } else if (item.effect === 'divination') {
      const nearbyInfected = Object.values(this.players).filter(other => {
        const distance = Math.abs(other.roomX - player.roomX) +
          Math.abs(other.roomY - player.roomY);
        return other.infected && distance <= 1;
      });
      if (nearbyInfected.length) {
        const names = nearbyInfected.map(other => other.username).join(', ');
        this.log(`${item.name} reveals infected nearby: ${names}.`);
      } else {
        this.log(`${item.name} detects no infected players nearby.`);
      }
    } else if (item.effect === 'attack_bonus') {
      player.attackBonus += 2;
      this.log(`${player.username} readies ${item.name} for +2 on the next attack.`);
    } else if (item.effect === 'extra_move') {
      player.extraMove = true;
      this.log(`${player.username} studies the map and can move twice next turn.`);
    } else if (item.effect === 'ward') {
      if (player.warded) {
        this.log(`${player.username} is already protected by a ward.`);
        this.sendGameData();
        return false;
      }
      player.warded = true;
      this.log(`${player.username} is sheltered by the Heartglass.`);
    } else if (item.effect === 'banish_monster') {
      const roomMonsters = this.monsters.filter(
        monster => monster.x === player.roomX && monster.y === player.roomY,
      );
      if (!roomMonsters.length) {
        this.log(`${player.username} has no monster here to banish.`);
        this.sendGameData();
        return false;
      }
      const monster = roomMonsters.sort(
        (first, second) => second.stats.brawn - first.stats.brawn,
      )[0];
      this.monsters = this.monsters.filter(value => value.id !== monster.id);
      this.log(`${player.username} scattered ${monster.name} with ${this.describeLore(item.name)}.`);
    } else if (item.effect === 'restore_stats') {
      const restored = Object.keys(player.stats).filter(stat => player.stats[stat] < 6);
      if (!restored.length) {
        this.log(`${player.username}'s stats are already at their limit.`);
        this.sendGameData();
        return false;
      }
      restored.forEach(stat => { player.stats[stat] = Math.min(6, player.stats[stat] + 1); });
      this.log(`${player.username} used Cinderheart to restore ${restored.join(', ')}.`);
    } else if (item.effect === 'cure') {
      if (soloToxicCure) {
        player.infected = false;
        this.log(`${player.username} used ${item.name} to cure themself.`);
      } else {
        consume = false;
        this.log(`${item.name} is used by successfully attacking an infected player.`);
      }
    } else {
      consume = false;
      this.log(`${item.name} has no usable effect.`);
    }
    if (consume) player.items.splice(index, 1);
    this.sendGameData();
    return true;
  }

  checkGhost(player) {
    if (!this.haunt || (
      player.stats.brains > 0 && player.stats.brawn > 0 && player.stats.booyah > 0
    )) return;
    player.ghost = true;
    player.items = [];
    player.warded = false;
    player.stats = { brains: 0, brawn: 0, booyah: 0 };
    const roomKeys = Object.keys(this.rooms);
    const room = this.rooms[randomOf(roomKeys)];
    player.roomX = room.x;
    player.roomY = room.y;
    this.log(`${player.username} became a ghost.`);
  }

  checkHauntStart() {
    if (this.haunt || Object.keys(this.rooms).length < Math.max(10, 2 * Object.keys(this.players).length)) return;
    if (Math.random() >= 0.1) return;
    const types = Object.keys(this.players).length < 2
      ? ['toxic', 'house_remembers']
      : ['betrayal', 'toxic', 'hollow_guest', 'house_remembers'];
    const mode = types.join('|');
    if (this.hauntDeckMode !== mode) {
      this.hauntDeck = [];
      this.hauntDeckMode = mode;
    }
    if (!this.hauntDeck.length) this.hauntDeck = shuffled(types);
    const type = this.hauntDeck.shift();
    const id = `${this.gameNumber}-${type}-${this.round}-${Object.keys(this.rooms).length}`;
    if (type === 'betrayal') {
      const ids = Object.keys(this.players).sort(() => Math.random() - 0.5);
      ids.forEach((id, index) => { this.players[id].team = index % 2; });
      this.storyBonds.forEach(bond => {
        const first = this.players[bond.firstId];
        const second = this.players[bond.secondId];
        if (first && second && first.team === second.team) second.team = 1 - first.team;
      });
      this.haunt = {
        id,
        type,
        name: 'They Not Like Us',
        description: this.storyBonds.length
          ? 'The house tears trusted confidants onto opposite teams. Everyone on the other team has become a monster. Ghosts are eliminated; your team wins when every living member of the other team is gone.'
          : 'The house divides you into two teams. Everyone on the other team has become a monster. Ghosts are eliminated; your team wins when every living member of the other team is gone.',
      };
    } else if (type === 'toxic') {
      const bond = this.storyBonds.length ? randomOf(this.storyBonds) : null;
      const bondedPlayers = bond
        ? [this.players[bond.firstId], this.players[bond.secondId]].filter(Boolean)
        : [];
      const player = randomOf(bondedPlayers.length ? bondedPlayers : Object.values(this.players));
      player.infected = true;
      player.items = [];
      this.haunt = {
        id,
        type,
        name: "Don't You Know That You're Toxic?",
        description: Object.keys(this.players).length === 1
          ? 'The illness has escaped the old experiment and chosen you. Find the Experimental Cure and use it on yourself within six rounds; the house will not let its patient leave untreated.'
          : bond
            ? 'The illness has escaped the old experiment and chosen someone who trusted another with the truth. Infected players can move two rooms and infect others with a successful attack, but cannot use items. The uninfected must find the Experimental Cure and successfully attack an infected player to cure them.'
            : 'The illness has escaped the old experiment. Infected players can move two rooms and infect others with a successful attack, but cannot use items. The uninfected must find the Experimental Cure and successfully attack an infected player to cure them.',
        startRound: this.round,
        roundsToCure: Object.keys(this.players).length === 1 ? 6 : null,
      };
    } else if (type === 'hollow_guest') {
      const bond = this.storyBonds.length ? randomOf(this.storyBonds) : null;
      const bondedPlayers = bond
        ? [this.players[bond.firstId], this.players[bond.secondId]].filter(Boolean)
        : [];
      const guest = randomOf(bondedPlayers.length ? bondedPlayers : Object.values(this.players));
      const occupiedRooms = Object.values(this.players)
        .map(player => `${player.roomX},${player.roomY}`);
      const availableExits = Object.values(this.rooms).filter(
        room => !occupiedRooms.includes(`${room.x},${room.y}`),
      );
      const exitRoom = randomOf(availableExits.length ? availableExits : Object.values(this.rooms));
      const survivorDistances = Object.values(this.players)
        .filter(player => player.id !== guest.id && !player.ghost)
        .map(player => this.findRoomPath(
          `${player.roomX},${player.roomY}`,
          `${exitRoom.x},${exitRoom.y}`,
        ))
        .filter(Boolean)
        .map(path => path.distance);
      const roundsToEscape = Math.max(
        6,
        (survivorDistances.length ? Math.min(...survivorDistances) : 0) + 1,
      );
      this.haunt = {
        id,
        type,
        name: 'The Hollow Guest',
        description: bond
          ? 'A guest in a porcelain mask has been living in the walls. It knows your names—and which of you trusted each other. The marked room is the only door that opens to the outside.'
          : 'A guest in a porcelain mask has been living in the walls. It knows your names. The marked room is the only door that opens to the outside.',
        startRound: this.round,
        guestId: guest.id,
        exitRoom: `${exitRoom.x},${exitRoom.y}`,
        exitRoomName: this.describeLore(exitRoom.name),
        roundsToEscape,
      };
    } else {
      const preferredIds = [];
      if (this.storyChoices.medicalTruth) preferredIds.push('infirmary', 'sealed-study');
      if (this.storyChoices.childPromise) preferredIds.push('nursery');
      if (this.storyBonds.length) preferredIds.push('witness-room');
      const rememberedChoiceRooms = Object.keys(this.storyChoices)
        .map(key => this.storyLocations[key])
        .filter(key => key && this.rooms[key]);
      const preferredRooms = Object.values(this.rooms)
        .filter(room => preferredIds.includes(room.id));
      const memoryRoomLimit = Math.min(3, Object.keys(this.rooms).length);
      const memoryRooms = [...new Set([
        ...rememberedChoiceRooms,
        ...preferredRooms.map(room => `${room.x},${room.y}`),
      ])]
        .slice(0, memoryRoomLimit);
      const remainingRooms = Object.keys(this.rooms)
        .filter(key => !memoryRooms.includes(key))
        .sort(() => Math.random() - 0.5);
      while (memoryRooms.length < memoryRoomLimit && remainingRooms.length) {
        memoryRooms.push(remainingRooms.shift());
      }
      const travelDistance = this.minimumRoomTourDistance(
        Object.values(this.players),
        memoryRooms,
      );
      const roundsToRemember = Math.max(12, (travelDistance === null ? 0 : travelDistance) + 1);
      this.haunt = {
        id,
        type,
        name: 'The House Remembers',
        description: `The rooms replay the night the family vanished. Visit every marked memory-room within ${roundsToRemember} rounds; every player acts once per round. Restore the whole story before the house forgets you.`,
        startRound: this.round,
        memoryRooms,
        visitedRooms: [],
        roundsToRemember,
      };
      if (this.storyChoices.medicalTruth || this.storyChoices.childPromise) {
        this.haunt.description = this.storyChoices.medicalTruth === 'exposed'
          ? `The rooms replay the night the family vanished. The confession you exposed has become the house’s first memory. Visit every marked memory-room within ${roundsToRemember} rounds; every player acts once per round.`
          : `The rooms replay the night the family vanished. The promise you made—or refused—has become the house’s first memory. Visit every marked memory-room within ${roundsToRemember} rounds; every player acts once per round.`;
      }
    }
    this.rememberHouse(`The house woke into ${this.haunt.name}, using your choices to decide what it would remember.`);
    this.log(`The Haunt begins: ${this.haunt.name}!`);
  }

  checkHauntEnd() {
    if (!this.haunt || this.gameOver) return;
    if (this.haunt.type === 'betrayal') {
      const aliveTeams = [...new Set(Object.values(this.players).filter(p => !p.ghost).map(p => p.team))];
      if (aliveTeams.length <= 1) {
        const winner = aliveTeams.length ? aliveTeams[0] : null;
        this.haunt.winner = winner;
        const summary = winner === null
          ? 'Every player became a ghost. The house keeps both teams.'
          : `Team ${winner + 1} eliminated the opposing team and survived the house.`;
        this.gameOver = {
          id: `${this.haunt.id}-end`,
          title: winner === null ? 'No team survives' : `Team ${winner + 1} wins`,
          summary,
          rounds: this.round,
        };
        this.log(winner === null ? 'No team survived the Haunt.' : `Team ${winner + 1} wins the Haunt.`);
      }
    } else if (this.haunt.type === 'toxic') {
      const alive = Object.values(this.players).filter(player => !player.ghost);
      let winner = null;
      const solo = Object.keys(this.players).length === 1;
      if (!solo && alive.length && alive.every(player => player.infected)) winner = 'infected';
      if (alive.length && alive.every(player => !player.infected)) winner = 'cured';
      if (solo && alive.some(player => player.infected) &&
        this.round - this.haunt.startRound >= this.haunt.roundsToCure) winner = 'infected';
      if (winner || !alive.length) {
        this.haunt.winner = winner || 'none';
        const summary = winner === 'infected'
          ? 'The infection reached every living player. The house falls silent.'
          : winner === 'cured'
            ? 'Every living player is free of the infection. The house releases its hold.'
            : 'Every player became a ghost. The house keeps its sickness.';
        this.gameOver = {
          id: `${this.haunt.id}-end`,
          title: winner === 'infected'
            ? 'The infection wins'
            : winner === 'cured' ? 'The house is cured' : 'No one survives',
          summary,
          rounds: this.round,
        };
        this.log('The Toxic Haunt is over.');
      }
    } else if (this.haunt.type === 'hollow_guest') {
      const guests = Object.values(this.players).filter(player => player.id !== this.haunt.guestId);
      const livingGuests = guests.filter(player => !player.ghost);
      const guest = this.players[this.haunt.guestId];
      let winner = null;
      if (livingGuests.some(player => `${player.roomX},${player.roomY}` === this.haunt.exitRoom)) {
        winner = 'survivors';
      } else if (!livingGuests.length) {
        winner = 'the house';
      } else if (guest && guest.ghost) {
        winner = 'survivors';
      } else if (this.round - this.haunt.startRound >= this.haunt.roundsToEscape) {
        winner = 'the house';
      }
      if (winner) {
        this.haunt.winner = winner;
        this.gameOver = {
          id: `${this.haunt.id}-end`,
          title: winner === 'survivors' ? 'The guests escaped' : 'The Hollow Guest keeps its house',
          summary: winner === 'survivors'
            ? guest && guest.ghost
              ? 'The Hollow Guest was defeated. The house doors fall open.'
              : `A survivor reached ${this.haunt.exitRoomName} and found the way out.`
            : 'The Hollow Guest outlasted the survivors and sealed the only exit.',
          rounds: this.round,
        };
        this.log(this.gameOver.summary);
      }
    } else if (this.haunt.type === 'house_remembers') {
      const living = Object.values(this.players).filter(player => !player.ghost);
      let winner = null;
      if (this.haunt.visitedRooms.length === this.haunt.memoryRooms.length) winner = 'players';
      else if (!living.length || this.round - this.haunt.startRound >= this.haunt.roundsToRemember) {
        winner = 'the house';
      }
      if (winner) {
        this.haunt.winner = winner;
        this.gameOver = {
          id: `${this.haunt.id}-end`,
          title: winner === 'players' ? 'The story is complete' : 'The house swallows the story',
          summary: winner === 'players'
            ? `The memories came together. ${this.storyChoices.childPromise === 'kept'
              ? 'The child’s promise was finally kept.' : ''} ${this.storyChoices.medicalTruth === 'exposed'
              ? 'The physician’s confession was heard at last.' : ''} At last, the family can rest.`
            : 'The memories faded before the truth could be found.',
          rounds: this.round,
        };
        this.log(this.gameOver.summary);
      }
    }
    if (this.gameOver) {
      const loreEpilogue = this.endgameLoreEpilogue();
      if (loreEpilogue) this.gameOver.summary = `${this.gameOver.summary} ${loreEpilogue}`;
    }
  }

  endgameLoreEpilogue() {
    const get = key => this.lore[key];
    const fragments = [];
    const names = [
      get('ownerName') && `the owner, ${get('ownerName')}`,
      get('familyMember') && `the missing child, ${get('familyMember')}`,
      get('familySurname') && `the ${get('familySurname')} family`,
      get('saintName') && `Saint ${get('saintName')}`,
    ].filter(Boolean);
    if (names.length) fragments.push(`The house spoke these names back: ${names.join('; ')}.`);

    const place = [
      get('propertyName'),
      get('countryName'),
    ].filter(Boolean).join(' in ');
    if (place || get('year')) {
      fragments.push(
        `${place ? `At ${place}, ` : ''}the family’s last record ends${get('year') ? ` in ${get('year')}` : ''}.`,
      );
    }

    if (get('doctorName') || get('diseaseName')) {
      const physician = get('doctorName') ? `Dr. ${get('doctorName')}` : 'The physician';
      const illness = get('diseaseName')
        ? ` called the illness “${get('diseaseName')}”`
        : ' left the illness unnamed';
      fragments.push(`${physician}${illness}.`);
    }
    if (get('familySecret')) {
      fragments.push(`The confession finally named the hidden truth: “${get('familySecret')}.”`);
    }

    const promiseDetails = [
      get('promiseWords') && `the promise “${get('promiseWords')}”`,
      get('childKeepsake') && `the keepsake “${get('childKeepsake')}”`,
    ].filter(Boolean);
    if (promiseDetails.length) {
      fragments.push(`${get('familyMember') ? `For ${get('familyMember')}, ` : ''}${promiseDetails.join(' beside ')} remained.`);
    }
    if (get('secretWitness')) {
      fragments.push(`The last witness, ${get('secretWitness')}, was no longer left to haunt the silence.`);
    }

    const occultDetails = [
      get('ritualName') && `the forbidden rite “${get('ritualName')}”`,
      get('monsterName') && `what it awakened, “${get('monsterName')}”`,
    ].filter(Boolean);
    if (occultDetails.length) {
      fragments.push(
        `${occultDetails.join(' and ')} ${occultDetails.length === 1 ? 'was' : 'were'} returned to the dark.`,
      );
    }

    return fragments.length ? `The house’s last testimony: ${fragments.join(' ')}` : '';
  }

  serializeRoomView(player) {
    if (player.roomX === null || player.roomY === null) return [];
    const nearby = Object.values(this.rooms).filter(room => Math.abs(room.x - player.roomX) <= 2 && Math.abs(room.y - player.roomY) <= 2);
    return nearby.map(room => ({
      ...room.serialize(),
      name: this.describeLore(room.name),
      description: this.describeLore(this.roomDescription(room)),
      items: room.items.map(item => ({
        ...item,
        name: this.describeLore(item.name),
        description: this.describeLore(item.description),
      })),
      monsters: this.monsters
        .filter(monster => monster.x === room.x && monster.y === room.y)
        .map(monster => ({
          ...monster.serialize(),
          name: this.describeLore(monster.name),
          description: this.describeLore(monster.description || ''),
        })),
    }));
  }

  describeLore(text) {
    return text.replace(/\{([^}]+)\}/g, (match, key) => this.lore[key] || '________');
  }

  roomDescription(room) {
    const variants = room.storyVariants
      .filter(variant => this.storyChoices[variant.choice] === variant.value)
      .map(variant => variant.description);
    return [room.description, ...variants].filter(Boolean).join(' ');
  }

  describeOutcome(outcome) {
    if (outcome.type === 'stat') return `+${outcome.amount} ${outcome.stat}.`;
    if (outcome.type === 'damage') return `-${outcome.amount} ${outcome.stat}.`;
    if (outcome.type === 'item') {
      const item = items.find(value => value.id === outcome.itemId);
      return item
        ? `${this.describeLore(item.name)} (${item.effectDescription})`
        : 'Find an item.';
    }
    if (outcome.type === 'open_door') return 'Open a new passage, or gain a shortcut if none remain.';
    if (outcome.type === 'extra_move') return 'Move twice on your next move action.';
    if (outcome.type === 'ward') return 'Block the next stat damage you would take.';
    if (outcome.type === 'spawn_monster') return 'A monster appears in this room.';
    if (outcome.type === 'story_choice') return outcome.description;
    return 'No effect.';
  }

  describeHauntRole(player) {
    if (this.haunt.type === 'toxic') {
      if (Object.keys(this.players).length === 1) {
        return player.infected
          ? `You are infected. Find the Experimental Cure and use it on yourself within ${Math.max(0, this.haunt.roundsToCure - (this.round - this.haunt.startRound))} rounds.`
          : 'You cured yourself. The house can no longer spread its sickness.';
      }
      return player.infected
        ? 'You are infected. Spread the sickness to every other living player.'
        : 'You are uninfected. Find the Experimental Cure and use it to cure infected players.';
    }
    if (this.haunt.type === 'betrayal') {
      return `You are on Team ${player.team + 1}. Survive and eliminate the opposing team.`;
    }
    if (this.haunt.type === 'hollow_guest') {
      return player.id === this.haunt.guestId
        ? `You are the Hollow Guest. Eliminate the other players before they reach ${this.haunt.exitRoomName}.`
        : `Escape to ${this.haunt.exitRoomName} within ${this.haunt.roundsToEscape - (this.round - this.haunt.startRound)} rounds.`;
    }
    return `Visit every memory-room: ${this.haunt.memoryRooms.map(key => this.describeLore(this.rooms[key].name)).join(', ')}. Restored ${this.haunt.visitedRooms.length}/${this.haunt.memoryRooms.length}. ${Math.max(0, this.haunt.roundsToRemember - (this.round - this.haunt.startRound))} rounds remain.`;
  }

  createUpdate(player) {
    const pendingEvent = player.pendingEvent;
    const eventStat = pendingEvent && pendingEvent.stat && (
      `${pendingEvent.stat[0].toUpperCase()}${pendingEvent.stat.slice(1)}`
    );
    const serializeItem = item => ({
      ...item,
      name: this.describeLore(item.name),
      description: this.describeLore(item.description),
    });
    const serializeEventChoice = choice => {
      const detail = choice.detail ? `${choice.detail} ` : '';
      if (!choice.stat) return `${detail}Effect: ${this.describeOutcome(choice.outcome)}`;
      const stat = `${choice.stat[0].toUpperCase()}${choice.stat.slice(1)}`;
      return `${detail}Roll 1d6 + ${stat}. Need ${choice.difficulty} or higher. Success: ${this.describeOutcome(choice.success)} Failure: ${this.describeOutcome(choice.failure)}`;
    };
    const eventChoices = pendingEvent && pendingEvent.choices
      ? pendingEvent.choices.reduce((choices, choice) => {
        if (choice.target !== 'other_player') {
          choices.push({
            id: choice.id,
            label: choice.label,
            detail: serializeEventChoice(choice),
          });
          return choices;
        }
        Object.values(this.players)
          .filter(other => other.id !== player.id && !other.ghost)
          .forEach(other => {
            choices.push({
              id: `${choice.id}:${other.id}`,
              label: `${choice.label} ${other.username}`,
              detail: serializeEventChoice(choice),
            });
          });
        return choices;
      }, [])
      : null;
    const publicHaunt = this.haunt ? { ...this.haunt } : null;
    if (publicHaunt) delete publicHaunt.guestId;
    const haunt = publicHaunt && {
      ...publicHaunt,
      memoryRoomNames: this.haunt.type === 'house_remembers'
        ? this.haunt.memoryRooms.map(key => this.describeLore(this.rooms[key].name))
        : undefined,
      roleDescription: this.describeHauntRole(player),
    };
    const roomCount = Object.keys(this.rooms).length;
    const hauntThreshold = Math.max(10, 2 * Object.keys(this.players).length);
    const recentStory = this.storyHistory.slice(-2).join(' ');
    const statusSummary = this.gameOver
      ? `The Haunt is over: ${this.gameOver.title}. ${this.gameOver.summary}`
      : haunt
        ? `The Haunt has begun: ${haunt.name}. ${haunt.description} ${haunt.roleDescription}`
        : roomCount < hauntThreshold
          ? `The Haunt has not begun. ${roomCount}/${hauntThreshold} rooms discovered; ${hauntThreshold - roomCount} more needed. Once the house is ready, each new room has a 10% chance to trigger a Haunt.`
          : `The Haunt has not begun. ${roomCount} rooms discovered; each new room has a 10% chance to trigger it.`;
    const mainStatus = recentStory
      ? `${statusSummary} The house remembers: ${recentStory}`
      : statusSummary;
    return {
      name: this.name,
      round: this.round,
      started: this.started,
      mainStatus,
      me: {
        id: player.id,
        isHost: player.id === this.hostId,
        username: player.username,
        character: player.character,
        stats: player.stats,
        items: player.items.map(serializeItem),
        room: { x: player.roomX, y: player.roomY },
        ghost: player.ghost,
        infected: player.infected,
        warded: player.warded,
        team: player.team,
        direction: player.direction,
        x: player.x,
        y: player.y,
      },
      rooms: this.serializeRoomView(player),
      players: Object.values(this.players).map(other => {
        const isInHouse = other.roomX !== null && other.roomY !== null;
        const room = isInHouse ? this.rooms[`${other.roomX},${other.roomY}`] : null;
        let roomName = 'Not in the house';
        if (isInHouse) {
          roomName = room ? this.describeLore(room.name) : 'Location unknown';
        }
        return {
          id: other.id,
          username: other.username,
          room: { x: other.roomX, y: other.roomY },
          roomName,
          character: other.character,
          stats: other.stats,
          ghost: other.ghost,
          infected: other.infected,
          team: other.team,
        };
      }),
      lore: this.lore,
      pendingLore: player.pendingLore,
      pendingEvent: pendingEvent && ({
        id: pendingEvent.id,
        kind: pendingEvent.kind || 'event',
        title: this.describeLore(pendingEvent.title),
        description: this.describeLore(pendingEvent.description),
        choices: eventChoices
          ? eventChoices
          : [
            { id: 'leave', label: 'Leave it alone', detail: 'No risk and no reward.' },
            {
              id: 'risk',
              label: pendingEvent.riskyChoice,
              detail: `Roll 1d6 + ${eventStat}. Need ${pendingEvent.difficulty} or higher. Success: ${this.describeOutcome(pendingEvent.success)} Failure: ${this.describeOutcome(pendingEvent.failure)}`,
            },
          ],
      }),
      haunt,
      gameOver: this.gameOver,
      storyChoices: { ...this.storyChoices },
      storyHistory: this.storyHistory.slice(-5),
      actionPending: Boolean(this.actions[player.id]),
      actionLog: this.actionLog,
      characterOptions: player.characterOptions || [],
      itemOptions: player.itemOptions || [],
    };
  }

  sendGameData() {
    Object.values(this.sockets).forEach(socket => {
      const player = this.players[socket.id];
      if (player) socket.emit(Constants.MSG_TYPES.GAME_UPDATE, this.createUpdate(player));
    });
  }

  getLeaderboard() {
    return Object.values(this.players).map(player => ({
      username: player.username,
      score: player.ghost ? 0 : player.stats.brains + player.stats.brawn + player.stats.booyah,
    }));
  }
}

module.exports = Game;
