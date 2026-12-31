class Room {
  constructor(definition, x, y) {
    this.id = definition.id;
    this.name = definition.name;
    this.description = definition.description;
    this.storyVariants = definition.storyVariants || [];
    this.doors = [...definition.doors];
    this.lore = definition.lore;
    this.monsterSafe = Boolean(definition.monsterSafe);
    this.brawnRest = Boolean(definition.brawnRest);
    this.x = x;
    this.y = y;
    this.items = [];
    this.searchesRemaining = definition.searches === undefined ? 2 : definition.searches;
    this.searchesMade = 0;
    this.explored = true;
  }

  serialize() {
    return {
      id: this.id,
      name: this.name,
      description: this.description,
      doors: this.doors,
      lore: this.lore,
      monsterSafe: this.monsterSafe,
      brawnRest: this.brawnRest,
      x: this.x,
      y: this.y,
      searchesRemaining: this.searchesRemaining,
      items: this.items.map(item => ({
        id: item.id,
        name: item.name,
        description: item.description,
      })),
    };
  }
}

module.exports = Room;
