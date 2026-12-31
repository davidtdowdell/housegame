class Monster {
  constructor(id, definition, x, y) {
    this.id = id;
    this.kind = definition.id;
    this.name = definition.name;
    this.description = definition.description;
    this.stats = { ...definition.stats };
    this.attackFlavor = definition.attackFlavor;
    this.behavior = definition.behavior;
    this.contributors = new Set();
    this.x = x;
    this.y = y;
    this.isMonster = true;
  }

  serialize() {
    return {
      id: this.id,
      kind: this.kind,
      name: this.name,
      description: this.description,
      stats: this.stats,
      attackFlavor: this.attackFlavor,
      x: this.x,
      y: this.y,
    };
  }
}

module.exports = Monster;
