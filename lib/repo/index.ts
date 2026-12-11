/**
 * The app's Repository. Data is persisted to MySQL via the /api/workspace
 * endpoints (see lib/db/*), one change at a time.
 */
import type { Repository } from "./types";
import { ApiRepository } from "./api";

export const repository: Repository = new ApiRepository();

export type { Repository } from "./types";
export type { WorkspaceOp } from "./ops";
