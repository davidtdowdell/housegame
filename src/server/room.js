class Room {
  constructor(definition, x, y) {
    this.id = definition.id;
    this.name = definition.name;
    this.description = definition.description;
    this.doors = [...definition.doors];
    this.lore = definition.lore;
    this.x = x;
    this.y = y;
    this.items = [];
    this.explored = true;
  }

  serialize() {
    return {
      id: this.id,
      name: this.name,
      description: this.description,
      doors: this.doors,
      lore: this.lore,
      x: this.x,
      y: this.y,
      items: this.items.map(item => ({
        id: item.id,
        name: item.name,
        description: item.description,
      })),
    };
  }
}

module.exports = Room;
