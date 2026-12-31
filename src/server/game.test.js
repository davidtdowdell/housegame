const Game = require('./game');
const Room = require('./room');
const Monster = require('./monster');

jest.useFakeTimers();

function socketFor(id) {
  return { id, emit: jest.fn() };
}

function addLinearRooms(game, lastX, roomDefinitions = {}) {
  game.rooms['0,0'].doors = ['east'];
  for (let x = 1; x <= lastX; x += 1) {
    const definition = roomDefinitions[x] || {
      id: `room-${x}`,
      name: `Room ${x}`,
      description: '',
    };
    const doors = x === lastX ? ['west'] : ['west', 'east'];
    game.rooms[`${x},0`] = new Room({ ...definition, doors }, x, 0);
  }
}

describe('house game', () => {
  afterEach(() => {
    jest.clearAllTimers();
    jest.restoreAllMocks();
  });

  it('supports lobby capacity and character selection', () => {
    const game = new Game('Test House', 'house');
    const socket = socketFor('player-1');

    expect(game.addPlayer(socket, 'Ada')).toBe(true);
    game.start();

    const [character] = game.players['player-1'].characterOptions;
    const item = game.players['player-1'].itemOptions[0];
    expect(game.chooseCharacter(socket, character.id, item.id)).toBe(true);
    expect(game.players['player-1'].character.name).toBe(character.name);
    expect(game.players['player-1'].items).toHaveLength(1);
  });

  it('does not start until the host explicitly starts it', () => {
    const game = new Game('Test House', 'host');
    const host = socketFor('host');
    const guest = socketFor('guest');
    game.addPlayer(host, 'Host');
    game.addPlayer(guest, 'Guest');

    expect(game.started).toBe(false);
    expect(game.hostId).toBe('host');
    expect(game.start()).toBe(true);
    expect(game.started).toBe(true);
  });

  it('summarizes exploration before and objectives after the Haunt begins', () => {
    const game = new Game('Test House', 'host');
    const host = socketFor('host');
    game.addPlayer(host, 'Host');
    game.start();
    const player = game.players.host;

    expect(game.createUpdate(player).mainStatus).toContain('1/10 rooms discovered');

    game.rooms['1,0'] = new Room({
      id: 'memory-one',
      name: 'Memory One',
      description: '',
      doors: ['west'],
    }, 1, 0);
    game.rooms['2,0'] = new Room({
      id: 'memory-two',
      name: 'Memory Two',
      description: '',
      doors: ['west'],
    }, 2, 0);
    game.haunt = {
      id: 'memory-haunt',
      type: 'house_remembers',
      name: 'The House Remembers',
      description: 'The family is calling from the walls.',
      startRound: 0,
      memoryRooms: ['0,0', '1,0', '2,0'],
      visitedRooms: ['0,0'],
      roundsToRemember: 12,
    };

    const status = game.createUpdate(player).mainStatus;
    expect(status).toContain('The Haunt has begun: The House Remembers.');
    expect(status).toContain('Restored 1/3');
    expect(status).toContain('12 rounds remain');
  });

  it('does not continuously resend unchanged state', () => {
    const game = new Game('Test House', 'host');
    const host = socketFor('host');
    game.addPlayer(host, 'Host');
    game.start();
    const updateCount = host.emit.mock.calls.filter(
      call => call[0] === 'update',
    ).length;

    jest.advanceTimersByTime(1000);

    expect(host.emit.mock.calls.filter(call => call[0] === 'update')).toHaveLength(updateCount);
  });

  it('starts the next timeout after a round resolves instead of keeping a fixed timer', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    const planMonsterActions = jest.spyOn(game, 'planMonsterActions');

    jest.advanceTimersByTime(20000);
    game.resolveTurn();
    expect(planMonsterActions).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(10000);
    expect(planMonsterActions).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(20000);
    expect(planMonsterActions).toHaveBeenCalledTimes(2);
  });

  it('places every starting player in the Waking Room', () => {
    const game = new Game('Test House', 'host');
    const host = socketFor('host');
    const guest = socketFor('guest');
    game.addPlayer(host, 'Host');
    game.addPlayer(guest, 'Guest');
    game.start();

    expect(game.rooms['0,0'].name).toBe('Waking Room');
    expect(game.rooms['0,0'].doors).toEqual(['north', 'east', 'south', 'west']);
    expect(game.players.host.roomX).toBeNull();
    expect(game.players.host.roomY).toBeNull();
    expect(game.players.guest.roomX).toBeNull();
    expect(game.players.guest.roomY).toBeNull();
  });

  it('wakes a player into the Waking Room after character selection', () => {
    const game = new Game('Test House', 'host');
    const host = socketFor('host');
    game.addPlayer(host, 'Host');
    game.start();
    const [character] = game.players.host.characterOptions;
    const [item] = game.players.host.itemOptions;

    game.chooseCharacter(host, character.id, item.id);

    expect(game.players.host.roomX).toBe(0);
    expect(game.players.host.roomY).toBe(0);
    expect(game.createUpdate(game.players.host).me.character.portrait)
      .toBe(character.portrait);
  });

  it('includes readable locations for all ten players in roster data', () => {
    const game = new Game('Test House', 'host');
    const playerIds = ['host', ...Array.from({ length: 9 }, (_, index) => `player-${index}`)];
    playerIds.forEach((id, index) => {
      expect(game.addPlayer(socketFor(id), `Player ${index + 1}`)).toBe(true);
    });
    game.start();
    const sanctuary = require('./data/rooms').find(room => room.id === 'saint-orra-sanctuary');
    game.rooms['0,0'] = new Room(sanctuary, 0, 0);
    game.lore.saintName = 'Aster';
    Object.values(game.players).forEach(player => {
      player.roomX = 0;
      player.roomY = 0;
    });

    const update = game.createUpdate(game.players.host);

    expect(update.players).toHaveLength(10);
    expect(update.players.map(player => player.roomName))
      .toEqual(Array(10).fill('Saint Aster’s Sanctuary'));
  });

  it('prompts for every missing lore value and substitutes the entered text', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    game.queueLoreText(player, 'The {propertyName} dates to {year}.', () => {
      game.log(game.describeLore('Welcome to {propertyName}, in {year}.'));
    });

    expect(player.pendingLore.key).toBe('propertyName');
    expect(game.submitLore(socket, 'propertyName', 'Blackwood Hall')).toBe(true);
    expect(player.pendingLore.key).toBe('year');
    expect(game.submitLore(socket, 'year', '1897')).toBe(true);
    expect(player.pendingLore).toBeNull();
    expect(game.actionLog[0]).toBe('Welcome to Blackwood Hall, in 1897.');
  });

  it('prompts for lore in a selected starting item and uses the submitted value', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    const [character] = player.characterOptions;
    player.itemOptions = [{
      id: 'key',
      name: 'House Key',
      description: 'An iron key cut for {propertyName}.',
      effect: 'door_key',
    }];

    game.chooseCharacter(socket, character.id, 'key');

    expect(player.pendingLore.key).toBe('propertyName');
    game.submitLore(socket, 'propertyName', 'Blackwood Hall');
    expect(game.createUpdate(player).me.items[0].description)
      .toBe('An iron key cut for Blackwood Hall.');
  });

  it('uses stat, key, map, and attack items and consumes their one-use effects', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    game.rooms['0,0'].doors = ['north'];
    player.stats.booyah = 3;
    player.items = [{ id: 'amulet', name: 'Ashen Amulet', effect: 'raise_booyah' }];
    game.useItem(player, 'amulet');
    expect(player.stats.booyah).toBe(4);
    expect(player.items).toHaveLength(0);

    player.items = [{ id: 'key', name: 'House Key', effect: 'door_key' }];
    const originalDoorCount = game.rooms['0,0'].doors.length;
    game.useItem(player, 'key');
    expect(game.rooms['0,0'].doors).toHaveLength(originalDoorCount + 1);

    player.items = [{ id: 'map', name: 'Hand-drawn Map', effect: 'extra_move' }];
    game.useItem(player, 'map');
    expect(player.extraMove).toBe(true);
    const movePlayer = jest.spyOn(game, 'movePlayer');
    game.actions.host = { type: 'move', direction: 'north' };
    game.resolveTurn();
    expect(movePlayer).toHaveBeenCalledTimes(2);

    player.pendingLore = null;
    player.pendingEvent = null;
    player.items = [{ id: 'blade', name: 'Weathered Knife', effect: 'attack_bonus' }];
    game.useItem(player, 'blade');
    expect(player.attackBonus).toBe(2);
  });

  it('keeps rare items out of starting kits and makes them available as rare finds', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    expect(game.players.host.itemOptions.every(item => item.rarity !== 'rare')).toBe(true);

    jest.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0);
    expect(game.randomItem().rarity).toBe('rare');
  });

  it('uses Heartglass to block exactly one incoming stat-damage effect', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.stats = { brains: 3, brawn: 3, booyah: 3 };
    player.items = [{ id: 'heartglass', name: 'Heartglass Reliquary', effect: 'ward' }];

    expect(game.useItem(player, 'heartglass')).toBe(true);
    game.applyDamage(player, 'brains', 1, 'a mirror curse');
    expect(player.stats.brains).toBe(3);
    expect(player.warded).toBe(false);

    game.applyDamage(player, 'brains', 1, 'a mirror curse');
    expect(player.stats.brains).toBe(2);
  });

  it('uses the named saint’s salt to banish the strongest monster in the room', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    game.lore.saintName = 'Aster';
    player.items = [{
      id: 'saint-salt',
      name: 'Saint {saintName}’s Salt',
      description: 'A sachet of silver-threaded salt.',
      effect: 'banish_monster',
    }];
    game.monsters = [
      new Monster('near-weak', { name: 'Hushling', stats: { brains: 2, brawn: 2, booyah: 5 } }, 0, 0),
      new Monster('near-strong', { name: 'Stag', stats: { brains: 2, brawn: 5, booyah: 3 } }, 0, 0),
      new Monster('far', { name: 'Bellwether', stats: { brains: 4, brawn: 3, booyah: 4 } }, 1, 0),
    ];

    expect(game.useItem(player, 'saint-salt')).toBe(true);
    expect(game.monsters.map(monster => monster.id)).toEqual(['near-weak', 'far']);
    expect(player.items).toHaveLength(0);
    expect(game.actionLog[0]).toContain('Saint Aster’s Salt');
  });

  it('keeps the saint’s salt if there is no monster in the player’s room', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    player.items = [{
      id: 'saint-salt',
      name: 'Saint {saintName}’s Salt',
      description: 'A sachet of silver-threaded salt.',
      effect: 'banish_monster',
    }];
    game.monsters.push(new Monster('far', {
      name: 'Bellwether',
      description: 'A distant bell rings.',
      stats: { brains: 4, brawn: 3, booyah: 4 },
    }, 1, 0));

    expect(game.useItem(player, 'saint-salt')).toBe(false);
    expect(player.items).toHaveLength(1);
    expect(game.monsters).toHaveLength(1);
  });

  it('uses Cinderheart to restore one point in each damaged stat, capped at six', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.stats = { brains: 5, brawn: 4, booyah: 6 };
    player.items = [{ id: 'cinderheart', name: 'Cinderheart', effect: 'restore_stats' }];

    expect(game.useItem(player, 'cinderheart')).toBe(true);
    expect(player.stats).toEqual({ brains: 6, brawn: 5, booyah: 6 });
    expect(player.items).toHaveLength(0);
  });

  it('lets a player use an item without queuing away their turn action', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socketFor('guest'), 'Guest');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.character = { id: 'host' };
    player.items = [{ id: 'blade', name: 'Weathered Knife', effect: 'attack_bonus' }];

    expect(game.useItem(player, 'blade')).toBe(true);
    expect(player.attackBonus).toBe(2);
    expect(game.queueAction(socket, { type: 'attack', targetId: 'target' })).toBe(true);
    expect(game.actions.host.type).toBe('attack');
  });

  it('can trigger a room event when a search finds no item', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    game.lore.ownerName = 'The Owner';
    jest.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValue(0);

    game.searchRoom(player);

    expect(game.rooms['0,0'].items).toHaveLength(0);
    expect(player.pendingEvent).not.toBeNull();
  });

  it('never discovers monsters while searching a room', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    game.lore.ownerName = 'The Owner';
    const roomDiscovery = jest.spyOn(game, 'randomRoomDiscovery');
    jest.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0).mockReturnValue(0);

    game.searchRoom(player);

    expect(roomDiscovery).not.toHaveBeenCalled();
    expect(game.monsters).toHaveLength(0);
    expect(player.pendingEvent).not.toBeNull();
  });

  it('can discover a monster when entering a new room', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    const monster = require('./data/monsters')[0];
    jest.spyOn(game, 'randomRoomDiscovery').mockReturnValue(monster);
    jest.spyOn(game, 'queueLoreText').mockImplementation((currentPlayer, text, continuation) => {
      if (continuation) continuation();
    });
    jest.spyOn(Math, 'random').mockReturnValueOnce(0.99).mockReturnValueOnce(0);

    game.movePlayer(player, 'east');

    expect(game.monsters).toHaveLength(1);
    expect(game.monsters[0].x).toBe(1);
    expect(game.monsters[0].y).toBe(0);
  });

  it('uses up a room search budget instead of generating fresh loot forever', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    jest.spyOn(Math, 'random').mockReturnValue(0.99);

    game.searchRoom(player);
    game.searchRoom(player);
    game.searchRoom(player);

    expect(game.rooms['0,0'].searchesRemaining).toBe(0);
    expect(game.rooms['0,0'].items).toHaveLength(0);
    expect(game.actionLog[0]).toContain('already turned over every stone');
  });

  it('lets players recover Brawn by resting in the Warming Room up to their start value', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.character = { id: 'explorer', brawn: 4 };
    player.stats = { brains: 3, brawn: 2, booyah: 3 };
    player.roomX = 0;
    player.roomY = 0;

    expect(game.queueAction(socket, { type: 'rest' })).toBe(true);
    expect(player.stats.brawn).toBe(2);

    const warmingRoom = require('./data/rooms').find(room => room.brawnRest);
    game.rooms['0,0'] = new Room(warmingRoom, 0, 0);
    expect(game.createUpdate(player).rooms[0].brawnRest).toBe(true);
    expect(game.queueAction(socket, { type: 'rest' })).toBe(true);
    expect(player.stats.brawn).toBe(3);
    expect(game.queueAction(socket, { type: 'rest' })).toBe(true);
    expect(player.stats.brawn).toBe(4);
    expect(game.queueAction(socket, { type: 'rest' })).toBe(true);
    expect(player.stats.brawn).toBe(4);
  });

  it('places a discovered monster in its room instead of opening an event check', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    const monsters = require('./data/monsters');
    jest.spyOn(Math, 'random').mockReturnValue(0.99);
    const discovery = game.randomRoomDiscovery();

    expect(discovery).toEqual(monsters[monsters.length - 1]);
    game.revealEncounter(player, game.rooms['0,0'], discovery);

    expect(game.monsters).toHaveLength(1);
    expect(game.monsters[0].x).toBe(0);
    expect(game.monsters[0].y).toBe(0);
    expect(player.pendingEvent).toBeNull();
    expect(game.createUpdate(player).rooms[0].monsters).toHaveLength(1);
    expect(game.createUpdate(player).rooms[0].monsters[0].kind).toBe(discovery.id);
  });

  it('moves a monster through connected rooms to pursue and attack a player', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    game.rooms['0,0'].doors = ['east'];
    game.rooms['1,0'] = new Room({
      id: 'hall',
      name: 'Hall',
      description: '',
      doors: ['west'],
    }, 1, 0);
    game.haunt = {
      id: 'haunt-1',
      type: 'house_remembers',
      name: 'The House Remembers',
      startRound: 0,
      memoryRooms: ['0,0', '1,0'],
      visitedRooms: [],
      roundsToRemember: 12,
    };
    game.monsters.push(new Monster('stalker-1', {
      name: 'The Stag',
      description: 'A porcelain predator.',
      stats: { brains: 2, brawn: 4, booyah: 3 },
      attackFlavor: 'gored you',
    }, 1, 0));

    game.resolveTurn();

    expect(game.monsters[0].x).toBe(0);
    expect(game.monsters[0].y).toBe(0);

    jest.spyOn(Math, 'random').mockReturnValue(0);
    game.resolveTurn();

    expect(player.stats.brawn).toBe(0);
    expect(player.ghost).toBe(true);
  });

  it('rewards every player who helped defeat a monster', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    const teammate = socketFor('teammate');
    game.addPlayer(socket, 'Host');
    game.addPlayer(teammate, 'Teammate');
    game.start();
    const player = game.players.host;
    const teammatePlayer = game.players.teammate;
    player.stats = { brains: 3, brawn: 6, booyah: 3 };
    player.roomX = 0;
    player.roomY = 0;
    teammatePlayer.stats = { brains: 3, brawn: 6, booyah: 3 };
    teammatePlayer.roomX = 0;
    teammatePlayer.roomY = 0;
    game.lore.familySurname = 'House';
    game.monsters.push(new Monster('stalker-1', {
      name: 'The Hushling',
      description: 'A curtain creature.',
      stats: { brains: 2, brawn: 1, booyah: 5 },
      attackFlavor: 'smothered you',
    }, 0, 0));
    game.actions.host = { type: 'attack', targetId: 'stalker-1' };
    game.actions.teammate = { type: 'attack', targetId: 'stalker-1' };
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.resolveTurn();

    expect(game.monsters).toHaveLength(0);
    expect(player.items).toHaveLength(1);
    expect(teammatePlayer.items).toHaveLength(1);
    expect(game.actionLog.some(message => message.includes('crumpled into dust'))).toBe(true);
    expect(game.actionLog.filter(message => message.includes('for helping defeat'))).toHaveLength(2);
  });

  it('does not let a defeated monster finish its queued attack', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    const player = game.players.host;
    player.stats = { brains: 3, brawn: 1, booyah: 3 };
    player.roomX = 0;
    player.roomY = 0;
    player.attackBonus = 6;
    game.monsters.push(new Monster('stalker-1', {
      name: 'The Stag',
      description: 'A porcelain predator.',
      stats: { brains: 2, brawn: 1, booyah: 3 },
      attackFlavor: 'gored you',
    }, 0, 0));
    game.actions.host = { type: 'attack', targetId: 'stalker-1' };
    jest.spyOn(Math, 'random')
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.99)
      .mockReturnValueOnce(0);

    game.resolveTurn();

    expect(game.monsters).toHaveLength(0);
    expect(player.stats.brawn).toBe(1);
    expect(player.ghost).toBe(false);
  });

  it('prevents monster attacks from damaging players in the saint’s sanctuary', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    const player = game.players.host;
    const sanctuary = require('./data/rooms').find(room => room.monsterSafe);
    game.rooms['0,0'] = new Room(sanctuary, 0, 0);
    player.roomX = 0;
    player.roomY = 0;
    player.stats = { brains: 3, brawn: 3, booyah: 3 };
    player.warded = true;
    game.monsters.push(new Monster('stalker-1', {
      name: 'The Stag',
      description: 'A porcelain predator.',
      stats: { brains: 2, brawn: 6, booyah: 3 },
      attackFlavor: 'gored you',
    }, 0, 0));
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.resolveTurn();

    expect(player.stats.brawn).toBe(3);
    expect(player.warded).toBe(true);
    expect(game.createUpdate(player).rooms.find(room => room.monsterSafe)).toBeDefined();
  });

  it('prompts for the saint’s name in the sanctuary and uses it for the warding salt', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    const roomDefinitions = require('./data/rooms');
    const sanctuary = roomDefinitions.find(room => room.id === 'saint-orra-sanctuary');
    player.roomX = 0;
    player.roomY = 0;
    game.rooms['0,0'].doors = ['east'];
    jest.spyOn(Math, 'random')
      .mockReturnValueOnce((roomDefinitions.indexOf(sanctuary) + 0.5) / roomDefinitions.length)
      .mockReturnValue(0.99);

    game.movePlayer(player, 'east');

    expect(player.pendingLore.key).toBe('saintName');
    expect(game.submitLore(socket, 'saintName', 'Orra')).toBe(true);
    const discoveredSanctuary = game.createUpdate(player).rooms
      .find(room => room.id === sanctuary.id);
    expect(discoveredSanctuary.name).toBe('Saint Orra’s Sanctuary');
    expect(discoveredSanctuary.description).toContain('Saint Orra as its guardian');

    player.items = [{ ...require('./data/items').find(item => item.id === 'saint-salt') }];
    expect(game.createUpdate(player).me.items[0].name).toBe('Saint Orra’s Salt');

    game.monsters.push(new Monster('sanctuary-monster', {
      name: 'The Stag',
      stats: { brains: 2, brawn: 4, booyah: 3 },
    }, 1, 0));
    expect(game.useItem(player, 'saint-salt')).toBe(true);
    expect(game.actionLog[0]).toContain('Saint Orra’s Salt');
  });

  it('lets a skittish monster retreat after being attacked', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    const player = game.players.host;
    player.stats = { brains: 3, brawn: 6, booyah: 3 };
    player.roomX = 0;
    player.roomY = 0;
    game.rooms['0,0'].doors = ['east'];
    game.rooms['1,0'] = new Room({
      id: 'hall',
      name: 'Hall',
      description: '',
      doors: ['west'],
    }, 1, 0);
    game.monsters.push(new Monster('hushling-1', {
      name: 'The Hushling',
      description: 'A curtain creature.',
      stats: { brains: 2, brawn: 3, booyah: 5 },
      attackFlavor: 'smothered you',
      behavior: 'skittish',
    }, 0, 0));
    game.actions.host = { type: 'attack', targetId: 'hushling-1' };
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.resolveTurn();

    const monster = game.monsters[0];
    expect(monster.stats.brawn).toBe(2);
    expect(monster.x).toBe(1);
    expect(monster.y).toBe(0);
  });

  it('resolves an attack before a target carrying out their move action', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('attacker'), 'Attacker');
    game.addPlayer(socketFor('mover'), 'Mover');
    game.start();
    const attacker = game.players.attacker;
    const mover = game.players.mover;
    attacker.roomX = 0;
    attacker.roomY = 0;
    attacker.stats = { brains: 3, brawn: 6, booyah: 3 };
    mover.roomX = 0;
    mover.roomY = 0;
    mover.stats = { brains: 3, brawn: 3, booyah: 3 };
    game.rooms['0,0'].doors = ['east'];
    game.rooms['1,0'] = new Room({
      id: 'hall',
      name: 'Hall',
      description: '',
      doors: ['west'],
    }, 1, 0);
    game.actions.attacker = { type: 'attack', targetId: 'mover' };
    game.actions.mover = { type: 'move', direction: 'east' };
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.resolveTurn();

    expect(mover.stats.brawn).toBe(2);
    expect(mover.roomX).toBe(1);
    expect(mover.roomY).toBe(0);
  });

  it('lets a player move after a monster attacks them', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('mover'), 'Mover');
    game.start();
    const mover = game.players.mover;
    mover.roomX = 0;
    mover.roomY = 0;
    mover.stats = { brains: 3, brawn: 3, booyah: 3 };
    game.rooms['0,0'].doors = ['east'];
    game.rooms['1,0'] = new Room({
      id: 'hall',
      name: 'Hall',
      description: '',
      doors: ['west'],
    }, 1, 0);
    game.monsters.push(new Monster('stalker-1', {
      name: 'The Stag',
      description: 'A porcelain predator.',
      stats: { brains: 2, brawn: 4, booyah: 3 },
      attackFlavor: 'gored you',
    }, 0, 0));
    game.actions.mover = { type: 'move', direction: 'east' };
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.resolveTurn();

    expect(mover.stats.brawn).toBe(2);
    expect(mover.roomX).toBe(1);
    expect(mover.roomY).toBe(0);
  });

  it('does not start a Haunt before ten rooms are discovered', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    for (let x = 1; x < 9; x += 1) {
      game.rooms[`${x},0`] = new Room({
        id: `room-${x}`,
        name: `Room ${x}`,
        description: '',
        doors: [],
        lore: null,
      }, x, 0);
    }
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.checkHauntStart();
    expect(game.haunt).toBeNull();

    game.rooms['9,0'] = new Room({
      id: 'room-9',
      name: 'Room 9',
      description: '',
      doors: [],
      lore: null,
    }, 9, 0);
    game.checkHauntStart();
    expect(game.haunt).not.toBeNull();
  });

  it('cycles through every multiplayer Haunt before repeating one', () => {
    const game = new Game('Test House', 'host');
    const host = socketFor('host');
    game.addPlayer(host, 'Host');
    game.addPlayer(socketFor('guest'), 'Guest');
    game.start();
    jest.spyOn(Math, 'random').mockReturnValue(0);

    const startedHaunts = [];
    for (let index = 0; index < 4; index += 1) {
      for (let x = 1; x < 10; x += 1) {
        game.rooms[`${x},0`] = new Room({
          id: `room-${x}`,
          name: `Room ${x}`,
          description: '',
          doors: [],
        }, x, 0);
      }
      game.checkHauntStart();
      startedHaunts.push(game.haunt.type);
      if (index < 3) {
        game.gameOver = { id: `end-${index}` };
        expect(game.startNewGame(host)).toBe(true);
      }
    }

    expect(new Set(startedHaunts)).toEqual(new Set([
      'betrayal',
      'toxic',
      'hollow_guest',
      'house_remembers',
    ]));
  });

  it('makes the solo Toxic Haunt a cure quest instead of an instant win', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    for (let x = 1; x < 10; x += 1) {
      game.rooms[`${x},0`] = new Room({
        id: `room-${x}`,
        name: `Room ${x}`,
        description: '',
        doors: [],
      }, x, 0);
    }
    game.hauntDeck = ['toxic'];
    game.hauntDeckMode = 'toxic|house_remembers';
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.checkHauntStart();
    game.checkHauntEnd();

    expect(game.haunt.type).toBe('toxic');
    expect(game.gameOver).toBeNull();
    expect(game.createUpdate(game.players.host).haunt.roleDescription)
      .toContain('use it on yourself within 6 rounds');

    game.players.host.items = [{
      id: 'cure',
      name: 'Experimental Cure',
      effect: 'cure',
    }];
    expect(game.useItem(game.players.host, 'cure')).toBe(true);
    game.checkHauntEnd();

    expect(game.players.host.infected).toBe(false);
    expect(game.gameOver.title).toBe('The house is cured');
  });

  it('restarts a finished game for the host with the same players', () => {
    const game = new Game('Test House', 'host');
    const host = socketFor('host');
    const guest = socketFor('guest');
    game.addPlayer(host, 'Host');
    game.addPlayer(guest, 'Guest');
    game.start();
    game.gameOver = { id: 'finished' };

    expect(game.startNewGame(guest)).toBe(false);
    expect(game.startNewGame(host)).toBe(true);
    expect(game.started).toBe(true);
    expect(game.gameOver).toBeNull();
    expect(Object.keys(game.players)).toEqual(['host', 'guest']);
    expect(game.players.host.character).toBeNull();
    expect(game.gameNumber).toBe(1);
  });

  it('creates a game-end summary when only one team remains', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    game.haunt = { id: 'haunt-1', type: 'betrayal', name: 'They Not Like Us' };
    game.players.host.team = 0;
    game.round = 4;

    game.checkHauntEnd();

    expect(game.gameOver.title).toBe('Team 1 wins');
    expect(game.gameOver.summary).toContain('eliminated the opposing team');
    expect(game.gameOver.rounds).toBe(4);
  });

  it('weaves every player-authored lore entry into the endgame summary', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    require('./data/lore').forEach((entry, index) => {
      game.lore[entry.key] = `Lore${index}`;
    });
    game.haunt = { id: 'haunt-1', type: 'betrayal', name: 'They Not Like Us' };
    game.players.host.team = 0;

    game.checkHauntEnd();

    require('./data/lore').forEach(entry => {
      expect(game.gameOver.summary).toContain(game.lore[entry.key]);
    });
    expect(game.gameOver.summary).not.toContain('________');
  });

  it('lets survivors win the Hollow Guest Haunt by reaching the marked exit', () => {
    const game = new Game('Test House', 'host');
    const guest = socketFor('guest');
    const survivor = socketFor('survivor');
    game.addPlayer(guest, 'Guest');
    game.addPlayer(survivor, 'Survivor');
    game.start();
    game.rooms['1,0'] = new Room({
      id: 'exit',
      name: 'Exit Hall',
      description: '',
      doors: ['west'],
    }, 1, 0);
    game.players.survivor.roomX = 1;
    game.players.survivor.roomY = 0;
    game.haunt = {
      id: 'guest-haunt',
      type: 'hollow_guest',
      name: 'The Hollow Guest',
      guestId: 'guest',
      exitRoom: '1,0',
      exitRoomName: 'Exit Hall',
      startRound: 0,
      roundsToEscape: 6,
    };

    const update = game.createUpdate(game.players.survivor);
    game.checkHauntEnd();

    expect(update.haunt.guestId).toBeUndefined();
    expect(update.haunt.roleDescription).toContain('Escape to Exit Hall');
    expect(game.gameOver.title).toBe('The guests escaped');
  });

  it('gives the Hollow Guest Haunt enough rounds to reach its farthest exit', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.addPlayer(socketFor('survivor'), 'Survivor');
    game.start();
    addLinearRooms(game, 14);
    game.players.host.roomX = 0;
    game.players.host.roomY = 0;
    game.players.survivor.roomX = 1;
    game.players.survivor.roomY = 0;
    game.hauntDeck = ['hollow_guest'];
    game.hauntDeckMode = 'betrayal|toxic|hollow_guest|house_remembers';
    jest.spyOn(Math, 'random')
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.99);

    game.checkHauntStart();

    expect(game.haunt.exitRoom).toBe('14,0');
    expect(game.haunt.roundsToEscape).toBeGreaterThanOrEqual(14);
    expect(game.haunt.description).toContain('The marked room is the only door');
    expect(game.createUpdate(game.players.survivor).haunt.roleDescription)
      .toContain('within 14 rounds');
  });

  it('ends The House Remembers after the players revisit every memory room', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    game.rooms['1,0'] = new Room({
      id: 'memory',
      name: 'Memory Room',
      description: '',
      doors: ['west'],
    }, 1, 0);
    game.haunt = {
      id: 'memory-haunt',
      type: 'house_remembers',
      name: 'The House Remembers',
      startRound: 0,
      memoryRooms: ['0,0', '1,0'],
      visitedRooms: [],
      roundsToRemember: 12,
    };

    game.movePlayer(player, 'east');
    game.movePlayer(player, 'west');
    game.checkHauntEnd();

    expect(game.haunt.visitedRooms).toHaveLength(2);
    expect(game.gameOver.title).toBe('The story is complete');
  });

  it('gives The House Remembers at least twelve full rounds regardless of player count', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.addPlayer(socketFor('guest'), 'Guest');
    game.start();
    ['1,0', '2,0'].forEach((key, index) => {
      const x = index + 1;
      game.rooms[key] = new Room({
        id: `memory-${x}`,
        name: `Memory Room ${x}`,
        description: '',
        doors: [],
      }, x, 0);
    });
    game.haunt = {
      id: 'memory-haunt',
      type: 'house_remembers',
      name: 'The House Remembers',
      startRound: game.round,
      memoryRooms: ['0,0', '1,0', '2,0'],
      visitedRooms: [],
      roundsToRemember: 12,
    };

    expect(game.createUpdate(game.players.host).haunt.roleDescription)
      .toContain('12 rounds remain');
    for (let round = 0; round < 11; round += 1) game.resolveTurn();

    expect(game.round).toBe(11);
    expect(game.gameOver).toBeNull();
    game.resolveTurn();

    expect(game.round).toBe(12);
    expect(game.gameOver.title).toBe('The house swallows the story');
  });

  it('extends The House Remembers for a long route between its memory-rooms', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    addLinearRooms(game, 14, {
      12: { id: 'infirmary', name: 'Infirmary' },
      13: { id: 'sealed-study', name: 'Sealed Study' },
      14: { id: 'nursery', name: 'Nursery' },
    });
    game.players.host.roomX = 0;
    game.players.host.roomY = 0;
    game.storyChoices.medicalTruth = 'exposed';
    game.storyChoices.childPromise = 'kept';
    game.hauntDeck = ['house_remembers'];
    game.hauntDeckMode = 'toxic|house_remembers';
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.checkHauntStart();

    expect(game.haunt.memoryRooms).toEqual(['12,0', '13,0', '14,0']);
    expect(game.haunt.roundsToRemember).toBeGreaterThanOrEqual(15);
    expect(game.haunt.description).toContain('within 15 rounds');
  });

  it('uses a Cure on a successful attack against an infected player', () => {
    const game = new Game('Test House', 'host');
    const attacker = socketFor('attacker');
    const target = socketFor('target');
    game.addPlayer(attacker, 'Attacker');
    game.addPlayer(target, 'Target');
    game.start();
    game.players.attacker.stats.brawn = 6;
    game.players.attacker.roomX = 0;
    game.players.attacker.roomY = 0;
    game.players.attacker.items = [{ id: 'cure', name: 'Cure', effect: 'cure' }];
    game.players.target.infected = true;
    game.players.target.roomX = 0;
    game.players.target.roomY = 0;
    game.actions.attacker = { type: 'attack', targetId: 'target' };
    jest.spyOn(Math, 'random').mockReturnValue(0);

    game.resolveTurn();

    expect(game.players.target.infected).toBe(false);
    expect(game.players.attacker.items).toHaveLength(0);
  });

  it('offers a safe event choice that avoids the check and its risks', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.stats.booyah = 3;
    player.pendingEvent = {
      id: 'portrait',
      title: 'The Wrong Portrait',
      stat: 'booyah',
      difficulty: 7,
      success: { type: 'stat', stat: 'booyah', amount: 1 },
      failure: { type: 'damage', stat: 'booyah', amount: 1 },
    };

    expect(game.chooseEvent(socket, 'unknown')).toBe(false);
    expect(player.pendingEvent).not.toBeNull();
    expect(game.chooseEvent(socket, 'leave')).toBe(true);
    expect(player.pendingEvent).toBeNull();
    expect(player.stats.booyah).toBe(3);
  });

  it('resolves a risky event choice and applies its reward', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.stats.booyah = 3;
    player.pendingEvent = {
      id: 'portrait',
      title: 'The Wrong Portrait',
      stat: 'booyah',
      difficulty: 7,
      success: { type: 'stat', stat: 'booyah', amount: 1 },
      failure: { type: 'damage', stat: 'booyah', amount: 1 },
    };
    jest.spyOn(Math, 'random').mockReturnValue(0.99);

    expect(game.chooseEvent(socket, 'risk')).toBe(true);
    expect(player.stats.booyah).toBe(4);
    expect(player.pendingEvent).toBeNull();
  });

  it('gives low-stat players a fair chance at common event rewards', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.stats.booyah = 1;
    player.pendingEvent = require('./data/events').find(
      event => event.id === 'portrait',
    );
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    expect(game.chooseEvent(socket, 'risk')).toBe(true);
    expect(player.stats.booyah).toBe(2);
  });

  it('offers distinct event actions and lets a successful check open a passage', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    player.stats.brains = 3;
    game.rooms['0,0'].doors = ['north'];
    player.pendingEvent = require('./data/events').find(
      event => event.id === 'shifting-wall',
    );

    const choices = game.createUpdate(player).pendingEvent.choices;
    expect(choices.map(choice => choice.id)).toEqual(['trace-plan', 'break-through']);
    expect(choices[0].detail).toContain('Need 6 or higher.');
    jest.spyOn(Math, 'random').mockReturnValue(0.5);

    expect(game.chooseEvent(socket, 'trace-plan')).toBe(true);
    expect(game.rooms['0,0'].doors).toHaveLength(2);
    expect(player.pendingEvent).toBeNull();
  });

  it('lets event choices give protection or summon a monster into the room', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    player.pendingEvent = require('./data/events').find(
      event => event.id === 'empty-place',
    );

    expect(game.chooseEvent(socket, 'take-seat')).toBe(true);
    expect(player.warded).toBe(true);

    player.pendingEvent = require('./data/events').find(
      event => event.id === 'empty-place',
    );
    expect(game.chooseEvent(socket, 'take-seat')).toBe(true);
    expect(player.extraMove).toBe(true);

    player.stats.booyah = 1;
    player.pendingEvent = require('./data/events').find(
      event => event.id === 'uninvited-chorus',
    );
    jest.spyOn(Math, 'random').mockReturnValue(0);

    expect(game.chooseEvent(socket, 'conduct-choir')).toBe(true);
    expect(game.monsters).toHaveLength(1);
    expect(game.monsters[0].x).toBe(player.roomX);
    expect(game.monsters[0].y).toBe(player.roomY);
  });

  it('lets players author a confidant bond that the house remembers', () => {
    const game = new Game('Test House', 'host');
    const host = socketFor('host');
    const guest = socketFor('guest');
    game.addPlayer(host, 'Host');
    game.addPlayer(guest, 'Guest');
    game.start();
    game.lore.secretWitness = 'Mara';
    const player = game.players.host;
    player.roomX = 0;
    player.roomY = 0;
    player.pendingEvent = require('./data/events').find(event => event.id === 'confidant');

    const choices = game.createUpdate(player).pendingEvent.choices;
    expect(choices.map(choice => choice.id)).toContain('share-secret:guest');
    expect(game.chooseEvent(host, 'share-secret:guest')).toBe(true);

    expect(game.storyChoices.confidant).toBe('shared');
    expect(game.storyLocations.confidant).toBe('0,0');
    expect(game.storyBonds).toEqual([
      { firstId: 'host', secondId: 'guest', kind: 'confidant' },
    ]);
    expect(player.warded).toBe(true);
    expect(game.players.guest.warded).toBe(true);
    expect(game.storyHistory[0]).toContain('Host trusted Guest');
    expect(game.createUpdate(player).mainStatus).toContain('The house remembers');
  });

  it('uses player-authored lore in promise choices and their item reward', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    const player = game.players.host;
    player.pendingEvent = require('./data/events').find(event => event.id === 'childs-promise');

    expect(game.chooseEvent(socket, 'keep-promise')).toBe(true);
    expect(player.pendingLore.key).toBe('familyMember');
    game.submitLore(socket, 'familyMember', 'June');
    expect(player.pendingLore.key).toBe('promiseWords');
    game.submitLore(socket, 'promiseWords', 'leave the lantern lit');
    expect(player.pendingLore.key).toBe('childKeepsake');
    game.submitLore(socket, 'childKeepsake', 'a paper moon');

    expect(game.storyHistory[0]).toContain('June');
    expect(game.storyHistory[0]).toContain('leave the lantern lit');
    expect(game.createUpdate(player).me.items[0].description).toContain('a paper moon');
  });

  it('changes a discovered room description after a player-authored choice', () => {
    const game = new Game('Test House', 'host');
    game.storyChoices.medicalTruth = 'exposed';
    game.lore.familySecret = 'they hid the cure';
    const infirmary = new Room(
      require('./data/rooms').find(room => room.id === 'infirmary'),
      1,
      0,
    );

    expect(game.describeLore(game.roomDescription(infirmary)))
      .toContain('The confession you read aloud has appeared');
    expect(game.describeLore(game.roomDescription(infirmary)))
      .toContain('they hid the cure');
  });

  it('builds House Remembers around story-linked rooms', () => {
    const game = new Game('Test House', 'host');
    game.addPlayer(socketFor('host'), 'Host');
    game.start();
    game.storyChoices.medicalTruth = 'exposed';
    game.storyChoices.childPromise = 'kept';
    game.storyLocations.medicalTruth = '1,0';
    game.storyLocations.childPromise = '0,1';
    game.rooms['1,0'] = new Room(
      require('./data/rooms').find(room => room.id === 'infirmary'),
      1,
      0,
    );
    game.rooms['0,1'] = new Room(
      require('./data/rooms').find(room => room.id === 'nursery'),
      0,
      1,
    );
    game.rooms['-1,0'] = new Room(
      require('./data/rooms').find(room => room.id === 'sealed-study'),
      -1,
      0,
    );
    game.rooms['0,-1'] = new Room(
      require('./data/rooms').find(room => room.id === 'witness-room'),
      0,
      -1,
    );
    game.storyBonds.push({ firstId: 'host', secondId: 'someone', kind: 'confidant' });
    game.hauntDeck = ['house_remembers'];
    game.hauntDeckMode = 'toxic|house_remembers';
    for (let x = 2; x < 9; x += 1) {
      game.rooms[`${x},0`] = new Room({
        id: `empty-${x}`,
        name: `Empty ${x}`,
        description: '',
        doors: [],
      }, x, 0);
    }
    jest.spyOn(Math, 'random')
      .mockReturnValueOnce(0.05)
      .mockReturnValue(0.75);

    game.checkHauntStart();

    expect(game.haunt.type).toBe('house_remembers');
    expect(game.haunt.memoryRooms).toHaveLength(3);
    expect(game.haunt.memoryRooms).toEqual(expect.arrayContaining(['1,0', '0,1']));
    expect(game.haunt.description).toContain('confession you exposed');
  });

  it('shows the target number for event ability checks', () => {
    const game = new Game('Test House', 'host');
    const socket = socketFor('host');
    game.addPlayer(socket, 'Host');
    game.start();
    game.players.host.pendingEvent = {
      id: 'portrait',
      title: 'The Wrong Portrait',
      description: 'The portrait stares.',
      stat: 'booyah',
      difficulty: 7,
      riskyChoice: 'Answer the portrait',
      success: { type: 'stat', stat: 'booyah', amount: 1 },
      failure: { type: 'damage', stat: 'booyah', amount: 1 },
    };

    const riskChoice = game.createUpdate(game.players.host).pendingEvent.choices
      .find(choice => choice.id === 'risk');

    expect(riskChoice.detail).toContain('Roll 1d6 + Booyah. Need 7 or higher.');
  });

  it('creates a room and moves a player through an open door', () => {
    const game = new Game('Test House', 'house');
    const socket = socketFor('player-1');
    game.addPlayer(socket, 'Ada');
    game.start();
    const player = game.players['player-1'];
    const [character] = game.players['player-1'].characterOptions;
    const [item] = game.players['player-1'].itemOptions;
    game.chooseCharacter(socket, character.id, item.id);
    player.stats = { brains: 3, brawn: 3, booyah: 3 };
    game.rooms['0,0'].doors = ['north'];

    game.movePlayer(player, 'north');

    expect(player.roomX).toBe(0);
    expect(player.roomY).toBe(-1);
    expect(game.rooms['0,-1']).toBeDefined();
  });

  it('queues simultaneous actions and resolves with no action on timeout', () => {
    const game = new Game('Test House', 'house');
    const socket = socketFor('player-1');
    game.addPlayer(socket, 'Ada');
    game.start();
    const [character] = game.players['player-1'].characterOptions;
    const [item] = game.players['player-1'].itemOptions;
    game.chooseCharacter(socket, character.id, item.id);
    while (game.players['player-1'].pendingLore) {
      const { key } = game.players['player-1'].pendingLore;
      game.submitLore(socket, key, `Test ${key}`);
    }

    expect(game.queueAction(socket, { type: 'search' })).toBe(true);
    expect(game.actions).toEqual({});
  });

  it('prevents ghosting before the Haunt and allows it after the Haunt begins', () => {
    const game = new Game('Test House', 'house');
    const socket = socketFor('player-1');
    game.addPlayer(socket, 'Ada');
    game.start();
    const player = game.players['player-1'];
    player.stats = { brains: 2, brawn: 1, booyah: 2 };

    game.applyDamage(player, 'brawn', 1);

    expect(player.stats.brawn).toBe(1);
    expect(player.ghost).toBe(false);

    game.haunt = { id: 'haunt-1', type: 'test' };
    game.applyDamage(player, 'brawn', 1);

    expect(player.ghost).toBe(true);
    expect(player.items).toEqual([]);
    expect(player.stats).toEqual({ brains: 0, brawn: 0, booyah: 0 });
  });
});
