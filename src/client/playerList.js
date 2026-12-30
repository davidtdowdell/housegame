import escape from 'lodash/escape';

const waitForPlayersMenu = document.getElementById('wait-for-players-menu');
const chooseGameToJoinMenu = document.getElementById('choose-game-to-join-menu');

export function listPlayers(data) {
  const container = document.getElementById('player-list');
  container.innerHTML = '';
  Object.values(data).forEach(name => {
    const row = document.createElement('div');
    row.textContent = escape(name.slice(0, 30)) || 'Anonymous';
    container.appendChild(row);
  });
}

export function listGames(data, joinGame) {
  const body = document.getElementById('game-list-body');
  body.innerHTML = '';
  data.forEach(game => {
    const row = document.createElement('tr');
    row.innerHTML = `<td>${escape(game.name.slice(0, 30))}</td>`;
    const join = document.createElement('button');
    join.textContent = 'Join';
    join.onclick = () => {
      joinGame(game.id, document.getElementById('username-input').value);
      waitForPlayersMenu.classList.remove('hidden');
      chooseGameToJoinMenu.classList.add('hidden');
    };
    row.appendChild(join);
    body.appendChild(row);
  });
}
