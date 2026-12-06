// Whose birthday it is, at the Birthday venue. The host picks one of the players in the lobby (or
// nobody); it's kept on the room (room.birthday, a player id: saved with it, see lib/roomStore.js)
// and goes when that player leaves for good. Everyone sees it: their name on the banner and the
// cake on the TV, a party hat on their avatar. And a perk, only in the Bool Games (the drinking
// games, not the (Not) Bool Games): whenever they hand out sips, they hand out one more
// (lib/give.js and ctx.giveTo take it from here).
//
//   id(room)                       the birthday person's id while the room is the Birthday venue, or null
//   set(room, byId, playerId)      the host picks someone ('' or null: nobody). False if not allowed.
//   forget(room, playerId)         they've left for good
//   view(room)                     { id, name } for the phones and the TV, or null
//   perk(room, fromId, menu)       the extra sips `fromId` hands out now (1 or 0); menu: the game's

const VENUE = 'birthday';
const PERK = 1;

function id(room) {
  if (room?.style !== VENUE || !room.birthday) return null;
  return room.players.some((p) => p.id === room.birthday) ? room.birthday : null;
}

function set(room, byId, playerId) {
  if (!room || room.hostId !== byId || room.style !== VENUE) return false;
  if (playerId == null || playerId === '') {
    delete room.birthday;
    return true;
  }
  if (!room.players.some((p) => p.id === playerId)) return false;
  room.birthday = playerId;
  return true;
}

function forget(room, playerId) {
  if (room && room.birthday === playerId) delete room.birthday;
}

function view(room) {
  const who = id(room);
  const p = who && room.players.find((x) => x.id === who);
  return p ? { id: p.id, name: p.name } : null;
}

// Only in a Bool game that's on (menu 'bool'; a game without one is a Bool game).
function perk(room, fromId, menu = 'bool') {
  return room?.game && menu !== 'notBool' && fromId && id(room) === fromId ? PERK : 0;
}

module.exports = { VENUE, PERK, id, set, forget, view, perk };
