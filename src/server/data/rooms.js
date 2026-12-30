module.exports = [
  { id: 'gallery', name: 'Portrait Gallery', description: 'Every portrait has {ownerName}\'s face, though the oldest one is scratched away.', doors: ['north', 'east', 'south', 'west'], lore: 'ownerName' },
  { id: 'library', name: 'Dustbound Library', description: 'The estate ledgers name {propertyName} and record the family\'s sudden disappearance.', doors: ['north', 'east', 'south'], lore: 'propertyName' },
  { id: 'kitchen', name: 'Cold Kitchen', description: 'A physician’s notes blame the family’s decline on {diseaseName}; the kettle still boils without a flame.', doors: ['north', 'east', 'west'], lore: 'diseaseName' },
  { id: 'nursery', name: 'Abandoned Nursery', description: 'A child\'s toy is engraved with {familyMember}, then crossed out in a trembling hand.', doors: ['east', 'south', 'west'], lore: 'familyMember' },
  { id: 'chapel', name: 'Family Chapel', description: 'A prayer asks for {ownerName} to forgive the desperate experiments performed here.', doors: ['north', 'south', 'west'], lore: 'ownerName' },
  { id: 'ballroom', name: 'Moonlit Ballroom', description: 'An unseen orchestra repeats the waltz played on the night the family vanished.', doors: ['north', 'east', 'west'], lore: null },
  { id: 'attic', name: 'The Crowded Attic', description: 'A trunk holds {familyMember}\'s letters, all dated after the child disappeared.', doors: ['north', 'east', 'south'], lore: 'familyMember' },
  { id: 'cellar', name: 'Flooded Cellar', description: 'The water carries soil from {countryName} and the bitter smell of the old laboratory.', doors: ['north', 'east', 'south'], lore: 'countryName' },
  { id: 'conservatory', name: 'Glass Conservatory', description: 'The family’s medicinal plants have withered into the shape of a warning.', doors: ['north', 'south', 'west'], lore: null },
  { id: 'observatory', name: 'Rotunda Observatory', description: 'The brass telescope is fixed on {year}, the year every family record stops.', doors: ['north', 'east', 'south'], lore: 'year' },
  { id: 'bedroom', name: 'Locked Bedroom', description: 'The bed is untouched. A diary says {ownerName} never slept here again.', doors: ['north', 'south', 'west'], lore: 'ownerName' },
  { id: 'dungeon', name: 'Stone Laboratory', description: 'Deep claw marks surround a name: {monsterName}, the result of the final experiment.', doors: ['north', 'east', 'west'], lore: 'monsterName' },
];
