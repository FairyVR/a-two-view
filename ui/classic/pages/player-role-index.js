import { api, list } from '../lib.js';

// Use returned assignments when present. Older responses leave roles null even
// with include_roles enabled, in which case the individual read is authoritative.
export async function indexPlayerRoles(fleetId, active, progress) {
  const pageSize = 128;
  const roles = new Map();
  const seen = new Set();
  let checkedIndividualRead = false;
  async function addPlayer(player) {
    const assignments = Array.isArray(player.roles) ? player.roles
      : (await api('player.roles', { fleetId, userId: player.user_id }))?.roles;
    if (!Array.isArray(assignments)) throw new Error('The API did not return role assignments for a player.');
    for (const role of assignments) {
      if (!role?.role_id || (role.fleet_id && role.fleet_id !== fleetId)) continue;
      if (!roles.has(role.role_id)) {
        roles.set(role.role_id, { role_id: role.role_id, role_name: role.role_name || role.role_id, members: new Map() });
      }
      roles.get(role.role_id).members.set(player.user_id, player);
    }
  }
  let page = 1;
  let pages = 1;
  do {
    const data = await api('player.listByFleet', { fleetId, include_roles: true, page_size: pageSize, page });
    if (!active()) return;
    pages = Number(data?.page?.pages) || 1;
    const players = list(data?.items).filter((player) => {
      if (!player.user_id || seen.has(player.user_id)) return false;
      seen.add(player.user_id);
      return true;
    });
    // Check one individual read before issuing a batch so a denied key does not
    // trigger a request for every visitor.
    if (!checkedIndividualRead) {
      const probe = players.find((player) => !Array.isArray(player.roles));
      if (probe) {
        await addPlayer(probe);
        if (!active()) return;
        players.splice(players.indexOf(probe), 1);
        checkedIndividualRead = true;
      }
    }
    for (let offset = 0; offset < players.length; offset += 4) {
      await Promise.all(players.slice(offset, offset + 4).map(addPlayer));
      if (!active()) return;
    }
    progress(page, pages);
    page += 1;
  } while (page <= pages);
  return roles;
}
