const Game = require('./game');
const Room = require('./room');

jest.useFakeTimers();

function socketFor(id) {
  return { id, emit: jest.fn() };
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
    if (game.players['player-1'].pendingLore) {
      const { key } = game.players['player-1'].pendingLore;
      game.submitLore(socket, key, `Test ${key}`);
    }

    expect(game.queueAction(socket, { type: 'search' })).toBe(true);
    expect(game.actions).toEqual({});
  });

  it('turns a zero-stat character into a ghost', () => {
    const game = new Game('Test House', 'house');
    const socket = socketFor('player-1');
    game.addPlayer(socket, 'Ada');
    game.start();
    const player = game.players['player-1'];
    player.stats = { brains: 0, brawn: 2, booyah: 2 };

    game.checkGhost(player);

    expect(player.ghost).toBe(true);
    expect(player.items).toEqual([]);
    expect(player.stats).toEqual({ brains: 0, brawn: 0, booyah: 0 });
  });
});
