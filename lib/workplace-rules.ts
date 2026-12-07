// Pure rules for the workplaces feature (Part C). Everything the server
// routes and tests share.

import { randomBytes } from "crypto";

export { normalizeStaffName } from "./staff-name";

/** Long random join code (base64url) — replaced whenever the boss rotates it. */
export function generateJoinCode(): string {
  return randomBytes(24).toString("base64url");
}

/** A boss has permission only when the workplaces row's owner_id matches. */
export function isWorkplaceOwner(
  workplace: { owner_id: string } | null | undefined,
  userId: string,
): boolean {
  return !!workplace && workplace.owner_id === userId;
}

/** A decision can only be made while the request is pending. */
export function canDecideRequest(status: string): boolean {
  return status === "pending";
}

/** A student may attach a workplace to a request only when they are a member. */
export function canSaveRequestToWorkplace(
  workplaceId: string | null | undefined,
  isMember: boolean,
): boolean {
  return workplaceId == null || workplaceId === "" || isMember;
}

/** A boss cannot join their own workplace as staff. */
export function canJoinAsStaff(
  workplace: { owner_id: string } | null | undefined,
  userId: string,
): boolean {
  return !!workplace && workplace.owner_id !== userId;
}
