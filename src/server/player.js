class Player {
  constructor(id, username, x = 40, y = 40) {
    this.id = id;
    this.x = x;
    this.y = y;
    this.direction = Math.random() * 2 * Math.PI;
    this.username = username;
    this.score = 0;
    this.character = null;
    this.stats = { brains: 1, brawn: 1, booyah: 1 };
    this.items = [];
    this.roomX = 0;
    this.roomY = 0;
    this.ghost = false;
    this.infected = false;
    this.team = null;
    this.pendingLore = null;
    this.loreQueue = [];
    this.pendingEvent = null;
    this.extraMove = false;
    this.attackBonus = 0;
    this.warded = false;
  }

  setDirection(direction) {
    this.direction = direction;
  }
}

module.exports = Player;
