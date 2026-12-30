/* eslint-disable no-param-reassign, no-unused-vars, class-methods-use-this,
  consistent-return, max-len, prefer-destructuring */
const Constants = require('../shared/constants');
const Player = require('./player');
const Room = require('./room');
const characters = require('./data/characters');
const items = require('./data/items');
const rooms = require('./data/rooms');
const events = require('./data/events');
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
    this.lore = {};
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
      };
      this.rooms['0,0'] = new Room(wakingRoom, 0, 0);

      Object.values(this.players).forEach((player, index) => {
        player.characterOptions = randomChoices(characters, 3);
        player.itemOptions = randomChoices(items, 3);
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
      this.roundTimeout = setInterval(() => {
        if (this.started) this.resolveTurn();
      }, 30000);
      return true;
    }
    return false;
  }

  startNewGame(socket) {
    if (!this.gameOver || socket.id !== this.hostId) return false;
    clearInterval(this.roundTimeout);
    const players = {};
    Object.values(this.players).forEach(player => {
      players[player.id] = new Player(player.id, player.username);
    });
    this.players = players;
    this.started = false;
    this.round = 0;
    this.actions = {};
    this.rooms = {};
    this.lore = {};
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

  log(message) {
    this.actionLog.unshift(`${message}`);
    this.actionLog = this.actionLog.slice(0, 40);
  }

  resolveTurn() {
    if (!this.started || this.gameOver) return;
    const ordered = Object.values(this.players);
    // Attacks are fully rolled before any damage is applied.
    const attacks = [];
    ordered.forEach(player => {
      const action = this.actions[player.id];
      if (action && action.type === 'attack') {
        const target = this.players[action.targetId];
        if (target && target.roomX === player.roomX && target.roomY === player.roomY) {
          attacks.push({ attacker: player, target });
        }
      }
    });

    const attackResults = attacks.map(({ attacker, target }) => {
      if (attacker.ghost) return { attacker, target, attackRoll: 0, defenseRoll: 0 };
      const attackRoll = this.roll(attacker.stats.brawn + attacker.attackBonus);
      const defenseRoll = this.roll(target.stats.brawn);
      attacker.attackBonus = 0;
      return { attacker, target, attackRoll, defenseRoll };
    });
    attackResults.forEach(({ attacker, target, attackRoll, defenseRoll }) => {
      if (attacker.ghost) return;
      if (attackRoll < defenseRoll) {
        this.log(`${target.username} resisted ${attacker.username}'s attack.`);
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
      target.stats.brawn = Math.max(0, target.stats.brawn - 1);
      this.log(`${attacker.username} hit ${target.username} (Brawn ${target.stats.brawn}).`);
      this.checkGhost(target);
    });

    // Move commands run after attacks have been resolved.
    ordered.forEach(player => {
      const action = this.actions[player.id];
      if (!action || action.type !== 'move') return;
      if (attacks.some(attack => attack.attacker.id === player.id || attack.target.id === player.id)) return;
      const moveCount = player.infected || player.extraMove ? 2 : 1;
      player.extraMove = false;
      for (let move = 0; move < moveCount; move += 1) {
        this.movePlayer(player, action.direction);
      }
    });

    ordered.forEach(player => {
      const action = this.actions[player.id];
      if (!action) return;
      if (action.type === 'search') this.searchRoom(player);
      if (action.type === 'pick_up') this.pickUp(player, action.itemId);
      if (action.type === 'drop') this.dropItems(player);
    });

    this.round += 1;
    this.actions = {};
    this.checkHauntEnd();
    this.sendGameData();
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
    this.log(`${player.username} moved ${direction}.`);
    if (discoveredRoom) {
      const event = Math.random() < 0.35 ? randomOf(events) : null;
      const discovered = this.rooms[key];
      this.queueLoreText(player, `${discovered.name} ${discovered.description}`, () => {
        this.log(`${player.username} discovered ${this.describeLore(discovered.name)}.`);
        if (event) this.triggerRoomEvent(player, event);
      });
    }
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
      this.applyEventOutcome(player, event.success);
    } else {
      this.log(`${player.username} failed the ${event.stat} check at ${this.describeLore(event.title)}.`);
      this.applyEventOutcome(player, event.failure);
    }
    this.sendGameData();
    return true;
  }

  applyEventOutcome(player, outcome) {
    if (outcome.type === 'stat') {
      player.stats[outcome.stat] = Math.min(6, player.stats[outcome.stat] + outcome.amount);
      this.log(`${player.username} gained ${outcome.amount} ${outcome.stat}.`);
    } else if (outcome.type === 'damage') {
      player.stats[outcome.stat] = Math.max(0, player.stats[outcome.stat] - outcome.amount);
      this.log(`${player.username} lost ${outcome.amount} ${outcome.stat}.`);
      this.checkGhost(player);
    } else if (outcome.type === 'item') {
      const item = items.find(value => value.id === outcome.itemId);
      if (!item) return;
      this.queueLoreText(player, `${item.name} ${item.description}`, () => {
        player.items.push({ ...item });
        this.log(`${player.username} found ${this.describeLore(item.name)}.`);
      });
    }
  }

  searchRoom(player) {
    if (player.ghost) return;
    const room = this.rooms[`${player.roomX},${player.roomY}`];
    if (!room) return;
    if (room.items.length === 0 && Math.random() < 0.55) {
      const item = randomOf(items);
      room.items.push({ ...item });
    }
    if (room.items.length) {
      const itemText = room.items.map(item => `${item.name} ${item.description}`).join(' ');
      this.queueLoreText(player, itemText, () => {
        this.log(`${player.username} searched and found ${room.items
          .map(item => this.describeLore(item.name)).join(', ')}.`);
      });
    } else {
      const event = Math.random() < 0.35 ? randomOf(events) : null;
      if (event) {
        this.log(`${player.username} searched ${this.describeLore(room.name)} and disturbed something.`);
        this.triggerRoomEvent(player, event);
      } else {
        this.log(`${player.username} found nothing in ${this.describeLore(room.name)}.`);
      }
    }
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
    this.log(`${player.username} dropped ${player.items.map(item => item.name).join(', ')}.`);
    player.items = [];
  }

  useItem(player, itemId) {
    if (!this.started || this.gameOver || player.ghost || player.infected ||
      player.pendingEvent || player.pendingLore) return false;
    const index = player.items.findIndex(item => item.id === itemId);
    if (index < 0) return false;
    const item = player.items[index];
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
    } else if (item.effect === 'cure') {
      consume = false;
      this.log(`${item.name} is used by successfully attacking an infected player.`);
    } else {
      consume = false;
      this.log(`${item.name} has no usable effect.`);
    }
    if (consume) player.items.splice(index, 1);
    this.sendGameData();
    return true;
  }

  checkGhost(player) {
    if (player.stats.brains > 0 && player.stats.brawn > 0 && player.stats.booyah > 0) return;
    player.ghost = true;
    player.items = [];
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
    const type = Math.random() < 0.5 ? 'betrayal' : 'toxic';
    if (type === 'betrayal') {
      const ids = Object.keys(this.players).sort(() => Math.random() - 0.5);
      ids.forEach((id, index) => { this.players[id].team = index % 2; });
      this.haunt = {
        id: `${this.gameNumber}-${type}-${this.round}-${Object.keys(this.rooms).length}`,
        type,
        name: 'They Not Like Us',
        description: 'The house divides you into two teams. Everyone on the other team has become a monster. Ghosts are eliminated; your team wins when every living member of the other team is gone.',
      };
    } else {
      const player = randomOf(Object.values(this.players));
      player.infected = true;
      player.items = [];
      this.haunt = {
        id: `${this.gameNumber}-${type}-${this.round}-${Object.keys(this.rooms).length}`,
        type,
        name: "Don't You Know That You're Toxic?",
        description: 'The illness has escaped the old experiment. Infected players can move two rooms and infect others with a successful attack, but cannot use items. The uninfected must find the Experimental Cure and successfully attack an infected player to cure them.',
      };
    }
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
    } else {
      const alive = Object.values(this.players).filter(player => !player.ghost);
      let winner = null;
      if (alive.length && alive.every(player => player.infected)) winner = 'infected';
      if (alive.length && alive.every(player => !player.infected)) winner = 'cured';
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
    }
  }

  serializeRoomView(player) {
    if (player.roomX === null || player.roomY === null) return [];
    const nearby = Object.values(this.rooms).filter(room => Math.abs(room.x - player.roomX) <= 2 && Math.abs(room.y - player.roomY) <= 2);
    return nearby.map(room => ({
      ...room.serialize(),
      name: this.describeLore(room.name),
      description: this.describeLore(room.description),
      items: room.items.map(item => ({
        ...item,
        name: this.describeLore(item.name),
        description: this.describeLore(item.description),
      })),
    }));
  }

  describeLore(text) {
    return text.replace(/\{([^}]+)\}/g, (match, key) => this.lore[key] || '________');
  }

  describeOutcome(outcome) {
    if (outcome.type === 'stat') return `+${outcome.amount} ${outcome.stat}.`;
    if (outcome.type === 'damage') return `-${outcome.amount} ${outcome.stat}.`;
    if (outcome.type === 'item') {
      const item = items.find(value => value.id === outcome.itemId);
      return item ? `${item.name} (${item.effectDescription})` : 'Find an item.';
    }
    return 'No effect.';
  }

  createUpdate(player) {
    const pendingEvent = player.pendingEvent;
    const eventStat = pendingEvent && (
      `${pendingEvent.stat[0].toUpperCase()}${pendingEvent.stat.slice(1)}`
    );
    const serializeItem = item => ({
      ...item,
      name: this.describeLore(item.name),
      description: this.describeLore(item.description),
    });
    return {
      name: this.name,
      round: this.round,
      started: this.started,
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
        team: player.team,
        direction: player.direction,
        x: player.x,
        y: player.y,
      },
      rooms: this.serializeRoomView(player),
      players: Object.values(this.players).map(other => ({
        id: other.id,
        username: other.username,
        room: { x: other.roomX, y: other.roomY },
        character: other.character,
        stats: other.stats,
        ghost: other.ghost,
        infected: other.infected,
        team: other.team,
      })),
      lore: this.lore,
      pendingLore: player.pendingLore,
      pendingEvent: pendingEvent && ({
        id: pendingEvent.id,
        title: this.describeLore(pendingEvent.title),
        description: this.describeLore(pendingEvent.description),
        choices: [
          { id: 'leave', label: 'Leave it alone', detail: 'No risk and no reward.' },
          {
            id: 'risk',
            label: pendingEvent.riskyChoice,
            detail: `Roll 1d6 + ${eventStat}. Need ${pendingEvent.difficulty} or higher. Success: ${this.describeOutcome(pendingEvent.success)} Failure: ${this.describeOutcome(pendingEvent.failure)}`,
          },
        ],
      }),
      haunt: this.haunt && {
        ...this.haunt,
        roleDescription: this.haunt.type === 'toxic'
          ? player.infected
            ? 'You are infected. Spread the sickness to every other living player.'
            : 'You are uninfected. Find the Experimental Cure and use it to cure infected players.'
          : `You are on Team ${player.team + 1}. Survive and eliminate the opposing team.`,
      },
      gameOver: this.gameOver,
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
