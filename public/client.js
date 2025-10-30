
const socket = io();

let me = null;

const el = (id) => document.getElementById(id);

function suitRed(card) {
  return card.includes('♥') || card.includes('♦');
}

function renderCard(c) {
  const div = document.createElement('div');
  div.className = 'card' + (suitRed(c) ? ' red' : '');
  div.textContent = c;
  return div;
}

function getPhaseRu(phase) {
  switch (phase) {
    case 'preflop': return 'Префлоп';
    case 'flop': return 'Флоп';
    case 'turn': return 'Терн';
    case 'river': return 'Ривер';
    case 'showdown': return 'Открытие';
    case 'waiting': return 'Ожидание';
    default: return phase;
  }
}

function renderSeat(seatIdx, seat) {
  const seatEl = el(`seat-${seatIdx}`);
  seatEl.innerHTML = '';
  if (!seat) return;
  const name = document.createElement('div'); name.className = 'name'; name.textContent = seat.name; 
  const chips = document.createElement('div'); chips.className = 'chips'; chips.textContent = `Фишки: ${seat.chips}`;
  const bet = document.createElement('div'); bet.className = 'bet'; bet.textContent = seat.bet ? `Ставка: ${seat.bet}` : '';
  const cards = document.createElement('div'); cards.className = 'cards';
  (seat.cards || []).forEach(c => cards.appendChild(renderCard(c)));
  const folded = document.createElement('div');
  folded.className = 'small';
  folded.textContent = seat.folded ? 'Пас' : '';

  //дилерская фишка
  const dealerMark = document.createElement('div');
  dealerMark.innerHTML = '<span class="dealer-btn">Д</span>';
  dealerMark.style.marginTop = '6px';
  if (window.__dealerPos === seatIdx) seatEl.appendChild(dealerMark);

  seatEl.appendChild(name);
  seatEl.appendChild(chips);
  seatEl.appendChild(bet);
  seatEl.appendChild(cards);
  seatEl.appendChild(folded);
}

function updateControls(state) {
  const mySeatIdx = (state.table.seats || []).findIndex(s => s && s.id === me?.id);
  const mySeat = mySeatIdx >= 0 ? state.table.seats[mySeatIdx] : null;
  const canAct = state.table.toAct === mySeatIdx && ['preflop','flop','turn','river'].includes(state.table.phase);
  el('btnFold').disabled = !canAct;
  el('btnCheck').disabled = !canAct || (mySeat && mySeat.bet !== state.table.currentBet);
  el('btnCall').disabled = !canAct || (mySeat && mySeat.bet === state.table.currentBet);
  el('btnBet').disabled = !canAct;
}

// кто победил
const winnerEl = document.getElementById('winnerAnnounce');
let winnerTimeout = null;

function showWinner(names) {
  if (!winnerEl) return;
  winnerEl.textContent = names.length === 1
    ? `Победитель: ${names[0]}`
    : `Победители: ${names.join(', ')}`;
  winnerEl.style.display = 'block';
  winnerEl.classList.remove('hide');
  if (winnerTimeout) clearTimeout(winnerTimeout);
  winnerTimeout = setTimeout(() => {
    winnerEl.classList.add('hide');
    setTimeout(() => winnerEl.style.display = 'none', 700);
  }, 4000);
}

function hideWinner() {
  if (!winnerEl) return;
  winnerEl.style.display = 'none';
}

const btnNextHandWrap = document.getElementById('btnNextHandWrap');
const btnNextHand = document.getElementById('btnNextHand');
if (btnNextHand) {
  btnNextHand.addEventListener('click', () => {
    socket.emit('nextHand');
    btnNextHandWrap.style.display = 'none';
  });
}

socket.on('state', (state) => {
  window.__dealerPos = state.table.dealerPos;
  // community
  const comm = el('community');
  comm.innerHTML = '';
  (state.table.community || []).forEach(c => comm.appendChild(renderCard(c)));
  // места
  state.table.seats.forEach((s, i) => renderSeat(i, s));
  // инфа
  el('pot').textContent = `Банк: ${state.table.pot}`;
  el('curBet').textContent = state.table.currentBet;
  el('phase').textContent = `Фаза: ${getPhaseRu(state.table.phase)}`;
  if (me) el('playerInfo').textContent = `${me.name} — ID: ${me.id}`;
  updateControls(state);
  // Победитель теперь в phase 'waiting_next'
  const winnerIds = Array.isArray(state.table.winners) ? state.table.winners : [];
  if (state.table.phase === 'waiting_next' && winnerIds.length) {
    const seats = state.table.seats || [];
    const names = winnerIds.map(id => {
      const s = seats.find(s => s && s.id === id);
      return s ? s.name : id;
    }).filter(Boolean);
    if (names.length > 0) showWinner(names);
  } else {
    hideWinner();
  }
  // Кнопка следующей сдачи
  if (state.table.phase === 'waiting_next') {
    if (btnNextHandWrap) btnNextHandWrap.style.display = 'block';
  } else {
    if (btnNextHandWrap) btnNextHandWrap.style.display = 'none';
  }
});

socket.on('registered', (data) => {
  me = { id: data.id, name: data.name };
  localStorage.setItem('pokerUser', JSON.stringify(me));
  el('regModal').style.display = 'none';
  el('playerInfo').textContent = `${me.name} — ID: ${me.id}`;
});

function sendAction(action) {
  if (!me) return;
  let amount = undefined;
  if (action === 'bet') {
    const v = parseInt(el('betAmt').value || '0', 10);
    amount = isNaN(v) ? 0 : v;
  }
  socket.emit('action', { userId: me.id, action, amount });
}

el('btnFold').addEventListener('click', () => sendAction('fold'));
el('btnCheck').addEventListener('click', () => sendAction('check'));
el('btnCall').addEventListener('click', () => sendAction('call'));
el('btnBet').addEventListener('click', () => sendAction('bet'));

// регистрация
const saved = localStorage.getItem('pokerUser');
if (saved) {
  try {
    const obj = JSON.parse(saved);
    if (obj && obj.id && obj.name) {
      me = obj;
      socket.emit('register', { name: obj.name });
    }
  } catch {}
}
el('btnRegister').addEventListener('click', () => {
  const name = (el('playerName').value || '').trim() || 'Игрок';
  socket.emit('register', { name });
});


