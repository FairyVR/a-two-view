// Official editor, node 0, Ri: keep this order for autocomplete and within groups.
export const PERMISSIONS = `admin station:create station:delete station:write station:read
station_config:write station_config:read station:key:create global:key:create global:key:delete
role:read role:write global:fleet:create global:fleet:delete fleet:read fleet:join fleet:write
fleet_config:read fleet_config:write config_netvars:write custom_config:write record_entry:write
self:key:create server_login server_event:read server_event:write user:create user:delete global:user_data
user_data:read user_login user_permissions:read user_roles:read user_roles:write user_ban:write
user_ban_short:write user_ban:update user_ban:revoke user_mute user_kick user_warn global_voip dev_inputs
key_holder key_holder_circuitlounge key_holder_driftplex key_holder_complex key_holder_office
color:red color:yellow color:green anonymous_mode fleet_report:read fleet_report:write
self:fleet_report:read self:fleet_report:write
global:level_editor level_editor`.split(/\s+/);

export function permissionGroup(scope) {
  if (scope === 'admin') return 'Full control';
  // Owner-requested scopes, beyond the official editor's list.
  if (scope === 'global:level_editor' || scope === 'level_editor') return 'Level Editor';
  if (/^(global:|self:)/.test(scope)) return 'Global';
  if (scope.startsWith('fleet_report:')) return 'Reports';
  if (scope.startsWith('fleet:')) return 'Fleet';
  if (scope.startsWith('station:')) return 'Stations';
  if (/config|record_entry/.test(scope)) return 'Config';
  if (/^user_(ban|mute|kick|warn)/.test(scope)) return 'Moderation';
  if (scope.startsWith('server_event:')) return 'Server events';
  if (/^(role:|user:|user_data:|user_permissions:|user_roles:)/.test(scope)) return 'Roles and players';
  return 'In-game';
}
