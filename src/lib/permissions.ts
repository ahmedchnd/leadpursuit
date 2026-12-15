// Role-based permissions. Pure module so it can be unit tested and used in the UI.

export type AppRole = "ADMIN" | "PARTNER" | "BD_MANAGER" | "ANALYST" | "VIEWER";

export const PERMISSIONS = {
  "company:read": ["ADMIN", "PARTNER", "BD_MANAGER", "ANALYST", "VIEWER"],
  "company:write": ["ADMIN", "PARTNER", "BD_MANAGER", "ANALYST"],
  "company:restrict": ["ADMIN", "PARTNER"],
  "signal:ingest": ["ADMIN", "PARTNER", "BD_MANAGER", "ANALYST"],
  "signal:review": ["ADMIN", "PARTNER", "BD_MANAGER", "ANALYST"],
  "score:review": ["ADMIN", "PARTNER", "BD_MANAGER", "ANALYST"],
  "pursuit:write": ["ADMIN", "PARTNER", "BD_MANAGER", "ANALYST"],
  "pursuit:assign": ["ADMIN", "PARTNER", "BD_MANAGER"],
  "outreach:draft": ["ADMIN", "PARTNER", "BD_MANAGER", "ANALYST"],
  "outreach:approve": ["ADMIN", "PARTNER", "BD_MANAGER"],
  "service:manage": ["ADMIN"],
  "scoring:configure": ["ADMIN"],
  "integration:manage": ["ADMIN"],
  "user:manage": ["ADMIN"],
  "audit:read": ["ADMIN"],
  "privacy:manage": ["ADMIN"],
  "suppression:manage": ["ADMIN", "PARTNER", "BD_MANAGER"],
  "export:data": ["ADMIN", "PARTNER", "BD_MANAGER", "ANALYST"],
  "document:confidential": ["ADMIN", "PARTNER"],
} as const satisfies Record<string, readonly AppRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: AppRole | string | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly string[]).includes(role);
}
